import { db, type LexiFlowDatabase } from './db';
import type { MutationEntityType, MutationOperation, PendingMutation } from '@/core/domain/sync';
import { uid } from '@/core/utils/id';

export const MAX_SYNC_RETRIES = 6;

export class SyncQueueRepository {
  constructor(private readonly database: LexiFlowDatabase = db) {}

  async enqueue(params: {
    entity_type: MutationEntityType;
    entity_id: string;
    operation: MutationOperation;
    payload: Record<string, unknown>;
  }): Promise<PendingMutation> {
    const now = new Date().toISOString();
    // Deduplicate pending upsert for the same entity (except append-only logs)
    if (params.entity_type !== 'log') {
      const existing = await this.database.pending_mutations
        .where('entity_id')
        .equals(params.entity_id)
        .filter((m) => m.entity_type === params.entity_type && m.status === 'pending')
        .first();
      if (existing) {
        const updated: PendingMutation = {
          ...existing,
          operation: params.operation,
          payload: params.payload,
          updated_at: now,
        };
        await this.database.pending_mutations.put(updated);
        return updated;
      }
    }

    const mutation: PendingMutation = {
      id: uid('mut'),
      entity_type: params.entity_type,
      entity_id: params.entity_id,
      operation: params.operation,
      payload: params.payload,
      status: 'pending',
      retry_count: 0,
      last_error: null,
      next_retry_at: now,
      created_at: now,
      updated_at: now,
    };
    await this.database.pending_mutations.put(mutation);
    return mutation;
  }

  async getAll(): Promise<PendingMutation[]> {
    return this.database.pending_mutations.orderBy('created_at').toArray();
  }

  async getReady(nowIso: string = new Date().toISOString()): Promise<PendingMutation[]> {
    const all = await this.database.pending_mutations.toArray();
    return all
      .filter((m) => (m.status === 'pending' || m.status === 'failed') && m.next_retry_at <= nowIso)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  async getCounts(): Promise<{ pending: number; failed: number; attention: number }> {
    const all = await this.database.pending_mutations.toArray();
    let pending = 0;
    let failed = 0;
    let attention = 0;
    for (const m of all) {
      if (m.status === 'pending') pending += 1;
      else if (m.status === 'failed') failed += 1;
      else attention += 1;
    }
    return { pending, failed, attention };
  }

  async remove(id: string): Promise<void> {
    await this.database.pending_mutations.delete(id);
  }

  async markRetry(id: string, errorMessage: string, fatal = false): Promise<PendingMutation | null> {
    const m = await this.database.pending_mutations.get(id);
    if (!m) return null;
    const retryCount = m.retry_count + 1;
    const exhausted = fatal || retryCount >= MAX_SYNC_RETRIES;
    // Exponential backoff: 2s, 4s, 8s, 16s, 32s, 64s (capped at 5m)
    const delayMs = Math.min(5 * 60 * 1000, 1000 * Math.pow(2, retryCount));
    const updated: PendingMutation = {
      ...m,
      retry_count: retryCount,
      status: exhausted ? 'needs_attention' : 'failed',
      last_error: errorMessage,
      next_retry_at: new Date(Date.now() + delayMs).toISOString(),
      updated_at: new Date().toISOString(),
    };
    await this.database.pending_mutations.put(updated);
    return updated;
  }

  async resetFailedForManualRetry(): Promise<void> {
    const now = new Date().toISOString();
    const all = await this.database.pending_mutations.toArray();
    const updates = all
      .filter((m) => m.status !== 'pending')
      .map((m) => ({
        ...m,
        status: 'pending' as const,
        retry_count: 0,
        next_retry_at: now,
        updated_at: now,
      }));
    if (updates.length) {
      await this.database.pending_mutations.bulkPut(updates);
    }
  }

  async clearAll(): Promise<void> {
    await this.database.pending_mutations.clear();
  }
}
