import { describe, expect, it } from 'vitest';
import type { CommunityPack, CommunityPackItemSnapshot } from '@/core/domain/collection';
import type { VocabularyItem } from '@/core/domain/vocabulary';
import {
  buildExistingTermIndex,
  countOwnedSnapshots,
  filterNewSnapshots,
  findRedundantCombinedPackIds,
  groupCommunityPacks,
} from '@/core/services/CommunityGrouping';

function snap(term: string): CommunityPackItemSnapshot {
  return {
    term,
    item_type: 'word',
    pos: 'noun',
    ipa: '/test/',
    meanings_vi: ['nghĩa'],
    definition_en: 'definition',
    accepted_answers: [term],
    synonyms: [],
    antonyms: [],
    collocations: [],
    examples: [{ en: `Example with ${term}.`, vi: 'Ví dụ.', blank: term }],
    tags: ['C1'],
    difficulty: 4,
  };
}

function pack(overrides: Partial<CommunityPack> & { id: string; title: string }): CommunityPack {
  return {
    owner_id: 'owner_1',
    description: '',
    source: 'Chia sẻ bởi LexiFlow',
    author_label: 'LexiFlow',
    status: 'published',
    published_at: '2026-12-23T15:00:01Z',
    created_at: '2026-12-23T15:00:01Z',
    updated_at: '2026-12-23T15:00:01Z',
    items: [],
    ...overrides,
  };
}

describe('CommunityGrouping', () => {
  it('groups LexiFlow batches into sorted series while keeping user packs separate', () => {
    const input: CommunityPack[] = [
      pack({
        id: 'pack_lf4_all_500',
        title: 'Trọn bộ 500 Học thuật',
        published_at: '2026-12-23T15:00:11Z',
        items: [snap('cogent'), snap('anomaly')],
      }),
      pack({
        id: 'pack_lf4_02_research',
        title: 'Nghiên cứu',
        published_at: '2026-12-23T15:00:09Z',
        items: [snap('anomaly')],
      }),
      pack({
        id: 'pack_lf4_01_argumentation',
        title: 'Lập luận',
        published_at: '2026-12-23T15:00:10Z',
        items: [snap('cogent')],
      }),
      pack({
        id: 'pack_lf_11_polysemous',
        title: 'Nghĩa phụ',
        published_at: '2026-12-23T12:00:01Z',
        items: [snap('sound')],
      }),
      pack({
        id: 'pack_lf_01_landforms',
        title: 'Địa hình',
        published_at: '2026-12-23T12:00:11Z',
        items: [snap('boulder')],
      }),
      pack({
        id: 'pack_user_123',
        title: 'Bộ từ của @dat',
        author_label: 'dat',
        source: 'Chia sẻ bởi dat',
        published_at: '2026-12-22T10:00:00Z',
        items: [snap('custom')],
      }),
    ];

    const grouped = groupCommunityPacks(input, 'vi');
    expect(grouped).toHaveLength(3);

    expect(grouped[0]!.kind).toBe('series');
    if (grouped[0]!.kind === 'series') {
      expect(grouped[0]!.seriesKey).toBe('lf4');
      expect(grouped[0]!.sections.map((s) => s.id)).toEqual([
        'pack_lf4_01_argumentation',
        'pack_lf4_02_research',
      ]);
      expect(grouped[0]!.allItems.map((i) => i.term)).toEqual(['cogent', 'anomaly']);
    }

    expect(grouped[1]!.kind).toBe('series');
    if (grouped[1]!.kind === 'series') {
      expect(grouped[1]!.seriesKey).toBe('lf');
      expect(grouped[1]!.sections.map((s) => s.id)).toEqual([
        'pack_lf_01_landforms',
        'pack_lf_11_polysemous',
      ]);
    }

    expect(grouped[2]!.kind).toBe('pack');
    if (grouped[2]!.kind === 'pack') {
      expect(grouped[2]!.pack.id).toBe('pack_user_123');
    }
  });

  it('skips redundant combined pack IDs only when sibling category packs exist', () => {
    const redundant = findRedundantCombinedPackIds([
      { id: 'pack_lf4_all_500', author_label: 'LexiFlow' },
      { id: 'pack_lf4_01_arg', author_label: 'LexiFlow' },
      { id: 'pack_lf5_all_500', author_label: 'LexiFlow' },
      { id: 'pack_lf3_all_500', author_label: 'dat' },
      { id: 'pack_lf3_01_home', author_label: 'dat' },
    ]);

    expect(redundant.has('pack_lf4_all_500')).toBe(true);
    expect(redundant.has('pack_lf5_all_500')).toBe(false);
    expect(redundant.has('pack_lf3_all_500')).toBe(false);
  });

  it('keeps combined pack as fallback when no category packs exist in a series', () => {
    const grouped = groupCommunityPacks(
      [
        pack({
          id: 'pack_lf5_all_500',
          title: 'Future Batch 5',
          items: [snap('word1')],
        }),
      ],
      'en'
    );
    expect(grouped).toHaveLength(1);
    expect(grouped[0]!.kind).toBe('series');
    if (grouped[0]!.kind === 'series') {
      expect(grouped[0]!.title).toBe('Future Batch 5');
      expect(grouped[0]!.sections).toHaveLength(1);
      expect(grouped[0]!.allItems).toHaveLength(1);
    }
  });

  it('builds a fast term index handling spelling variants and deleted items', () => {
    const existing = [
      {
        id: '1',
        term: 'pedestrianise',
        normalized_term: 'pedestrianise',
        deleted_at: null,
      },
      {
        id: '2',
        term: 'cogent',
        normalized_term: 'cogent',
        deleted_at: '2026-12-23T00:00:00Z',
      },
    ] as unknown as VocabularyItem[];

    const idx = buildExistingTermIndex(existing);
    const list = [snap('pedestrianize'), snap('cogent'), snap('Cogent'), snap('panacea')];

    expect(countOwnedSnapshots(list, idx)).toEqual({ owned: 1, fresh: 3, total: 4 });
    const filtered = filterNewSnapshots(list, idx);
    expect(filtered.fresh.map((s) => s.term)).toEqual(['cogent', 'panacea']);
    expect(filtered.skipped).toBe(2);
  });

  it('computes exact totalCount and allLoaded=false for lightweight summary packs', () => {
    const grouped = groupCommunityPacks(
      [
        pack({
          id: 'pack_lf4_01_arg',
          title: 'Lập luận',
          items: [],
          item_count: 50,
          items_loaded: false,
        }),
        pack({
          id: 'pack_lf4_02_tech',
          title: 'Công nghệ',
          items: [],
          item_count: 50,
          items_loaded: false,
        }),
      ],
      'vi'
    );
    expect(grouped).toHaveLength(1);
    expect(grouped[0]!.kind).toBe('series');
    if (grouped[0]!.kind === 'series') {
      expect(grouped[0]!.totalCount).toBe(100);
      expect(grouped[0]!.allLoaded).toBe(false);
      expect(grouped[0]!.sections).toHaveLength(2);
    }
  });
});
