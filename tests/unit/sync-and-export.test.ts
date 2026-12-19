import { describe, expect, it } from 'vitest';
import { STARTER_ITEMS, STARTER_SET, STARTER_SET_ITEMS } from '@/core/data/starter-pack';
import { mergeProgressRecords, mergeVocabularyItems } from '@/core/services/SyncService';
import { toV2RemoteSessionPayload } from '@/infrastructure/database/remote/repositories';
import {
  buildJsonBackup,
  exportItemsToCsv,
  exportItemsToTsv,
  parseCsvLine,
  parseImportContent,
} from '@/core/services/ExportService';
import { createEmptyProgress } from '@/features/practice/LearningEngine';

describe('SyncService conflict resolution', () => {
  it('merges progress by revision and updated_at instead of raw attempt count', () => {
    const local = {
      ...createEmptyProgress('mitigate', '2026-12-19T08:00:00Z'),
      correct: 10,
      wrong: 0,
      streak: 10,
      revision: 1,
    };
    const remote = {
      ...createEmptyProgress('mitigate', '2026-12-19T12:00:00Z'),
      correct: 2,
      wrong: 1,
      streak: 0,
      revision: 2,
    };
    expect(mergeProgressRecords(local, remote)).toEqual(remote);
  });

  it('prefers higher revision tombstone on VocabularyItem merge', () => {
    const local = { ...STARTER_ITEMS[0]!, revision: 2, deleted_at: null };
    const remote = {
      ...STARTER_ITEMS[0]!,
      revision: 3,
      deleted_at: '2026-12-19T12:00:00Z',
      updated_at: '2026-12-19T12:00:00Z',
    };
    expect(mergeVocabularyItems(local, remote).deleted_at).toBe('2026-12-19T12:00:00Z');
  });

  it('maps PracticeSession strictly to allowed v2 remote columns', () => {
    const payload = toV2RemoteSessionPayload(
      {
        id: 'sess_123',
        mode_override: 'adaptive',
        queue: [{ itemId: 'item_1', mode: 'active_recall' }],
        index: 3,
        correct: 2,
        wrong: 1,
        total_time_ms: 4520.6,
        total_questions: 5,
        completed: false,
        status: 'active',
        started_at: '2026-12-19T09:00:00Z',
        updated_at: '2026-12-19T09:05:00Z',
      },
      'user-uuid-1'
    );
    expect(payload).toEqual({
      id: 'sess_123',
      user_id: 'user-uuid-1',
      mode_override: 'adaptive',
      started_at: '2026-12-19T09:00:00Z',
      completed_at: null,
      total_questions: 5,
      correct_count: 2,
      wrong_count: 1,
      duration_ms: 4521,
      status: 'active',
    });
    expect(payload).not.toHaveProperty('queue');
    expect(payload).not.toHaveProperty('index');
    expect(payload).not.toHaveProperty('completed');
    expect(payload).not.toHaveProperty('updated_at');
  });
});

describe('ExportService', () => {
  it('round-trips JSON backup accurately', () => {
    const json = buildJsonBackup({
      sets: [STARTER_SET],
      items: STARTER_ITEMS.slice(0, 2),
      set_items: STARTER_SET_ITEMS.slice(0, 2),
      progress: [],
      logs: [],
    });
    const parsed = parseImportContent(json, 'backup.json');
    expect(parsed.format).toBe('json_backup');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.sets).toHaveLength(1);
  });

  it('exports and re-imports CSV with quoted commas safely', () => {
    const csv = exportItemsToCsv(STARTER_ITEMS.slice(0, 2));
    expect(parseCsvLine('"a, ""b""",c')).toEqual(['a, "b"', 'c']);
    const parsed = parseImportContent(csv, 'vocab.csv');
    expect(parsed.format).toBe('csv');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]!.term).toBe(STARTER_ITEMS[0]!.term);
  });

  it('exports TSV flashcards and parses plain word lists', () => {
    const tsv = exportItemsToTsv(STARTER_ITEMS.slice(0, 2));
    expect(tsv.split('\n')).toHaveLength(2);
    expect(tsv).toContain('\t');

    const txt = parseImportContent('mitigate - giảm nhẹ\nubiquitous\n');
    expect(txt.format).toBe('plain_text');
    expect(txt.items).toHaveLength(2);
    expect(txt.items[0]!.meanings_vi).toEqual(['giảm nhẹ']);
  });
});
