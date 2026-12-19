export type SyncStatus = 'local' | 'pending' | 'syncing' | 'synced' | 'error';

export type MutationEntityType = 'item' | 'set' | 'set_item' | 'progress' | 'log' | 'source' | 'session' | 'settings';

export type MutationOperation = 'upsert' | 'delete';

export type MutationStatus = 'pending' | 'failed' | 'needs_attention';

export interface PendingMutation {
  id: string;
  entity_type: MutationEntityType;
  entity_id: string;
  operation: MutationOperation;
  payload: Record<string, unknown>;
  status: MutationStatus;
  retry_count: number;
  last_error?: string | null;
  next_retry_at: string;
  created_at: string;
  updated_at: string;
}

export interface SyncStateSnapshot {
  status: SyncStatus;
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  schemaMode: 'unknown' | 'v2' | 'legacy' | 'missing';
}
