import { describe, expect, it } from 'vitest';
import { STARTER_ITEMS, STARTER_SET } from '@/core/data/starter-pack';
import { detectDuplicates, searchEverywhere } from '@/core/services/VocabularyService';

describe('VocabularyService', () => {
  it('detects exact, normalized, and US/UK spelling duplicates', () => {
    expect(detectDuplicates('mitigate', 'verb', STARTER_ITEMS)[0]?.matchType).toBe('exact');
    expect(detectDuplicates('  MITIGATE  ', undefined, STARTER_ITEMS)[0]?.matchType).toBe('normalized');
    expect(detectDuplicates('scrutinise', 'verb', STARTER_ITEMS)[0]?.matchType).toBe('spelling_variant');
    expect(detectDuplicates('ephemeral', 'adjective', STARTER_ITEMS)).toHaveLength(0);
  });

  it('searches across English, Vietnamese (diacritic-insensitive), collocations, and collections', () => {
    const viRes = searchEverywhere('giam nhe', STARTER_ITEMS, [STARTER_SET]);
    expect(viRes.items.some((i) => i.id === 'mitigate')).toBe(true);

    const colRes = searchEverywhere('climate change', STARTER_ITEMS, [STARTER_SET]);
    expect(colRes.collocations.some((c) => c.item.id === 'mitigate')).toBe(true);

    const setRes = searchEverywhere('academic core', STARTER_ITEMS, [STARTER_SET]);
    expect(setRes.collections.some((s) => s.id === STARTER_SET.id)).toBe(true);
  });
});
