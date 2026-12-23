import type { SupabaseClient } from '@supabase/supabase-js';
import {
  deriveVerificationStatus,
  inferExpressionType,
  type SourceType,
  type VerifiableField,
  type VerificationStatus,
  type VocabularyItem,
} from '@/core/domain/vocabulary';
import type { CommunityPack, CommunityPackItemSnapshot, VocabularySet, VocabularySetItem } from '@/core/domain/collection';
import type { PracticeLog, PracticeSession, UserProgress } from '@/core/domain/progress';
import { normalizeRawVocabularyItem } from '@/core/schemas/vocabulary.schema';
import { isSchemaMissingError } from '@/core/utils/errors';
import { normalizeAnswer } from '@/core/utils/normalize';
import { uid } from '@/core/utils/id';
import { findRedundantCombinedPackIds } from '@/core/services/CommunityGrouping';

export type DetectedSchemaMode = 'v2' | 'legacy' | 'missing';

const ALLOWED_SOURCE_TYPES = new Set<SourceType>([
  'passage',
  'video',
  'book',
  'article',
  'transcript',
  'manual',
  'community',
  'starter',
]);

function hasRichSourceOrLexicalMeta(item: VocabularyItem): boolean {
  return Boolean(
    (item.original_sentence && item.original_sentence.trim()) ||
      (item.paragraph_context && item.paragraph_context.trim()) ||
      (item.source_title && item.source_title.trim()) ||
      (item.source_url && item.source_url.trim()) ||
      (item.source_type && item.source_type !== 'manual') ||
      (item.sense_label && item.sense_label.trim()) ||
      (item.usage_note && item.usage_note.trim()) ||
      (item.ai_explanation && item.ai_explanation.trim()) ||
      item.expression_type ||
      (item.verification_status && item.verification_status !== 'unverified')
  );
}

function toV2SourcePayload(item: VocabularyItem, ownerId: string, sourceId: string): Record<string, unknown> {
  const rawType = item.source_type;
  const source_type: SourceType =
    rawType && ALLOWED_SOURCE_TYPES.has(rawType) ? rawType : 'manual';
  const title =
    String(item.source_title || item.source_type || item.term || 'LexiFlow')
      .trim()
      .slice(0, 200) || 'LexiFlow';

  return {
    id: sourceId,
    user_id: ownerId,
    source_type,
    title,
    source_url: item.source_url || null,
    captured_at: item.created_at || new Date().toISOString(),
    metadata: {
      original_sentence: item.original_sentence || null,
      paragraph_context: item.paragraph_context || null,
      expression_type: item.expression_type || null,
      sense_label: item.sense_label || null,
      usage_note: item.usage_note || null,
      verification_status: item.verification_status || null,
      verified_fields: item.verified_fields || [],
      ai_meta: item.ai_meta || null,
      ai_explanation: item.ai_explanation || null,
    },
  };
}

/**
 * Explicitly maps only allowed fields to prevent mass assignment (OWASP API3).
 */
export function toV2RemoteItemPayload(
  item: VocabularyItem,
  ownerId: string,
  resolvedSourceId?: string | null
): Record<string, unknown> {
  return {
    id: item.id,
    owner_id: ownerId,
    term: item.term,
    normalized_term: item.normalized_term,
    item_type: item.item_type,
    pos: item.pos || '',
    ipa: item.ipa || '',
    meanings_vi: item.meanings_vi,
    definition_en: item.definition_en || '',
    accepted_answers: item.accepted_answers,
    synonyms: item.synonyms,
    antonyms: item.antonyms,
    collocations: item.collocations,
    examples: item.examples,
    tags: item.tags,
    difficulty: item.difficulty,
    source_id: resolvedSourceId !== undefined ? resolvedSourceId : item.source_id || null,
    ai_generated: Boolean(item.ai_generated),
    revision: item.revision || 1,
    created_at: item.created_at,
    updated_at: item.updated_at,
    deleted_at: item.deleted_at || null,
  };
}

export function toLegacyRemoteItemPayload(item: VocabularyItem): Record<string, unknown> {
  return {
    id: item.id,
    term: item.term,
    type: item.item_type,
    pos: item.pos || '',
    ipa: item.ipa || '',
    meanings_vi: item.meanings_vi,
    definition_en: item.definition_en || '',
    accepted_answers: item.accepted_answers,
    synonyms: item.synonyms,
    antonyms: item.antonyms,
    collocations: item.collocations,
    examples: item.examples,
    tags: item.tags,
    difficulty: item.difficulty,
    created_at: item.created_at,
  };
}

