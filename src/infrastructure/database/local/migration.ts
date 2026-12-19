import { db, type LexiFlowDatabase } from './db';
import { APP_CONFIG } from '@/app/app-config';
import { normalizeRawVocabularyItem } from '@/core/schemas/vocabulary.schema';
import type { VocabularyItem } from '@/core/domain/vocabulary';
import type { VocabularySet, VocabularySetItem } from '@/core/domain/collection';
import type { PracticeLog, PracticeSession, UserProgress } from '@/core/domain/progress';
import type { UserSettings } from '@/core/domain/settings';
import { DEFAULT_SETTINGS } from '@/core/domain/settings';

export const CURRENT_MIGRATION_VERSION = 1;

export interface LegacyKeyDetection {
  hasGeminiPrivateKey: boolean;
  hasDeepInfraKey: boolean;
}

export interface MigrationReport {
  migrated: boolean;
  skippedReason?: string;
  setsCount: number;
  itemsCount: number;
  linksCount: number;
  progressCount: number;
  logsCount: number;
  restoredSession: boolean;
  legacyKeysDetected: LegacyKeyDetection;
  backupCreatedAt?: string;
}

function readAllFromLegacyStore<T>(legacyDb: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve) => {
    if (!legacyDb.objectStoreNames.contains(storeName)) {
      resolve([]);
      return;
    }
    try {
      const tx = legacyDb.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function openLegacyDatabaseIfExists(name: string): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let createdNew = false;
    try {
      const req = indexedDB.open(name);
      req.onupgradeneeded = () => {
        // Legacy DB did not exist; abort creation so we don't leave an empty DB behind
        createdNew = true;
        req.transaction?.abort();
      };
      req.onsuccess = () => {
        if (createdNew) {
          req.result.close();
          resolve(null);
          return;
        }
        resolve(req.result);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function detectLegacyPlaintextApiKeys(): LegacyKeyDetection {
  if (typeof localStorage === 'undefined') {
    return { hasGeminiPrivateKey: false, hasDeepInfraKey: false };
  }
  try {
    const gem = localStorage.getItem(APP_CONFIG.legacyStorageKeys.geminiPrivateKey) || '';
    const deep = localStorage.getItem(APP_CONFIG.legacyStorageKeys.deepInfraKey) || '';
    return {
      hasGeminiPrivateKey: gem.trim().length > 0,
      hasDeepInfraKey: deep.trim().length > 0,
    };
  } catch {
    return { hasGeminiPrivateKey: false, hasDeepInfraKey: false };
  }
}

export function purgeLegacyPlaintextApiKeys(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(APP_CONFIG.legacyStorageKeys.geminiPrivateKey);
    localStorage.removeItem(APP_CONFIG.legacyStorageKeys.deepInfraKey);
  } catch {
    // ignore storage errors
  }
}

export function migrateLegacySettingsFromLocalStorage(): UserSettings | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(APP_CONFIG.legacyStorageKeys.settings);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      dailyGoal: typeof parsed.dailyGoal === 'number' ? parsed.dailyGoal : (parsed.questionsPerSession ?? DEFAULT_SETTINGS.dailyGoal),
    };
  } catch {
    return null;
  }
}

export function migrateLegacyAIPrefsFromLocalStorage(): {
  provider: 'pool_gemini' | 'private_gemini' | 'private_deepinfra';
  geminiModel: string;
  deepInfraModel: string;
} | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const providerRaw = localStorage.getItem(APP_CONFIG.legacyStorageKeys.aiProvider);
    const provider =
      providerRaw === 'pool_gemini' || providerRaw === 'private_gemini' || providerRaw === 'private_deepinfra'
        ? providerRaw
        : 'pool_gemini';
    const geminiModel = localStorage.getItem(APP_CONFIG.legacyStorageKeys.geminiModel) || APP_CONFIG.geminiDefaultModel;
    const deepInfraModel =
      localStorage.getItem(APP_CONFIG.legacyStorageKeys.deepInfraModel) || APP_CONFIG.deepInfraDefaultModel;
    return { provider, geminiModel, deepInfraModel };
  } catch {
    return null;
  }
}

