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

  it('never wipes local original_sentence, non-manual source_type, or verification status when merging a stripped remote row', () => {
    const ts = '2026-12-20T10:00:00Z';
    const local = {
      ...STARTER_ITEMS[0]!,
      revision: 1,
      updated_at: ts,
      source_type: 'passage' as const,
      source_title: 'IELTS Reading Test 3',
      original_sentence: 'Policymakers sought to mitigate the severe fallout of inflation.',
      expression_type: 'single_word' as const,
      usage_note: 'Dùng với rủi ro hoặc hậu quả tiêu cực.',
      verification_status: 'human_verified' as const,
      verified_fields: ['pos' as const, 'meanings_vi' as const],
    };
    const strippedRemote = {
      ...STARTER_ITEMS[0]!,
      revision: 1,
      updated_at: ts,
      source_id: null,
      source_type: 'manual' as const,
      source_title: null,
      original_sentence: null,
      verification_status: 'unverified' as const,
      verified_fields: [],
    };

    const merged = mergeVocabularyItems(local, strippedRemote);
    expect(merged.original_sentence).toBe(
      'Policymakers sought to mitigate the severe fallout of inflation.'
    );
    expect(merged.source_type).toBe('passage');
    expect(merged.source_title).toBe('IELTS Reading Test 3');
    expect(merged.usage_note).toBe('Dùng với rủi ro hoặc hậu quả tiêu cực.');
    expect(merged.verification_status).toBe('human_verified');
    expect(merged.confidence).toBeNull();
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
    expect(parsed.items[0]!.confidence).toBeNull();
    expect(parsed.items[0]!.expression_type).toBeDefined();
    expect(parsed.items[0]!.verification_status).toBeDefined();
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