export function toV2RemoteSessionPayload(session: PracticeSession, userId: string): Record<string, unknown> {
  const validStatus =
    session.status === 'active' || session.status === 'completed' || session.status === 'abandoned'
      ? session.status
      : session.completed
        ? 'completed'
        : 'active';
  return {
    id: session.id,
    user_id: userId,
    mode_override: session.mode_override || null,
    started_at: session.started_at || new Date().toISOString(),
    completed_at: session.completed_at || null,
    total_questions: Math.max(0, Math.round(Number(session.total_questions) || 0)),
    correct_count: Math.max(0, Math.round(Number(session.correct) || 0)),
    wrong_count: Math.max(0, Math.round(Number(session.wrong) || 0)),
    duration_ms: Math.max(0, Math.round(Number(session.total_time_ms) || 0)),
    status: validStatus,
  };
}

export function toSnapshot(item: VocabularyItem): CommunityPackItemSnapshot {
  return {
    term: item.term,
    item_type: item.item_type,
    ...(item.expression_type ? { expression_type: item.expression_type } : {}),
    pos: item.pos,
    ipa: item.ipa,
    meanings_vi: [...item.meanings_vi],
    definition_en: item.definition_en,
    ...(item.sense_label ? { sense_label: item.sense_label } : {}),
    ...(item.usage_note ? { usage_note: item.usage_note } : {}),
    accepted_answers: [...item.accepted_answers],
    synonyms: [...item.synonyms],
    antonyms: [...item.antonyms],
    collocations: [...item.collocations],
    examples: item.examples.map((ex) => ({ en: ex.en, vi: ex.vi, blank: ex.blank })),
    tags: [...item.tags],
    difficulty: item.difficulty,
  };
}

export class RemoteVocabularyRepository {
  constructor(private readonly client: SupabaseClient) {}

  async detectSchemaMode(): Promise<DetectedSchemaMode> {
    const v2Check = await this.client.from('vocabulary_items').select('owner_id, revision, deleted_at').limit(1);
    if (!v2Check.error) return 'v2';
    if (v2Check.error.code === '42703') {
      // Table exists, v2 columns do not -> check legacy
      const legCheck = await this.client.from('vocabulary_items').select('id, term').limit(1);
      if (!legCheck.error) return 'legacy';
    }
    if (isSchemaMissingError(v2Check.error)) return 'missing';
    // Permission/RLS errors still mean table exists; default to checking sets column
    const setCheck = await this.client.from('vocabulary_sets').select('owner_id').limit(1);
    if (!setCheck.error) return 'v2';
    if (setCheck.error.code === '42703') return 'legacy';
    return 'missing';
  }

  async upsertItems(items: VocabularyItem[], userId: string, schemaMode: DetectedSchemaMode): Promise<void> {
    if (!items.length) return;
    // Deduplicate by id within the same batch to prevent Postgres 21000 ON CONFLICT error
    const dedupedById = new Map<string, VocabularyItem>();
    for (const item of items) {
      if (item?.id) dedupedById.set(item.id, item);
    }
    const uniqueItems = Array.from(dedupedById.values());

    if (schemaMode === 'v2') {
      const resolvedSourceIds = new Map<string, string | null>();
      const sourceRows: Record<string, unknown>[] = [];
      for (const item of uniqueItems) {
        if (hasRichSourceOrLexicalMeta(item) || item.source_id) {
          const sid = item.source_id || `src_${item.id}`;
          resolvedSourceIds.set(item.id, sid);
          sourceRows.push(toV2SourcePayload(item, userId, sid));
        } else {
          resolvedSourceIds.set(item.id, null);
        }
      }

      let sourcesSynced = true;
      if (sourceRows.length > 0) {
        try {
          for (let i = 0; i < sourceRows.length; i += 100) {
            const { error: srcErr } = await this.client
              .from('vocabulary_sources')
              .upsert(sourceRows.slice(i, i + 100), { onConflict: 'id' });
            if (srcErr) {
              sourcesSynced = false;
              break;
            }
          }
        } catch {
          sourcesSynced = false;
        }
      }

      const rows = uniqueItems.map((i) =>
        toV2RemoteItemPayload(
          i,
          userId,
          sourcesSynced ? resolvedSourceIds.get(i.id) ?? null : i.source_id || null
        )
      );
      for (let i = 0; i < rows.length; i += 100) {
        const { error } = await this.client
          .from('vocabulary_items')
          .upsert(rows.slice(i, i + 100), { onConflict: 'id' });
        if (error) throw error;
      }
    } else {
      const active = uniqueItems.filter((i) => !i.deleted_at);
      if (!active.length) return;
      const rows = active.map(toLegacyRemoteItemPayload);
      for (let i = 0; i < rows.length; i += 100) {
        const { error } = await this.client
          .from('vocabulary_items')
          .upsert(rows.slice(i, i + 100), { onConflict: 'id' });
        if (error) throw error;
      }
    }
  }