/**
 * Idempotent, non-destructive migration from LexiFlow v1 IndexedDB (`LexiFlowDB_v2`)
 * and legacy `localStorage` into Dexie v2 (`lexiflow_v2`).
 * Never deletes legacy database and NEVER copies plaintext API keys to cloud or new storage.
 */
export async function runV1ToV2Migration(
  targetDb: LexiFlowDatabase = db,
  opts?: { legacyDbName?: string; deviceId?: string }
): Promise<MigrationReport> {
  const legacyKeysDetected = detectLegacyPlaintextApiKeys();
  const meta = await targetDb.app_metadata.get('migration_version');
  if (meta && Number(meta.value) >= CURRENT_MIGRATION_VERSION) {
    return {
      migrated: false,
      skippedReason: 'already_migrated',
      setsCount: 0,
      itemsCount: 0,
      linksCount: 0,
      progressCount: 0,
      logsCount: 0,
      restoredSession: false,
      legacyKeysDetected,
    };
  }

  const now = new Date().toISOString();
  const deviceId = opts?.deviceId || 'legacy_device';
  const legacyDb = await openLegacyDatabaseIfExists(opts?.legacyDbName || APP_CONFIG.legacyDbName);

  let setsCount = 0;
  let itemsCount = 0;
  let linksCount = 0;
  let progressCount = 0;
  let logsCount = 0;
  let restoredSession = false;
  let backupCreatedAt: string | undefined;

  if (legacyDb) {
    try {
      const legacySets = await readAllFromLegacyStore<Record<string, unknown>>(legacyDb, 'sets');
      const legacyItems = await readAllFromLegacyStore<Record<string, unknown>>(legacyDb, 'items');
      const legacyProgress = await readAllFromLegacyStore<Record<string, unknown>>(legacyDb, 'progress');
      const legacyLogs = await readAllFromLegacyStore<Record<string, unknown>>(legacyDb, 'logs');

      if (legacySets.length || legacyItems.length || legacyProgress.length || legacyLogs.length) {
        // Store a local backup snapshot metadata marker before migrating
        backupCreatedAt = now;
        await targetDb.app_metadata.put({
          key: 'v1_migration_backup_summary',
          value: {
            created_at: now,
            sets_count: legacySets.length,
            items_count: legacyItems.length,
            progress_count: legacyProgress.length,
            logs_count: legacyLogs.length,
          },
          updated_at: now,
        });

        const mappedSets: VocabularySet[] = legacySets
          .filter((s) => typeof s.id === 'string' && s.id.trim().length > 0)
          .map((s) => ({
            id: String(s.id),
            title: String(s.title || 'My Vocabulary'),
            description: String(s.description || ''),
            source: String(s.source || 'Migrated from v1'),
            visibility: s.is_public ? 'public' : 'private',
            is_public: Boolean(s.is_public),
            created_at: typeof s.created_at === 'string' ? s.created_at : now,
            updated_at: now,
            deleted_at: null,
          }));

        const mappedItems: VocabularyItem[] = [];
        const mappedLinks: VocabularySetItem[] = [];
        const validSetIds = new Set(mappedSets.map((s) => s.id));
        const fallbackSetId = mappedSets[0]?.id;

        legacyItems.forEach((raw, idx) => {
          const item = normalizeRawVocabularyItem(raw, { preserveId: true });
          if (!item) return;
          mappedItems.push(item);
          const legacySetId = typeof raw.set_id === 'string' && raw.set_id ? raw.set_id : fallbackSetId;
          if (legacySetId && (validSetIds.has(legacySetId) || legacySetId === fallbackSetId)) {
            mappedLinks.push({
              set_id: legacySetId,
              item_id: item.id,
              position: idx,
              added_at: item.created_at,
            });
          }
        });

        const mappedProgress: UserProgress[] = legacyProgress
          .filter((p) => typeof p.item_id === 'string' && p.item_id.trim().length > 0)
          .map((p) => {
            const status =
              p.status === 'new' || p.status === 'learning' || p.status === 'known' ? p.status : 'new';
            return {
              item_id: String(p.item_id),
              status,
              correct: Number(p.correct) || 0,
              wrong: Number(p.wrong) || 0,
              streak: Number(p.streak) || 0,
              mastery: Math.min(100, Math.max(0, Number(p.mastery) || 0)),
              needs_review: Boolean(p.needs_review),
              next_review: typeof p.next_review === 'string' ? p.next_review : now,
              mode_stats: (p.mode_stats && typeof p.mode_stats === 'object'
                ? (p.mode_stats as UserProgress['mode_stats'])
                : {}),
              had_known: status === 'known',
              revision: 1,
              updated_at: typeof p.updated_at === 'string' ? p.updated_at : now,
            };
          });

        const mappedLogs: PracticeLog[] = legacyLogs
          .filter((l) => typeof l.id === 'string' && typeof l.item_id === 'string')
          .map((l) => {
            const respSec = Number(l.response_time) || 0;
            return {
              id: String(l.id),
              session_id: typeof l.session_id === 'string' ? l.session_id : null,
              item_id: String(l.item_id),
              mode: (l.mode as PracticeLog['mode']) || 'multiple_choice',
              is_correct: Boolean(l.is_correct),
              is_timeout: Boolean(l.is_timeout),
              response_time_ms: Number(l.response_time_ms) || Math.round(respSec * 1000),
              response_time: respSec,
              answered_at: typeof l.answered_at === 'string' ? l.answered_at : now,
              device_id: deviceId,
            };
          });

        await targetDb.transaction(
          'rw',
          [
            targetDb.vocabulary_sets,
            targetDb.vocabulary_items,
            targetDb.vocabulary_set_items,
            targetDb.progress,
            targetDb.practice_logs,
          ],
          async () => {
            if (mappedSets.length) await targetDb.vocabulary_sets.bulkPut(mappedSets);
            if (mappedItems.length) await targetDb.vocabulary_items.bulkPut(mappedItems);
            if (mappedLinks.length) await targetDb.vocabulary_set_items.bulkPut(mappedLinks);
            if (mappedProgress.length) await targetDb.progress.bulkPut(mappedProgress);
            if (mappedLogs.length) await targetDb.practice_logs.bulkPut(mappedLogs);
          }
        );

        setsCount = mappedSets.length;
        itemsCount = mappedItems.length;
        linksCount = mappedLinks.length;
        progressCount = mappedProgress.length;
        logsCount = mappedLogs.length;
      }
    } finally {
      legacyDb.close();
    }
  }

  // Migrate legacy active session from localStorage if valid and incomplete
  if (typeof localStorage !== 'undefined') {
    try {
      const rawSess = localStorage.getItem(APP_CONFIG.legacyStorageKeys.activeSession);
      if (rawSess) {
        const s = JSON.parse(rawSess) as Record<string, unknown>;
        const queue = Array.isArray(s.queue) ? s.queue : [];
        const index = Number(s.index) || 0;
        if (!s.completed && queue.length > 0 && index < queue.length) {
          const session: PracticeSession = {
            id: typeof s.id === 'string' ? s.id : `sess_migrated_${Date.now()}`,
            mode_override: typeof s.modeOverride === 'string' ? s.modeOverride : null,
            queue: queue as PracticeSession['queue'],
            index,
            correct: Number(s.correct) || 0,
            wrong: Number(s.wrong) || 0,
            total_time_ms: Number(s.totalTimeMs) || 0,
            total_questions: queue.length,
            completed: false,
            status: 'active',
            started_at: typeof s.startedAt === 'string' ? s.startedAt : now,
            completed_at: null,
            updated_at: now,
          };
          await targetDb.practice_sessions.put(session);
          restoredSession = true;
        }
      }
    } catch {
      // ignore corrupted legacy session
    }
  }

  await targetDb.app_metadata.put({
    key: 'migration_version',
    value: CURRENT_MIGRATION_VERSION,
    updated_at: now,
  });

  return {
    migrated: itemsCount > 0 || setsCount > 0 || progressCount > 0 || logsCount > 0 || restoredSession,
    setsCount,
    itemsCount,
    linksCount,
    progressCount,
    logsCount,
    restoredSession,
    legacyKeysDetected,
    backupCreatedAt,
  };
}
