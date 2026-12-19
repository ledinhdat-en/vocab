import { describe, expect, it } from 'vitest';
import { LexiFlowDatabase } from '@/infrastructure/database/local/db';
import { runV1ToV2Migration } from '@/infrastructure/database/local/migration';

function seedLegacyDb(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = (ev) => {
      const db = (ev.target as IDBOpenDBRequest).result;
      db.createObjectStore('sets', { keyPath: 'id' });
      db.createObjectStore('items', { keyPath: 'id' });
      db.createObjectStore('progress', { keyPath: 'item_id' });
      db.createObjectStore('logs', { keyPath: 'id' });
    };
    req.onsuccess = (ev) => {
      const db = (ev.target as IDBOpenDBRequest).result;
      const tx = db.transaction(['sets', 'items', 'progress', 'logs'], 'readwrite');
      tx.objectStore('sets').put({
        id: 'set_legacy_1',
        title: 'Legacy IELTS',
        source: 'Starter',
        is_public: false,
        created_at: '2026-01-01T00:00:00.000Z',
      });
      tx.objectStore('items').put({
        id: 'legacy_mitigate',
        set_id: 'set_legacy_1',
        term: 'mitigate',
        type: 'word',
        pos: 'verb',
        ipa: '/ˈmɪtɪɡeɪt/',
        meanings_vi: ['giảm nhẹ'],
        definition_en: 'Make less severe.',
        collocations: ['mitigate risks'],
        examples: [{ en: 'Mitigate risks now.', vi: 'Giảm rủi ro ngay.', blank: 'mitigate' }],
        tags: ['IELTS'],
        difficulty: 3,
        created_at: '2026-01-02T00:00:00.000Z',
      });
      tx.objectStore('progress').put({
        item_id: 'legacy_mitigate',
        status: 'learning',
        correct: 2,
        wrong: 1,
        streak: 1,
        mastery: 30,
        needs_review: false,
        next_review: '2026-12-20T00:00:00.000Z',
        mode_stats: {},
      });
      tx.objectStore('logs').put({
        id: 'log_legacy_1',
        item_id: 'legacy_mitigate',
        mode: 'multiple_choice',
        is_correct: true,
        is_timeout: false,
        response_time: 2.3,
        answered_at: '2026-12-01T08:00:00.000Z',
      });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}

describe('v1 -> v2 IndexedDB migration', () => {
  it('migrates all legacy stores idempotently and preserves IDs/timestamps', async () => {
    const legacyName = `LexiFlowDB_legacy_test_${Date.now()}`;
    const v2Name = `lexiflow_v2_test_${Date.now()}`;
    await seedLegacyDb(legacyName);

    const targetDb = new LexiFlowDatabase(v2Name);
    const first = await runV1ToV2Migration(targetDb, {
      legacyDbName: legacyName,
      deviceId: 'dev_test',
    });

    expect(first.migrated).toBe(true);
    expect(first.setsCount).toBe(1);
    expect(first.itemsCount).toBe(1);
    expect(first.linksCount).toBe(1);
    expect(first.progressCount).toBe(1);
    expect(first.logsCount).toBe(1);

    const item = await targetDb.vocabulary_items.get('legacy_mitigate');
    expect(item?.term).toBe('mitigate');
    expect(item?.created_at).toBe('2026-01-02T00:00:00.000Z');

    const link = await targetDb.vocabulary_set_items.get(['set_legacy_1', 'legacy_mitigate']);
    expect(link).toBeTruthy();

    const prog = await targetDb.progress.get('legacy_mitigate');
    expect(prog?.mastery).toBe(30);

    const log = await targetDb.practice_logs.get('log_legacy_1');
    expect(log?.response_time_ms).toBe(2300);

    // Second run must be idempotent (no duplicate or re-migration)
    const second = await runV1ToV2Migration(targetDb, {
      legacyDbName: legacyName,
      deviceId: 'dev_test',
    });
    expect(second.migrated).toBe(false);
    expect(second.skippedReason).toBe('already_migrated');

    targetDb.close();
  });
});