  async upsertSets(sets: VocabularySet[], userId: string, schemaMode: DetectedSchemaMode): Promise<void> {
    if (!sets.length) return;
    if (schemaMode === 'v2') {
      const rows = sets.map((s) => ({
        id: s.id,
        owner_id: userId,
        title: s.title,
        description: s.description || '',
        source: s.source || '',
        visibility: s.visibility || 'private',
        created_at: s.created_at,
        updated_at: s.updated_at,
        deleted_at: s.deleted_at || null,
      }));
      const { error } = await this.client.from('vocabulary_sets').upsert(rows, { onConflict: 'id' });
      if (error) throw error;
    } else {
      const rows = sets
        .filter((s) => !s.deleted_at)
        .map((s) => ({
          id: s.id === 'set_ielts_starter' || s.id === 'set_manual' ? `${s.id}_${userId.slice(0, 8)}` : s.id,
          user_id: userId,
          title: s.title,
          source: s.source || '',
          is_public: s.visibility === 'public',
          created_at: s.created_at,
        }));
      if (!rows.length) return;
      const { error } = await this.client.from('vocabulary_sets').upsert(rows, { onConflict: 'id' });
      if (error) throw error;
    }
  }

  async upsertSetLinks(links: VocabularySetItem[], userId: string, schemaMode: DetectedSchemaMode): Promise<void> {
    if (!links.length) return;
    const deduped = new Map<string, VocabularySetItem>();
    for (const l of links) {
      if (l?.set_id && l?.item_id) deduped.set(`${l.set_id}::${l.item_id}`, l);
    }
    const uniqueLinks = Array.from(deduped.values());
    const rows =
      schemaMode === 'v2'
        ? uniqueLinks.map((l) => ({
            set_id: l.set_id,
            item_id: l.item_id,
            position: l.position,
            added_at: l.added_at,
          }))
        : uniqueLinks.map((l) => ({
            set_id:
              l.set_id === 'set_ielts_starter' || l.set_id === 'set_manual'
                ? `${l.set_id}_${userId.slice(0, 8)}`
                : l.set_id,
            item_id: l.item_id,
          }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await this.client
        .from('vocabulary_set_items')
        .upsert(rows.slice(i, i + 200), { onConflict: 'set_id,item_id' });
      if (error) throw error;
    }
  }

  async deleteSetLink(setId: string, itemId: string, userId: string, schemaMode: DetectedSchemaMode): Promise<void> {
    const resolvedSet =
      schemaMode === 'legacy' && (setId === 'set_ielts_starter' || setId === 'set_manual')
        ? `${setId}_${userId.slice(0, 8)}`
        : setId;
    const { error } = await this.client
      .from('vocabulary_set_items')
      .delete()
      .eq('set_id', resolvedSet)
      .eq('item_id', itemId);
    if (error) throw error;
  }

  async upsertProgress(progressList: UserProgress[], userId: string, schemaMode: DetectedSchemaMode): Promise<void> {
    if (!progressList.length) return;
    const rows = progressList.map((p) => {
      const base: Record<string, unknown> = {
        user_id: userId,
        item_id: p.item_id,
        status: p.status,
        correct: p.correct || 0,
        wrong: p.wrong || 0,
        streak: p.streak || 0,
        mastery: p.mastery || 0,
        needs_review: Boolean(p.needs_review),
        next_review: p.next_review,
        mode_stats: p.mode_stats || {},
        updated_at: p.updated_at || new Date().toISOString(),
      };
      if (schemaMode === 'v2') {
        base.revision = p.revision || 1;
      }
      return base;
    });
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await this.client
        .from('user_progress')
        .upsert(rows.slice(i, i + 200), { onConflict: 'user_id,item_id' });
      if (error) throw error;
    }
  }

