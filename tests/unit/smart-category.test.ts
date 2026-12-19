import { describe, expect, it } from 'vitest';
import { STARTER_ITEMS } from '@/core/data/starter-pack';
import type { VocabularySet } from '@/core/domain/collection';
import {
  buildSmartGroups,
  findDuplicateSetGroups,
  inferCefrLevel,
  inferPrimaryTopic,
  isPhraseOrIdiom,
  matchesSmartFilter,
} from '@/core/services/SmartCategoryService';

describe('SmartCategoryService', () => {
  it('infers CEFR level from explicit tag first, falling back to difficulty', () => {
    const base = STARTER_ITEMS[0]!;
    expect(inferCefrLevel({ ...base, tags: ['C2', 'Economy'], difficulty: 2 })).toBe('C2');
    expect(inferCefrLevel({ ...base, tags: ['B1'], difficulty: 5 })).toBe('B1');
    expect(inferCefrLevel({ ...base, tags: ['IELTS'], difficulty: 2 })).toBe('B1');
    expect(inferCefrLevel({ ...base, tags: ['IELTS'], difficulty: 3 })).toBe('B2');
    expect(inferCefrLevel({ ...base, tags: ['IELTS'], difficulty: 4 })).toBe('C1');
    expect(inferCefrLevel({ ...base, tags: ['IELTS'], difficulty: 5 })).toBe('C2');
  });

  it('infers primary topic from bilingual keywords and tags', () => {
    const base = STARTER_ITEMS[0]!;
    expect(
      inferPrimaryTopic({
        ...base,
        term: 'carbon emission',
        definition_en: 'Release of greenhouse gases affecting climate change',
        meanings_vi: ['khí thải carbon'],
        tags: [],
      })
    ).toBe('environment');

    expect(
      inferPrimaryTopic({
        ...base,
        term: 'sanction',
        definition_en: 'An official penalty imposed on a country during a geopolitical conflict',
        meanings_vi: ['lệnh trừng phạt'],
        collocations: ['economic sanctions'],
        source_title: "The World's Most Ignored War Explained",
        tags: [],
      })
    ).toBe('law_politics');

    expect(
      inferPrimaryTopic({
        ...base,
        term: 'ubiquitous',
        definition_en: 'Present, appearing, or found everywhere',
        meanings_vi: ['có mặt khắp nơi'],
        collocations: ['ubiquitous presence'],
        source_title: '',
        tags: ['IELTS'],
      })
    ).toBe('reasoning');

    expect(
      inferPrimaryTopic({
        ...base,
        term: 'mitigate',
        definition_en: 'Make something less severe, harmful, or painful',
        meanings_vi: ['giảm nhẹ', 'giảm thiểu'],
        collocations: ['mitigate the impact'],
        source_title: '',
        tags: ['IELTS'],
      })
    ).toBe('change_impact');

    expect(
      inferPrimaryTopic({
        ...base,
        term: 'resilient',
        definition_en: 'Able to recover quickly from difficult conditions',
        meanings_vi: ['kiên cường', 'bền bỉ'],
        collocations: ['resilient mindset'],
        source_title: '',
        tags: [],
      })
    ).toBe('behavior');

    expect(
      inferPrimaryTopic({
        ...base,
        term: 'articulate',
        definition_en: 'Express an idea or feeling fluently and coherently',
        meanings_vi: ['diễn đạt rõ ràng'],
        collocations: ['articulate an argument'],
        source_title: '',
        tags: [],
      })
    ).toBe('communication');
  });

  it('builds smart CEFR, topic, and phrase groups accurately', () => {
    const phraseItem = {
      ...STARTER_ITEMS[0]!,
      id: 'item_phrase_1',
      term: 'bear the brunt of',
      item_type: 'phrase' as const,
      pos: 'idiom',
      difficulty: 4,
      tags: ['C1', 'Society'],
    };
    expect(isPhraseOrIdiom(phraseItem)).toBe(true);
    expect(matchesSmartFilter(phraseItem, 'cefr:C1')).toBe(true);
    expect(matchesSmartFilter(phraseItem, 'topic:society')).toBe(true);
    expect(matchesSmartFilter(phraseItem, 'type:phrases')).toBe(true);

    const groups = buildSmartGroups([phraseItem, STARTER_ITEMS[1]!], {
      item_phrase_1: {
        item_id: 'item_phrase_1',
        status: 'known',
        correct: 3,
        wrong: 0,
        streak: 3,
        mastery: 60,
        needs_review: false,
        next_review: '2026-12-22T00:00:00Z',
        mode_stats: {},
        revision: 3,
        updated_at: '2026-12-19T00:00:00Z',
      },
    });
    expect(groups.cefr.find((g) => g.key === 'C1')?.knownCount).toBe(1);
    expect(groups.phrases?.count).toBeGreaterThanOrEqual(1);
    expect(groups.topics.length).toBeGreaterThanOrEqual(1);
  });

  it('detects duplicate collection titles case-insensitively', () => {
    const mk = (id: string, title: string): VocabularySet => ({
      id,
      title,
      description: '',
      source: 'AI Studio',
      visibility: 'private',
      created_at: '2026-12-19T00:00:00Z',
      updated_at: '2026-12-19T00:00:00Z',
    });
    const groups = findDuplicateSetGroups([
      mk('1', 'IELTS Reading Extracted'),
      mk('2', '  ielts reading extracted '),
      mk('3', 'IELTS Reading Extracted'),
      mk('4', "The World's Most Ignored War Explained"),
      mk('5', "The World's Most Ignored War Explained"),
      mk('6', 'Unique Set'),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveLength(3);
    expect(groups[1]).toHaveLength(2);
  });
});
