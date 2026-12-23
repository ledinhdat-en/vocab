import { inferExpressionType, type VocabularyItem } from '@/core/domain/vocabulary';
import type { UserProgress, PracticeLog, PracticeSession } from '@/core/domain/progress';
import type { VocabularySet, VocabularySetItem } from '@/core/domain/collection';
import type { SyncStateSnapshot } from '@/core/domain/sync';
import { VocabularyRepository } from '@/infrastructure/database/local/vocabulary.repository';
import { ProgressRepository } from '@/infrastructure/database/local/progress.repository';
import { SyncQueueRepository } from '@/infrastructure/database/local/sync-queue.repository';
import {
  RemoteVocabularyRepository,
  type DetectedSchemaMode,
} from '@/infrastructure/database/remote/repositories';
import { getSupabaseClient } from '@/infrastructure/database/remote/supabase';
import { getErrorMessage, isAuthError, isSchemaMissingError } from '@/core/utils/errors';

/**
 * Resolves conflict between local and remote UserProgress using revision + updated_at
 * rather than legacy (correct + wrong) total score (PRD §26.3 & §40.6C).
 */
export function mergeProgressRecords(local: UserProgress | undefined, remote: UserProgress): UserProgress {
  if (!local) return remote;
  const localTs = new Date(local.updated_at || 0).getTime();
  const remoteTs = new Date(remote.updated_at || 0).getTime();

  if (remote.revision > local.revision) return remote;
  if (local.revision > remote.revision) return local;
  if (remoteTs > localTs) return remote;
  if (localTs > remoteTs) return local;

  // Exact timestamp tie: preserve higher total activity or higher mastery
  const localTotal = (local.correct || 0) + (local.wrong || 0);
  const remoteTotal = (remote.correct || 0) + (remote.wrong || 0);
  return remoteTotal >= localTotal ? remote : local;
}

/**
 * Resolves conflict between local and remote VocabularyItem using revision + updated_at + soft delete tombstone,
 * while never allowing a stripped remote row (without inline source/context columns) to overwrite local context,
 * source_type, expression_type, usage_note, or verification metadata.
 */
export function mergeVocabularyItems(local: VocabularyItem | undefined, remote: VocabularyItem): VocabularyItem {
  if (!local) return remote;
  const localTs = new Date(local.updated_at || 0).getTime();
  const remoteTs = new Date(remote.updated_at || 0).getTime();

  let winner: VocabularyItem = local;
  let fallback: VocabularyItem = remote;
  if (remote.revision > local.revision) {
    winner = remote;
    fallback = local;
  } else if (local.revision > remote.revision) {
    winner = local;
    fallback = remote;
  } else if (remoteTs > localTs) {
    winner = remote;
    fallback = local;
  }

  const pickNonManualSourceType = (
    primary?: VocabularyItem['source_type'],
    secondary?: VocabularyItem['source_type']
  ): VocabularyItem['source_type'] => {
    if (primary && primary !== 'manual') return primary;
    if (secondary && secondary !== 'manual') return secondary;
    return primary || secondary || 'manual';
  };

  const verificationRank = (s?: VocabularyItem['verification_status']): number => {
    if (s === 'human_verified') return 2;
    if (s === 'ai_audited') return 1;
    return 0;
  };

  const useWinnerVerification =
    winner === local ||
    Boolean(winner.source_id) ||
    verificationRank(winner.verification_status) >= verificationRank(fallback.verification_status);

  const verification_status = useWinnerVerification
    ? winner.verification_status || fallback.verification_status || 'unverified'
    : fallback.verification_status || winner.verification_status || 'unverified';

  const verified_fields = useWinnerVerification
    ? winner.verified_fields?.length
      ? winner.verified_fields
      : fallback.verified_fields || []
    : fallback.verified_fields?.length
      ? fallback.verified_fields
      : winner.verified_fields || [];

  const explicitExpr =
    winner === local || Boolean(winner.source_id)
      ? winner.expression_type || fallback.expression_type
      : fallback.expression_type || winner.expression_type;

  const expression_type = inferExpressionType({
    term: winner.term,
    pos: winner.pos,
    item_type: winner.item_type,
    explicit: explicitExpr,
  });

  return {
    ...winner,
    expression_type,
    sense_label: winner.sense_label || fallback.sense_label || null,
    usage_note: winner.usage_note || fallback.usage_note || null,
    source_id: winner.source_id || fallback.source_id || null,
    original_sentence: winner.original_sentence || fallback.original_sentence || null,
    paragraph_context: winner.paragraph_context || fallback.paragraph_context || null,
    source_title: winner.source_title || fallback.source_title || null,
    source_url: winner.source_url || fallback.source_url || null,
    source_type: pickNonManualSourceType(winner.source_type, fallback.source_type),
    ai_meta: winner.ai_meta || fallback.ai_meta,
    verification_status,
    verified_fields,
    confidence: null,
    ai_explanation: winner.ai_explanation || fallback.ai_explanation || null,
  };
}