  async upsertSessions(sessions: PracticeSession[], userId: string, schemaMode: DetectedSchemaMode): Promise<void> {
    if (!sessions.length || schemaMode !== 'v2') return;
    // Deduplicate by session id, keeping the latest snapshot in order
    const byId = new Map<string, PracticeSession>();
    for (const s of sessions) {
      if (s?.id) byId.set(s.id, s);
    }
    const rows = Array.from(byId.values()).map((s) => toV2RemoteSessionPayload(s, userId));
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await this.client
        .from('practice_sessions')
        .upsert(rows.slice(i, i + 200), { onConflict: 'id' });
      if (error) throw error;
    }
  }

  async fetchExistingSessionIds(ids: string[], userId: string): Promise<Set<string>> {
    const existing = new Set<string>();
    const unique = Array.from(new Set(ids.filter(Boolean)));
    for (let i = 0; i < unique.length; i += 100) {
      const chunk = unique.slice(i, i + 100);
      const { data, error } = await this.client
        .from('practice_sessions')
        .select('id')
        .eq('user_id', userId)
        .in('id', chunk);
      if (error) throw error;
      for (const row of (data || []) as { id: string }[]) {
        existing.add(String(row.id));
      }
    }
    return existing;
  }

  async appendPracticeLogs(logs: PracticeLog[], userId: string, schemaMode: DetectedSchemaMode): Promise<void> {
    if (!logs.length) return;
    const rows = logs.map((l) => {
      if (schemaMode === 'v2') {
        return {
          id: l.id,
          user_id: userId,
          session_id: l.session_id || null,
          item_id: l.item_id,
          mode: l.mode,
          is_correct: Boolean(l.is_correct),
          is_timeout: Boolean(l.is_timeout),
          response_time_ms: Math.round(l.response_time_ms || l.response_time * 1000),
          answered_at: l.answered_at,
          device_id: l.device_id,
        };
      }
      return {
        id: l.id,
        user_id: userId,
        item_id: l.item_id,
        mode: l.mode,
        is_correct: Boolean(l.is_correct),
        response_time: Number(l.response_time) || 0,
        answered_at: l.answered_at,
      };
    });
    // Idempotent insert: duplicate event IDs are ignored server-side
    const { error } = await this.client
      .from('practice_logs')
      .upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }

  private async fetchAllPages<T>(
    fetchPage: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
    pageSize = 1000
  ): Promise<T[]> {
    const out: T[] = [];
    let from = 0;
    while (true) {
      const { data, error } = await fetchPage(from, from + pageSize - 1);
      if (error) throw error;
      const rows = (data || []) as T[];
      out.push(...rows);
      if (rows.length < pageSize) break;
      from += pageSize;
    }
    return out;
  }

  async pullUserData(userId: string, schemaMode: DetectedSchemaMode): Promise<{
    sets: VocabularySet[];
    items: VocabularyItem[];
    links: VocabularySetItem[];
    progress: UserProgress[];
    logs: PracticeLog[];
  }> {
    const ownerCol = schemaMode === 'v2' ? 'owner_id' : 'user_id';
    const [remoteSetsRes, remoteProgRows, remoteLogsRes] = await Promise.all([
      this.client.from('vocabulary_sets').select('*').eq(ownerCol, userId),
      this.fetchAllPages<Record<string, unknown>>((from, to) =>
        this.client.from('user_progress').select('*').eq('user_id', userId).range(from, to)
      ),
      this.client
        .from('practice_logs')
        .select('*')
        .eq('user_id', userId)
        .order('answered_at', { ascending: false })
        .limit(500),
    ]);
    if (remoteSetsRes.error) throw remoteSetsRes.error;
    const remoteSets = remoteSetsRes.data;

    const now = new Date().toISOString();
    const sets: VocabularySet[] = (remoteSets || []).map((rs: Record<string, unknown>) => ({
      id: String(rs.id),
      owner_id: String(rs[ownerCol] || userId),
      title: String(rs.title || 'My Vocabulary'),
      description: String(rs.description || ''),
      source: String(rs.source || ''),
      visibility:
        rs.visibility === 'public' || rs.visibility === 'unlisted' || rs.visibility === 'private'
          ? rs.visibility
          : rs.is_public
            ? 'public'
            : 'private',
      created_at: String(rs.created_at || now),
      updated_at: String(rs.updated_at || rs.created_at || now),
      deleted_at: typeof rs.deleted_at === 'string' ? rs.deleted_at : null,
    }));

    const items: VocabularyItem[] = [];
    const links: VocabularySetItem[] = [];

    if (schemaMode === 'v2') {
      const setIds = sets.map((s) => s.id);
      const [remoteItems, remoteSources, remoteLinks] = await Promise.all([
        this.fetchAllPages<Record<string, unknown>>((from, to) =>
          this.client.from('vocabulary_items').select('*').eq('owner_id', userId).range(from, to)
        ),
        this.fetchAllPages<Record<string, unknown>>((from, to) =>
          this.client.from('vocabulary_sources').select('*').eq('user_id', userId).range(from, to)
        ).catch(() => [] as Record<string, unknown>[]),
        setIds.length
          ? this.fetchAllPages<Record<string, unknown>>((from, to) =>
              this.client.from('vocabulary_set_items').select('*').in('set_id', setIds).range(from, to)
            )
          : Promise.resolve([] as Record<string, unknown>[]),
      ]);

      const sourceById = new Map<string, Record<string, unknown>>();
      for (const s of remoteSources) {
        if (typeof s.id === 'string') sourceById.set(s.id, s);
      }

      for (const row of remoteItems) {
        const norm = normalizeRawVocabularyItem(row, {
          preserveId: true,
          isRemoteRowWithoutSourceCols: true,
        });
        if (!norm) continue;

        const src = norm.source_id ? sourceById.get(norm.source_id) : undefined;
        if (src) {
          const meta =
            src.metadata && typeof src.metadata === 'object'
              ? (src.metadata as Record<string, unknown>)
              : {};
          const rawSrcType = typeof src.source_type === 'string' ? (src.source_type as SourceType) : undefined;
          if (rawSrcType && ALLOWED_SOURCE_TYPES.has(rawSrcType)) {
            norm.source_type = rawSrcType;
          }
          if (typeof src.title === 'string' && src.title.trim()) {
            norm.source_title = src.title.trim();
          }
          if (typeof src.source_url === 'string' && src.source_url.trim()) {
            norm.source_url = src.source_url.trim();
          }
          if (typeof meta.original_sentence === 'string' && meta.original_sentence.trim()) {
            norm.original_sentence = meta.original_sentence.trim();
          }
          if (typeof meta.paragraph_context === 'string' && meta.paragraph_context.trim()) {
            norm.paragraph_context = meta.paragraph_context.trim();
          }
          if (typeof meta.sense_label === 'string' && meta.sense_label.trim()) {
            norm.sense_label = meta.sense_label.trim();
          }
          if (typeof meta.usage_note === 'string' && meta.usage_note.trim()) {
            norm.usage_note = meta.usage_note.trim();
          }
          if (typeof meta.ai_explanation === 'string' && meta.ai_explanation.trim()) {
            norm.ai_explanation = meta.ai_explanation.trim();
          }
          if (meta.ai_meta && typeof meta.ai_meta === 'object') {
            norm.ai_meta = meta.ai_meta as VocabularyItem['ai_meta'];
          }
          norm.expression_type = inferExpressionType({
            term: norm.term,
            pos: norm.pos,
            item_type: norm.item_type,
            explicit: meta.expression_type ?? norm.expression_type,
          });
          norm.verification_status = deriveVerificationStatus({
            ai_generated: norm.ai_generated,
            verification_status: meta.verification_status as VerificationStatus | undefined,
            ai_meta: norm.ai_meta,
          });
          if (Array.isArray(meta.verified_fields)) {
            norm.verified_fields = meta.verified_fields.filter(
              (f): f is VerifiableField => typeof f === 'string'
            );
          }
        }
        items.push(norm);
      }

      for (const rl of remoteLinks) {
        links.push({
          set_id: String(rl.set_id),
          item_id: String(rl.item_id),
          position: Number(rl.position) || 0,
          added_at: String(rl.added_at || now),
        });
      }
    } else if (sets.length) {
      const { data: remoteLinks } = await this.client
        .from('vocabulary_set_items')
        .select('set_id, item_id, vocabulary_items(*)')
        .in('set_id', sets.map((s) => s.id));
      for (const row of (remoteLinks || []) as Record<string, unknown>[]) {
        links.push({
          set_id: String(row.set_id),
          item_id: String(row.item_id),
          position: 0,
          added_at: now,
        });
        if (row.vocabulary_items && typeof row.vocabulary_items === 'object') {
          const norm = normalizeRawVocabularyItem(row.vocabulary_items as Record<string, unknown>, { preserveId: true });
          if (norm) items.push(norm);
        }
      }
    }

    const progress: UserProgress[] = remoteProgRows.map((rp) => ({
      item_id: String(rp.item_id),
      user_id: String(rp.user_id || userId),
      status: rp.status === 'new' || rp.status === 'learning' || rp.status === 'known' ? rp.status : 'new',
      correct: Number(rp.correct) || 0,
      wrong: Number(rp.wrong) || 0,
      streak: Number(rp.streak) || 0,
      mastery: Number(rp.mastery) || 0,
      needs_review: Boolean(rp.needs_review),
      next_review: String(rp.next_review || now),
      mode_stats: (rp.mode_stats && typeof rp.mode_stats === 'object'
        ? (rp.mode_stats as UserProgress['mode_stats'])
        : {}),
      revision: Math.max(1, Number(rp.revision) || 1),
      updated_at: String(rp.updated_at || now),
    }));

    const remoteLogs = remoteLogsRes.data;
    const logs: PracticeLog[] = ((remoteLogs || []) as Record<string, unknown>[]).map((rl) => {
      const respSec = Number(rl.response_time) || 0;
      const respMs = Number(rl.response_time_ms) || Math.round(respSec * 1000);
      return {
        id: String(rl.id),
        user_id: String(rl.user_id || userId),
        session_id: typeof rl.session_id === 'string' ? rl.session_id : null,
        item_id: String(rl.item_id),
        mode: (rl.mode as PracticeLog['mode']) || 'multiple_choice',
        is_correct: Boolean(rl.is_correct),
        is_timeout: Boolean(rl.is_timeout),
        response_time_ms: respMs,
        response_time: respSec || respMs / 1000,
        answered_at: String(rl.answered_at || now),
        device_id: String(rl.device_id || 'remote'),
      };
    });

    return { sets, items, links, progress, logs };
  }

  /**
   * Lightweight single-query fetch for Community catalog: returns pack metadata + exact
   * Postgres item counts WITHOUT downloading thousands of JSONB snapshots upfront.
   */
  async fetchCommunityPackSummaries(): Promise<CommunityPack[]> {
    const packsRes = await this.client
      .from('community_packs')
      .select(
        'id, owner_id, title, description, author_label, status, published_at, created_at, updated_at, community_pack_items(count)'
      )
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(100);

    if (!packsRes.error && Array.isArray(packsRes.data)) {
      const allPacks = packsRes.data as Record<string, unknown>[];
      const redundantIds = findRedundantCombinedPackIds(
        allPacks.map((p) => ({
          id: String(p.id),
          author_label: typeof p.author_label === 'string' ? p.author_label : undefined,
        }))
      );
      const packs = allPacks.filter((p) => !redundantIds.has(String(p.id)));
      const now = new Date().toISOString();

      return packs.map((pack) => {
        const countArr = pack.community_pack_items as { count?: number }[] | undefined;
        const itemCount =
          Array.isArray(countArr) && typeof countArr[0]?.count === 'number'
            ? countArr[0].count
            : 0;
        return {
          id: String(pack.id),
          owner_id: typeof pack.owner_id === 'string' ? pack.owner_id : null,
          title: String(pack.title || 'Community Pack'),
          description: String(pack.description || ''),
          source: `Chia sẻ bởi ${String(pack.author_label || 'thành viên')}`,
          author_label: String(pack.author_label || 'member'),
          status: 'published',
          published_at: String(pack.published_at || pack.created_at || now),
          created_at: String(pack.created_at || now),
          updated_at: String(pack.updated_at || pack.created_at || now),
          items: [],
          item_count: itemCount,
          items_loaded: false,
        };
      });
    }

    // Legacy v1 fallback
    return this.fetchCommunityPacks();
  }

  /**
   * Lazily fetches `community_pack_items` for one or more pack IDs in minimal paginated requests
   * (e.g., an entire 500-word series across 10 sections loads in a single HTTP request).
   */
  async fetchCommunityPacksItems(
    packIds: string[]
  ): Promise<Map<string, CommunityPackItemSnapshot[]>> {
    const result = new Map<string, CommunityPackItemSnapshot[]>();
    const uniqueIds = Array.from(new Set(packIds.filter(Boolean)));
    if (!uniqueIds.length) return result;
    for (const id of uniqueIds) result.set(id, []);

    const rows = await this.fetchAllPages<{
      pack_id: string;
      position?: number;
      item_data?: Record<string, unknown>;
    }>((from, to) =>
      this.client
        .from('community_pack_items')
        .select('pack_id, position, item_data')
        .in('pack_id', uniqueIds)
        .order('pack_id', { ascending: true })
        .order('position', { ascending: true })
        .range(from, to)
    );

    for (const row of rows) {
      if (!row.item_data) continue;
      const norm = normalizeRawVocabularyItem(row.item_data);
      if (!norm) continue;
      const bucket = result.get(row.pack_id) || [];
      bucket.push(toSnapshot(norm));
      result.set(row.pack_id, bucket);
    }

    return result;
  }

  async fetchCommunityPacks(): Promise<CommunityPack[]> {
    // Prefer v2 immutable snapshot table `community_packs`.
    // Fetch pack metadata first and items per pack in bounded parallel batches so
    // PostgREST's global max_rows (1000) can never silently truncate the library.
    const packsRes = await this.client
      .from('community_packs')
      .select('id, owner_id, title, description, author_label, status, published_at, created_at, updated_at')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(100);

    if (!packsRes.error && Array.isArray(packsRes.data)) {
      const allPacks = packsRes.data as Record<string, unknown>[];
      const redundantIds = findRedundantCombinedPackIds(
        allPacks.map((p) => ({
          id: String(p.id),
          author_label: typeof p.author_label === 'string' ? p.author_label : undefined,
        }))
      );
      const packs = allPacks.filter((p) => !redundantIds.has(String(p.id)));
      const itemsByPack = new Map<string, CommunityPackItemSnapshot[]>();
      const pageSize = 1000;
      const concurrency = 6;

      for (let i = 0; i < packs.length; i += concurrency) {
        const batch = packs.slice(i, i + concurrency);
        await Promise.all(
          batch.map(async (pack) => {
            const packId = String(pack.id);
            const rawItems: { position?: number; item_data?: Record<string, unknown> }[] = [];
            let from = 0;
            while (true) {
              const res = await this.client
                .from('community_pack_items')
                .select('position, item_data')
                .eq('pack_id', packId)
                .order('position', { ascending: true })
                .range(from, from + pageSize - 1);
              if (res.error) throw res.error;
              const rows = (res.data || []) as { position?: number; item_data?: Record<string, unknown> }[];
              rawItems.push(...rows);
              if (rows.length < pageSize) break;
              from += pageSize;
            }
            const items: CommunityPackItemSnapshot[] = rawItems
              .map((row) => row.item_data)
              .filter((x): x is Record<string, unknown> => Boolean(x))
              .map((raw) => {
                const norm = normalizeRawVocabularyItem(raw);
                return norm ? toSnapshot(norm) : null;
              })
              .filter((x): x is CommunityPackItemSnapshot => x !== null);
            itemsByPack.set(packId, items);
          })
        );
      }

      return packs.map((pack) => ({
        id: String(pack.id),
        owner_id: typeof pack.owner_id === 'string' ? pack.owner_id : null,
        title: String(pack.title || 'Community Pack'),
        description: String(pack.description || ''),
        source: `Chia sẻ bởi ${String(pack.author_label || 'thành viên')}`,
        author_label: String(pack.author_label || 'member'),
        status: 'published',
        published_at: String(pack.published_at || pack.created_at || new Date().toISOString()),
        created_at: String(pack.created_at || new Date().toISOString()),
        updated_at: String(pack.updated_at || pack.created_at || new Date().toISOString()),
        items: itemsByPack.get(String(pack.id)) || [],
      }));
    }

    // Fallback to legacy v1 read-only `vocabulary_sets` where is_public = true
    const { data: pubSets, error } = await this.client
      .from('vocabulary_sets')
      .select('id, title, source, created_at')
      .eq('is_public', true)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw error;
    if (!pubSets?.length) return [];

    const ids = pubSets.map((s) => s.id as string);
    const { data: links, error: linkErr } = await this.client
      .from('vocabulary_set_items')
      .select('set_id, vocabulary_items(*)')
      .in('set_id', ids);
    if (linkErr) throw linkErr;

    const grouped = new Map<string, CommunityPackItemSnapshot[]>();
    for (const row of (links || []) as Record<string, unknown>[]) {
      const setId = String(row.set_id);
      const rawItem = row.vocabulary_items as Record<string, unknown> | null;
      if (!rawItem) continue;
      const norm = normalizeRawVocabularyItem(rawItem);
      if (!norm) continue;
      const list = grouped.get(setId) || [];
      list.push(toSnapshot(norm));
      grouped.set(setId, list);
    }

    return pubSets
      .map((s: Record<string, unknown>) => ({
        id: String(s.id),
        title: String(s.title || 'Community Pack'),
        description: '',
        source: String(s.source || 'Community'),
        author_label: String(s.source || 'member'),
        status: 'published' as const,
        published_at: String(s.created_at || new Date().toISOString()),
        created_at: String(s.created_at || new Date().toISOString()),
        updated_at: String(s.created_at || new Date().toISOString()),
        items: grouped.get(String(s.id)) || [],
      }))
      .filter((p) => p.items.length > 0);
  }

  /**
   * Merges selected words into an EXISTING owned community pack instead of creating a new one.
   * - Words already in the pack (same normalized term) are refreshed with the latest snapshot.
   * - New words are appended; words not selected are kept (never silently removed).
   * - Optionally absorbs the owner's other packs (dedupe) and deletes them afterwards.
   * Safe swap: new rows are inserted at fresh positions first, old rows are deleted only after
   * every insert succeeds, so a network failure never leaves the public pack empty.
   */
  async mergeIntoCommunityPack(params: {
    packId: string;
    userId: string;
    title: string;
    description: string;
    items: VocabularyItem[];
    absorbPackIds?: string[];
  }): Promise<{ total: number; added: number; updated: number; removedPacks: number }> {
    const absorbIds = (params.absorbPackIds || []).filter((id) => id && id !== params.packId);
    const allPackIds = [params.packId, ...absorbIds];

    // Verify ownership up front (RLS also enforces this server-side)
    const { data: ownedPacks, error: ownErr } = await this.client
      .from('community_packs')
      .select('id')
      .eq('owner_id', params.userId)
      .in('id', allPackIds);
    if (ownErr) throw ownErr;
    const ownedSet = new Set(((ownedPacks || []) as { id: string }[]).map((p) => String(p.id)));
    if (!ownedSet.has(params.packId)) {
      throw new Error('Bạn chỉ có thể cập nhật bộ từ do chính mình chia sẻ.');
    }
    const validAbsorbIds = absorbIds.filter((id) => ownedSet.has(id));

    const { data: rows, error: rowsErr } = await this.client
      .from('community_pack_items')
      .select('pack_id, position, item_data')
      .in('pack_id', [params.packId, ...validAbsorbIds]);
    if (rowsErr) throw rowsErr;

    const typedRows = (rows || []) as { pack_id: string; position: number; item_data: Record<string, unknown> }[];
    const targetRows = typedRows
      .filter((r) => r.pack_id === params.packId)
      .sort((a, b) => (a.position || 0) - (b.position || 0));
    const absorbRows = typedRows
      .filter((r) => r.pack_id !== params.packId)
      .sort((a, b) => a.pack_id.localeCompare(b.pack_id) || (a.position || 0) - (b.position || 0));

    const keyOf = (term: unknown) => normalizeAnswer(String(term || ''));
    const merged = new Map<string, Record<string, unknown>>();
    for (const r of [...targetRows, ...absorbRows]) {
      const k = keyOf(r.item_data?.term);
      if (k && !merged.has(k)) merged.set(k, r.item_data);
    }
    const existingKeys = new Set(merged.keys());

    let added = 0;
    let updated = 0;
    for (const it of params.items) {
      const k = keyOf(it.term);
      if (!k) continue;
      if (existingKeys.has(k)) updated += 1;
      else added += 1;
      merged.set(k, toSnapshot(it) as unknown as Record<string, unknown>);
    }

    const finalList = Array.from(merged.values());
    if (finalList.length > 1000) throw new Error('Mỗi bộ chia sẻ tối đa 1000 từ.');

    const oldMaxPos = targetRows.reduce((m, r) => Math.max(m, Number(r.position) || 0), -1);
    const base = oldMaxPos + 1;
    const newRows = finalList.map((data, i) => ({
      pack_id: params.packId,
      position: base + i,
      item_data: data,
    }));

    try {
      for (let i = 0; i < newRows.length; i += 200) {
        const { error } = await this.client.from('community_pack_items').insert(newRows.slice(i, i + 200));
        if (error) throw error;
      }
    } catch (err) {
      // Roll back partially inserted rows; the old snapshot stays intact
      await this.client
        .from('community_pack_items')
        .delete()
        .eq('pack_id', params.packId)
        .gte('position', base);
      throw err;
    }

    if (oldMaxPos >= 0) {
      const { error: delErr } = await this.client
        .from('community_pack_items')
        .delete()
        .eq('pack_id', params.packId)
        .lt('position', base);
      if (delErr) throw delErr;
    }

    const now = new Date().toISOString();
    const { error: packErr } = await this.client
      .from('community_packs')
      .update({
        title: params.title.trim().slice(0, 120),
        description: params.description.trim().slice(0, 500),
        status: 'published',
        published_at: now,
        updated_at: now,
      })
      .eq('id', params.packId)
      .eq('owner_id', params.userId);
    if (packErr) throw packErr;

    let removedPacks = 0;
    if (validAbsorbIds.length) {
      const { error: rmErr } = await this.client
        .from('community_packs')
        .delete()
        .eq('owner_id', params.userId)
        .in('id', validAbsorbIds);
      if (rmErr) throw rmErr;
      removedPacks = validAbsorbIds.length;
    }

    return { total: finalList.length, added, updated, removedPacks };
  }

  async deleteCommunityPack(params: {
    packId: string;
    userId: string;
    schemaMode: DetectedSchemaMode;
  }): Promise<void> {
    if (params.schemaMode === 'v2') {
      const { error } = await this.client
        .from('community_packs')
        .delete()
        .eq('id', params.packId)
        .eq('owner_id', params.userId);
      if (error) throw error;
      return;
    }

    const { error } = await this.client
      .from('vocabulary_sets')
      .update({ is_public: false })
      .eq('id', params.packId)
      .eq('user_id', params.userId);
    if (error) throw error;
  }

  async publishCommunityPack(params: {
    userId: string;
    authorLabel: string;
    title: string;
    description: string;
    items: VocabularyItem[];
    schemaMode: DetectedSchemaMode;
  }): Promise<string> {
    if (!params.items.length) throw new Error('Chọn ít nhất 1 từ để chia sẻ.');
    if (params.items.length > 1000) throw new Error('Mỗi bộ chia sẻ tối đa 1000 từ.');

    const now = new Date().toISOString();
    if (params.schemaMode === 'v2') {
      const packId = uid('pack');
      const { error: packErr } = await this.client.from('community_packs').insert({
        id: packId,
        owner_id: params.userId,
        title: params.title.trim().slice(0, 120),
        description: params.description.trim().slice(0, 500),
        author_label: params.authorLabel.slice(0, 60),
        status: 'published',
        published_at: now,
        created_at: now,
        updated_at: now,
      });
      if (packErr) throw packErr;

      const snapshotRows = params.items.map((it, position) => ({
        pack_id: packId,
        position,
        item_data: toSnapshot(it),
      }));
      for (let i = 0; i < snapshotRows.length; i += 200) {
        const { error: itemsErr } = await this.client
          .from('community_pack_items')
          .insert(snapshotRows.slice(i, i + 200));
        if (itemsErr) throw itemsErr;
      }
      return packId;
    }

    // Legacy fallback (explicitly scoped)
    const setId = uid('pub');
    const { error: itemErr } = await this.client
      .from('vocabulary_items')
      .upsert(params.items.map(toLegacyRemoteItemPayload), { onConflict: 'id' });
    if (itemErr) throw itemErr;

    const { error: setErr } = await this.client.from('vocabulary_sets').insert({
      id: setId,
      user_id: params.userId,
      title: params.title.trim().slice(0, 120),
      source: `Chia sẻ bởi @${params.authorLabel}`,
      is_public: true,
    });
    if (setErr) throw setErr;

    const { error: linkErr } = await this.client
      .from('vocabulary_set_items')
      .insert(params.items.map((it) => ({ set_id: setId, item_id: it.id })));
    if (linkErr) throw linkErr;
    return setId;
  }
}
