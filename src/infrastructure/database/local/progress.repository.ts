import { db, type LexiFlowDatabase } from './db';
import type { PracticeLog, PracticeSession, UserProgress } from '@/core/domain/progress';

export class ProgressRepository {
  constructor(private readonly database: LexiFlowDatabase = db) {}

  async getAllProgress(): Promise<UserProgress[]> {
    return this.database.progress.toArray();
  }

  async getProgressMap(): Promise<Record<string, UserProgress>> {
    const list = await this.database.progress.toArray();
    const map: Record<string, UserProgress> = {};
    for (const p of list) {
      map[p.item_id] = p;
    }
    return map;
  }

  async putProgress(progress: UserProgress): Promise<void> {
    await this.database.progress.put(progress);
  }

  async putManyProgress(list: UserProgress[]): Promise<void> {
    if (!list.length) return;
    await this.database.progress.bulkPut(list);
  }

  async getAllLogs(): Promise<PracticeLog[]> {
    const logs = await this.database.practice_logs.orderBy('answered_at').toArray();
    return logs;
  }

  async getRecentLogs(limit = 500): Promise<PracticeLog[]> {
    return this.database.practice_logs
      .orderBy('answered_at')
      .reverse()
      .limit(limit)
      .toArray()
      .then((rows) => rows.reverse());
  }

  async appendLog(log: PracticeLog): Promise<void> {
    // Append-only: never overwrite an existing event id
    const existing = await this.database.practice_logs.get(log.id);
    if (!existing) {
      await this.database.practice_logs.add(log);
    }
  }

  async appendManyLogs(logs: PracticeLog[]): Promise<number> {
    if (!logs.length) return 0;
    const ids = logs.map((l) => l.id);
    const existing = await this.database.practice_logs.bulkGet(ids);
    const existingSet = new Set(existing.filter(Boolean).map((x) => x!.id));
    const fresh = logs.filter((l) => !existingSet.has(l.id));
    if (fresh.length) {
      await this.database.practice_logs.bulkPut(fresh);
    }
    return fresh.length;
  }

  async saveSession(session: PracticeSession): Promise<void> {
    await this.database.practice_sessions.put(session);
  }

  async getActiveSession(): Promise<PracticeSession | null> {
    const active = await this.database.practice_sessions
      .where('status')
      .equals('active')
      .reverse()
      .sortBy('updated_at');
    const latest = active[active.length - 1];
    if (latest && !latest.completed && latest.index < latest.queue.length) {
      return latest;
    }
    return null;
  }

  async getAllSessions(): Promise<PracticeSession[]> {
    const all = await this.database.practice_sessions.orderBy('started_at').reverse().toArray();
    return all;
  }

  async recordAnswerTransaction(progress: UserProgress, log: PracticeLog): Promise<void> {
    await this.database.transaction('rw', [this.database.progress, this.database.practice_logs], async () => {
      await this.database.progress.put(progress);
      const existing = await this.database.practice_logs.get(log.id);
      if (!existing) {
        await this.database.practice_logs.add(log);
      }
    });
  }
}