export class SyncService {
  private readonly vocabRepo = new VocabularyRepository();
  private readonly progressRepo = new ProgressRepository();
  private readonly queueRepo = new SyncQueueRepository();
  private isSyncing = false;
  private cachedSchemaMode: DetectedSchemaMode | 'unknown' = 'unknown';
  private lastSyncedAt: string | null = null;
  private lastPulledAtMs = 0;
  private lastError: string | null = null;
  private listeners = new Set<(state: SyncStateSnapshot) => void>();
  private autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private needsFollowUpSync = false;
  private onDataSynced: (() => void) | null = null;

  subscribe(listener: (state: SyncStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setOnDataSynced(cb: (() => void) | null): void {
    this.onDataSynced = cb;
  }

  cancelAutoSync(): void {
    if (this.autoSyncTimer !== null) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
    this.needsFollowUpSync = false;
  }

  scheduleAutoSync(delayMs = 700): void {
    if (typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (this.isSyncing) {
      this.needsFollowUpSync = true;
      return;
    }
    if (this.autoSyncTimer !== null) {
      clearTimeout(this.autoSyncTimer);
    }
    this.autoSyncTimer = setTimeout(() => {
      this.autoSyncTimer = null;
      void this.syncNow();
    }, delayMs);
  }

  private async emit(overrideStatus?: SyncStateSnapshot['status']): Promise<SyncStateSnapshot> {
    const counts = await this.queueRepo.getCounts();
    const client = getSupabaseClient();
    const session = client ? (await client.auth.getSession()).data.session : null;

    let status: SyncStateSnapshot['status'] = overrideStatus || 'local';
    if (!overrideStatus) {
      if (!session?.user) status = 'local';
      else if (this.isSyncing) status = 'syncing';
      else if (this.lastError || counts.attention > 0) status = 'error';
      else if (counts.pending > 0 || counts.failed > 0) status = 'pending';
      else if (this.lastSyncedAt) status = 'synced';
      else status = 'pending';
    }

    const snapshot: SyncStateSnapshot = {
      status,
      pendingCount: counts.pending + counts.failed,
      failedCount: counts.attention + counts.failed,
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
      schemaMode: this.cachedSchemaMode,
    };
    for (const l of this.listeners) {
      l(snapshot);
    }
    return snapshot;
  }

  async getSnapshot(): Promise<SyncStateSnapshot> {
    return this.emit();
  }

  async queueBatchUpserts(items: VocabularyItem[], links: VocabularySetItem[] = []): Promise<void> {
    if (!items.length && !links.length) return;
    const entries: {
      entity_type: 'item' | 'set_item';
      entity_id: string;
      operation: 'upsert';
      payload: Record<string, unknown>;
    }[] = [];
    for (const item of items) {
      entries.push({
        entity_type: 'item',
        entity_id: item.id,
        operation: 'upsert',
        payload: item as unknown as Record<string, unknown>,
      });
    }
    for (const link of links) {
      entries.push({
        entity_type: 'set_item',
        entity_id: `${link.set_id}::${link.item_id}`,
        operation: 'upsert',
        payload: link as unknown as Record<string, unknown>,
      });
    }
    await this.queueRepo.enqueueBatch(entries);
    await this.emit();
    this.scheduleAutoSync();
  }

  async queueItemUpsert(item: VocabularyItem): Promise<void> {
    await this.queueRepo.enqueue({
      entity_type: 'item',
      entity_id: item.id,
      operation: 'upsert',
      payload: item as unknown as Record<string, unknown>,
    });
    await this.emit();
    this.scheduleAutoSync();
  }

  async queueItemDelete(item: VocabularyItem): Promise<void> {
    await this.queueRepo.enqueue({
      entity_type: 'item',
      entity_id: item.id,
      operation: 'delete',
      payload: item as unknown as Record<string, unknown>,
    });
    await this.emit();
    this.scheduleAutoSync();
  }

  async queueSetUpsert(set: VocabularySet): Promise<void> {
    await this.queueRepo.enqueue({
      entity_type: 'set',
      entity_id: set.id,
      operation: 'upsert',
      payload: set as unknown as Record<string, unknown>,
    });
    await this.emit();
    this.scheduleAutoSync();
  }

  async queueSetLink(link: VocabularySetItem, op: 'upsert' | 'delete' = 'upsert'): Promise<void> {
    await this.queueRepo.enqueue({
      entity_type: 'set_item',
      entity_id: `${link.set_id}::${link.item_id}`,
      operation: op,
      payload: link as unknown as Record<string, unknown>,
    });
    await this.emit();
    this.scheduleAutoSync();
  }

  async queueSessionUpsert(session: PracticeSession): Promise<void> {
    await this.queueRepo.enqueue({
      entity_type: 'session',
      entity_id: session.id,
      operation: 'upsert',
      payload: session as unknown as Record<string, unknown>,
    });
    await this.emit();
    this.scheduleAutoSync();
  }

  async queueProgressAndLog(progress: UserProgress, log: PracticeLog): Promise<void> {
    await this.queueRepo.enqueue({
      entity_type: 'progress',
      entity_id: progress.item_id,
      operation: 'upsert',
      payload: progress as unknown as Record<string, unknown>,
    });
    await this.queueRepo.enqueue({
      entity_type: 'log',
      entity_id: log.id,
      operation: 'upsert',
      payload: log as unknown as Record<string, unknown>,
    });
    await this.emit();
    this.scheduleAutoSync();
  }

  private async pushLogsWithSessions(
    logs: PracticeLog[],
    userId: string,
    schemaMode: DetectedSchemaMode,
    remote: RemoteVocabularyRepository,
    alreadyPushedSessionIds: Set<string>
  ): Promise<void> {
    if (!logs.length) return;
    let payloadLogs = logs;

    if (schemaMode === 'v2') {
      const neededIds = Array.from(
        new Set(
          logs
            .map((l) => l.session_id)
            .filter((id): id is string => Boolean(id) && !alreadyPushedSessionIds.has(id!))
        )
      );

      if (neededIds.length > 0) {
        const localSessions = await this.progressRepo.getAllSessions();
        const localById = new Map(localSessions.map((s) => [s.id, s]));
        const foundLocal: PracticeSession[] = [];
        const missingLocalIds: string[] = [];

        for (const id of neededIds) {
          const found = localById.get(id);
          if (found) foundLocal.push(found);
          else missingLocalIds.push(id);
        }

        if (foundLocal.length > 0) {
          await remote.upsertSessions(foundLocal, userId, schemaMode);
          for (const s of foundLocal) alreadyPushedSessionIds.add(s.id);
        }

        if (missingLocalIds.length > 0) {
          const remoteExisting = await remote.fetchExistingSessionIds(missingLocalIds, userId);
          for (const id of remoteExisting) alreadyPushedSessionIds.add(id);
          const orphanIds = new Set(missingLocalIds.filter((id) => !remoteExisting.has(id)));
          if (orphanIds.size > 0) {
            payloadLogs = logs.map((l) =>
              l.session_id && orphanIds.has(l.session_id) ? { ...l, session_id: null } : l
            );
          }
        }
      }
    }

    // Upload logs in idempotent chunks of 200 (never silently dropping older logs)
    for (let i = 0; i < payloadLogs.length; i += 200) {
      await remote.appendPracticeLogs(payloadLogs.slice(i, i + 200), userId, schemaMode);
    }
  }

  async retryFailedAndSync(): Promise<{ ok: boolean; error?: string }> {
    await this.queueRepo.resetFailedForManualRetry();
    this.lastError = null;
    return this.syncNow({ forceFullPush: true });
  }

  async syncNow(opts?: { forceFullPush?: boolean; forcePull?: boolean }): Promise<{ ok: boolean; error?: string }> {
    if (this.isSyncing) {
      this.needsFollowUpSync = true;
      return { ok: false, error: 'Đang đồng bộ.' };
    }
    if (this.autoSyncTimer !== null) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
    const client = getSupabaseClient();
    if (!client) {
      this.lastError = 'Supabase chưa được cấu hình.';
      await this.emit('local');
      return { ok: false, error: this.lastError };
    }
    const { data: sessionData } = await client.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user) {
      await this.emit('local');
      return { ok: false, error: 'Chưa đăng nhập.' };
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await this.emit('pending');
      return { ok: false, error: 'Thiết bị đang ngoại tuyến. Dữ liệu đã lưu cục bộ.' };
    }

    this.isSyncing = true;
    this.lastError = null;
    await this.emit('syncing');

    const remote = new RemoteVocabularyRepository(client);

    try {
      const schemaMode =
        this.cachedSchemaMode === 'v2' || this.cachedSchemaMode === 'legacy'
          ? this.cachedSchemaMode
          : await remote.detectSchemaMode();
      this.cachedSchemaMode = schemaMode;
      if (schemaMode === 'missing') {
        throw new Error(
          'Chưa tìm thấy bảng dữ liệu trên Supabase. Vui lòng chạy migration trong supabase/migrations/.'
        );
      }

      // 1. Flush pending mutation queue in order (items -> sets -> links -> progress -> logs)
      const ready = await this.queueRepo.getReady();
      if (ready.length > 0) {
        const byType = <T>(type: string) => ready.filter((m) => m.entity_type === type) as (typeof ready[number] & { payload: T })[];

        const processGroup = async (
          muts: typeof ready,
          fn: () => Promise<void>
        ) => {
          if (!muts.length) return;
          try {
            await fn();
            await this.queueRepo.removeMany(muts.map((m) => m.id));
          } catch (err) {
            const msg = getErrorMessage(err);
            const fatal = isAuthError(err) || isSchemaMissingError(err);
            await this.queueRepo.markRetryMany(
              muts.map((m) => m.id),
              msg,
              fatal
            );
            throw err;
          }
        };

        const itemMuts = byType<VocabularyItem>('item');
        await processGroup(itemMuts, async () => {
          await remote.upsertItems(
            itemMuts.map((m) => m.payload as unknown as VocabularyItem),
            user.id,
            schemaMode
          );
        });

        const setMuts = byType<VocabularySet>('set');
        await processGroup(setMuts, async () => {
          await remote.upsertSets(
            setMuts.map((m) => m.payload as unknown as VocabularySet),
            user.id,
            schemaMode
          );
        });

        const linkUpserts = byType<VocabularySetItem>('set_item').filter((m) => m.operation === 'upsert');
        await processGroup(linkUpserts, async () => {
          await remote.upsertSetLinks(
            linkUpserts.map((m) => m.payload as unknown as VocabularySetItem),
            user.id,
            schemaMode
          );
        });

        const linkDeletes = byType<VocabularySetItem>('set_item').filter((m) => m.operation === 'delete');
        await processGroup(linkDeletes, async () => {
          for (const m of linkDeletes) {
            const l = m.payload as unknown as VocabularySetItem;
            await remote.deleteSetLink(l.set_id, l.item_id, user.id, schemaMode);
          }
        });

        const progMuts = byType<UserProgress>('progress');
        await processGroup(progMuts, async () => {
          await remote.upsertProgress(
            progMuts.map((m) => m.payload as unknown as UserProgress),
            user.id,
            schemaMode
          );
        });

        const pushedSessionIds = new Set<string>();
        const sessionMuts = byType<PracticeSession>('session');
        await processGroup(sessionMuts, async () => {
          const sessions = sessionMuts.map((m) => m.payload as unknown as PracticeSession);
          await remote.upsertSessions(sessions, user.id, schemaMode);
          if (schemaMode === 'v2') {
            for (const s of sessions) {
              if (s?.id) pushedSessionIds.add(s.id);
            }
          }
        });

        const logMuts = byType<PracticeLog>('log');
        await processGroup(logMuts, async () => {
          await this.pushLogsWithSessions(
            logMuts.map((m) => m.payload as unknown as PracticeLog),
            user.id,
            schemaMode,
            remote,
            pushedSessionIds
          );
        });
      } else if (opts?.forceFullPush) {
        const localItems = await this.vocabRepo.getAllItems(true);
        const localSets = await this.vocabRepo.getAllSets(true);
        const localLinks = await this.vocabRepo.getAllSetLinks();
        const localProg = await this.progressRepo.getAllProgress();
        const localSessions = await this.progressRepo.getAllSessions();
        const localLogs = await this.progressRepo.getAllLogs();

        await remote.upsertItems(localItems, user.id, schemaMode);
        await remote.upsertSets(localSets, user.id, schemaMode);
        await remote.upsertSetLinks(localLinks, user.id, schemaMode);
        await remote.upsertProgress(localProg, user.id, schemaMode);
        const pushedSessionIds = new Set<string>();
        if (localSessions.length && schemaMode === 'v2') {
          await remote.upsertSessions(localSessions, user.id, schemaMode);
          for (const s of localSessions) pushedSessionIds.add(s.id);
        }
        await this.pushLogsWithSessions(localLogs, user.id, schemaMode, remote, pushedSessionIds);
      }

      // 2. Pull remote state & merge cleanly with conflict resolution.
      // Throttle redundant full pulls (60s cooldown) when only flushing local edits.
      const PULL_COOLDOWN_MS = 60_000;
      const shouldPull =
        Boolean(opts?.forcePull) ||
        Boolean(opts?.forceFullPush) ||
        this.lastPulledAtMs === 0 ||
        Date.now() - this.lastPulledAtMs >= PULL_COOLDOWN_MS;

      let localChanged = false;

      if (shouldPull) {
        const pulled = await remote.pullUserData(user.id, schemaMode);
        this.lastPulledAtMs = Date.now();

        const [localItemsAll, localSetsAll, localLinksAll, localProgMap, localLogsAll] =
          await Promise.all([
            this.vocabRepo.getAllItems(true),
            this.vocabRepo.getAllSets(true),
            this.vocabRepo.getAllSetLinks(),
            this.progressRepo.getProgressMap(),
            this.progressRepo.getAllLogs(),
          ]);

        const localItemMap = new Map(localItemsAll.map((i) => [i.id, i]));
        const itemsToSave: VocabularyItem[] = [];
        for (const ri of pulled.items) {
          const local = localItemMap.get(ri.id);
          const merged = mergeVocabularyItems(local, ri);
          if (
            !local ||
            merged.revision !== local.revision ||
            merged.updated_at !== local.updated_at ||
            merged.deleted_at !== local.deleted_at
          ) {
            itemsToSave.push(merged);
          }
        }
        if (itemsToSave.length) {
          await this.vocabRepo.putItems(itemsToSave);
          localChanged = true;
        }

        const localSetMap = new Map(localSetsAll.map((s) => [s.id, s]));
        const setsToSave: VocabularySet[] = [];
        for (const rs of pulled.sets) {
          const ls = localSetMap.get(rs.id);
          if (
            !ls ||
            new Date(rs.updated_at).getTime() > new Date(ls.updated_at).getTime() ||
            rs.deleted_at !== ls.deleted_at
          ) {
            setsToSave.push(rs);
          }
        }
        if (setsToSave.length) {
          await this.vocabRepo.putSets(setsToSave);
          localChanged = true;
        }

        const existingLinkKeys = new Set(localLinksAll.map((l) => `${l.set_id}::${l.item_id}`));
        const newLinks = pulled.links.filter(
          (l) => !existingLinkKeys.has(`${l.set_id}::${l.item_id}`)
        );
        if (newLinks.length) {
          await this.vocabRepo.putSetLinks(newLinks);
          localChanged = true;
        }

        const progToSave: UserProgress[] = [];
        for (const rp of pulled.progress) {
          const local = localProgMap[rp.item_id];
          const merged = mergeProgressRecords(local, rp);
          if (
            !local ||
            merged.revision !== local.revision ||
            merged.updated_at !== local.updated_at
          ) {
            progToSave.push(merged);
          }
        }
        if (progToSave.length) {
          await this.progressRepo.putManyProgress(progToSave);
          localChanged = true;
        }

        const existingLogIds = new Set(localLogsAll.map((l) => l.id));
        const newLogs = pulled.logs.filter((l) => !existingLogIds.has(l.id));
        if (newLogs.length) {
          await this.progressRepo.appendManyLogs(newLogs);
          localChanged = true;
        }
      }

      const counts = await this.queueRepo.getCounts();
      this.lastSyncedAt = new Date().toISOString();
      this.lastError = null;
      this.isSyncing = false;
      const remainingActive = counts.pending + counts.failed;
      await this.emit(remainingActive + counts.attention === 0 ? 'synced' : 'pending');
      if (localChanged) {
        this.onDataSynced?.();
      }

      if (this.needsFollowUpSync) {
        this.needsFollowUpSync = false;
        this.scheduleAutoSync(150);
      } else if (remainingActive > 0) {
        this.scheduleAutoSync(2500);
      }
      return { ok: true };
    } catch (err) {
      const msg = getErrorMessage(err, 'Đồng bộ thất bại.');
      this.lastError = msg;
      this.isSyncing = false;
      await this.emit('error');
      const counts = await this.queueRepo.getCounts().catch(() => ({ pending: 0, failed: 0, attention: 0 }));
      if (!isAuthError(err) && !isSchemaMissingError(err) && counts.failed > 0) {
        this.scheduleAutoSync(5000);
      }
      return { ok: false, error: msg };
    }
  }
}

export const syncService = new SyncService();
