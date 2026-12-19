import Dexie, { type Table } from 'dexie';
import type { VocabularyItem, VocabularySource } from '@/core/domain/vocabulary';
import type { VocabularySet, VocabularySetItem } from '@/core/domain/collection';
import type { PracticeLog, PracticeSession, UserProgress } from '@/core/domain/progress';
import type { PendingMutation } from '@/core/domain/sync';
import type { AIGenerationHistoryEntry } from '@/core/domain/ai';
import { APP_CONFIG } from '@/app/app-config';

export interface AppMetadataRecord {
  key: string;
  value: unknown;
  updated_at: string;
}

export class LexiFlowDatabase extends Dexie {
  vocabulary_sets!: Table<VocabularySet, string>;
  vocabulary_items!: Table<VocabularyItem, string>;
  vocabulary_set_items!: Table<VocabularySetItem, [string, string]>;
  progress!: Table<UserProgress, string>;
  practice_sessions!: Table<PracticeSession, string>;
  practice_logs!: Table<PracticeLog, string>;
  sources!: Table<VocabularySource, string>;
  pending_mutations!: Table<PendingMutation, string>;
  ai_history!: Table<AIGenerationHistoryEntry, string>;
  app_metadata!: Table<AppMetadataRecord, string>;

  constructor(dbName: string = APP_CONFIG.dbName) {
    super(dbName);
    this.version(1).stores({
      vocabulary_sets: 'id, updated_at, deleted_at',
      vocabulary_items: 'id, normalized_term, updated_at, deleted_at, source_id',
      vocabulary_set_items: '[set_id+item_id], set_id, item_id, added_at',
      progress: 'item_id, status, next_review, updated_at',
      practice_sessions: 'id, status, started_at, updated_at',
      practice_logs: 'id, session_id, item_id, mode, answered_at',
      sources: 'id, source_type, captured_at',
      pending_mutations: 'id, entity_type, entity_id, status, next_retry_at, created_at',
      ai_history: 'id, task_type, status, created_at',
      app_metadata: 'key',
    });
  }
}

export const db = new LexiFlowDatabase();

export async function isIndexedDBHealthy(): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return false;
  try {
    await db.open();
    return true;
  } catch {
    return false;
  }
}
