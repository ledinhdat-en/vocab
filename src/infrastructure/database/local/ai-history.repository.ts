import { db, type LexiFlowDatabase } from './db';
import type { AIGenerationHistoryEntry } from '@/core/domain/ai';

export class AIHistoryRepository {
  constructor(private readonly database: LexiFlowDatabase = db) {}

  async add(entry: AIGenerationHistoryEntry): Promise<void> {
    await this.database.ai_history.put(entry);
  }

  async updateSavedCount(id: string, savedCount: number): Promise<void> {
    const existing = await this.database.ai_history.get(id);
    if (!existing) return;
    await this.database.ai_history.put({
      ...existing,
      saved_count: savedCount,
    });
  }

  async list(limit = 50): Promise<AIGenerationHistoryEntry[]> {
    return this.database.ai_history.orderBy('created_at').reverse().limit(limit).toArray();
  }

  async clear(): Promise<void> {
    await this.database.ai_history.clear();
  }
}
