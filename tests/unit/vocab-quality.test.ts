import { describe, expect, it } from 'vitest';
import { inferExpressionType } from '@/core/domain/vocabulary';
import {
  inspectVocabularyQuality,
  repairVocabularyItemLabels,
  summarizeDatasetHealth,
} from '@/core/services/VocabQualityService';
import { createManualVocabularyItem } from '@/core/services/VocabularyService';
import { QuestionGenerator } from '@/features/practice/QuestionGenerator';
import { matchesSmartFilter } from '@/core/services/SmartCategoryService';

describe('ExpressionType classification & VocabQualityService audit rules', () => {
  it('reclassifies "struck on" as fixed_expression and flags phrasal verb mislabeling', () => {
    const expr = inferExpressionType({
      term: 'struck on',
      pos: 'phrasal verb',
      explicit: 'phrasal_verb',
    });
    expect(expr).toBe('fixed_expression');

    const issues = inspectVocabularyQuality({
      term: 'struck on',
      pos: 'phrasal verb',
      meanings_vi: ['say mê, thích thú'],
    });
    expect(issues.some((i) => i.code === 'mislabeled_phrasal_verb')).toBe(true);
  });

  it('flags "taken shape" for both mislabeled phrasal verb and unlemmatized participle head', () => {
    const expr = inferExpressionType({
      term: 'taken shape',
      pos: 'phrasal verb',
    });
    expect(expr).toBe('collocation');

    const issues = inspectVocabularyQuality({
      term: 'taken shape',
      pos: 'phrasal verb',
      meanings_vi: ['đã định hình'],
    });
    expect(issues.some((i) => i.code === 'mislabeled_phrasal_verb')).toBe(true);
    expect(issues.some((i) => i.code === 'unlemmatized_term')).toBe(true);
  });

  it('accepts genuine phrasal verbs like "account for" and "come up with" without false warnings', () => {
    const issues1 = inspectVocabularyQuality({
      term: 'account for',
      pos: 'phrasal verb',
      meanings_vi: ['chiếm tỷ lệ, giải thích cho'],
      collocations: ['account for a large proportion'],
      antonyms: [],
    });
    const issues2 = inspectVocabularyQuality({
      term: 'come up with',
      pos: 'phrasal verb',
      meanings_vi: ['nghĩ ra, đề xuất'],
      collocations: ['come up with a viable solution'],
      antonyms: [],
    });
    expect(issues1).toHaveLength(0);
    expect(issues2).toHaveLength(0);
  });

  it('flags unnatural coined antonyms ("environmentally unconscious"), comparative lemmas ("slimmer"), free phrases ("shrinking open land"), and tautological/padded collocations', () => {
    const envIssues = inspectVocabularyQuality({
      term: 'environmentally minded',
      pos: 'adjective',
      meanings_vi: ['có ý thức bảo vệ môi trường'],
      antonyms: ['environmentally unconscious'],
    });
    expect(envIssues.some((i) => i.code === 'awkward_antonym')).toBe(true);

    const slimIssues = inspectVocabularyQuality({
      term: 'slimmer',
      pos: 'adjective',
      ipa: '/ˈslɪmər/',
      meanings_vi: ['mảnh mai hơn'],
    });
    expect(slimIssues.some((i) => i.code === 'unlemmatized_term')).toBe(true);

    const freePhraseIssues = inspectVocabularyQuality({
      term: 'shrinking open land',
      pos: 'phrase',
      meanings_vi: ['diện tích đất trống thu hẹp'],
      collocations: ['loss of shrinking open land'],
    });
    expect(freePhraseIssues.some((i) => i.code === 'free_phrase_suspect')).toBe(true);
    expect(freePhraseIssues.some((i) => i.code === 'tautological_collocation')).toBe(true);

    const tautoIssues = inspectVocabularyQuality({
      term: 'strengthen',
      pos: 'verb',
      ipa: '/ˈstreŋθn/',
      meanings_vi: ['củng cố'],
      collocations: ['strongly strengthening the argument'],
    });
    expect(tautoIssues.some((i) => i.code === 'tautological_collocation')).toBe(true);
  });

  it('summarizes dataset health across all 6 expression types and supports expr: filters', () => {
    const itemWord = createManualVocabularyItem({
      term: 'odds',
      pos: 'noun',
      ipa: '/ɒdz/',
      meaningsVi: ['khả năng, xác suất'],
      usageNote: 'Phân biệt với at odds with (mâu thuẫn) và against all odds (bất chấp nghịch cảnh).',
      originalSentence: 'The odds of finding intact specimens remain slim.',
      sourceType: 'passage',
      aiGenerated: true,
    });
    const itemIdiom = createManualVocabularyItem({
      term: 'against all odds',
      pos: 'idiom',
      meaningsVi: ['bất chấp mọi nghịch cảnh'],
      aiGenerated: false,
    });

    const summary = summarizeDatasetHealth([itemWord, itemIdiom]);
    expect(summary.totalItems).toBe(2);
    expect(summary.withOriginalSentenceCount).toBe(1);
    expect(summary.byExpressionType.single_word).toBe(1);
    expect(summary.byExpressionType.idiom).toBe(1);
    expect(summary.byVerificationStatus.unverified).toBe(1);
    expect(summary.byVerificationStatus.human_verified).toBe(1);

    expect(matchesSmartFilter(itemWord, 'expr:single_word')).toBe(true);
    expect(matchesSmartFilter(itemIdiom, 'expr:idiom')).toBe(true);
    expect(matchesSmartFilter(itemWord, 'expr:idiom')).toBe(false);
  });

  it('prioritizes original_sentence over AI examples[0] in Context Fill practice', () => {
    const item = createManualVocabularyItem({
      term: 'take shape',
      acceptedAnswers: ['take shape', 'taken shape'],
      pos: 'collocation',
      meaningsVi: ['hình thành rõ nét'],
      originalSentence: 'Over the past decade, a coherent climate treaty has finally taken shape.',
      sourceTitle: 'Cambridge IELTS 18',
      examples: [
        {
          en: 'AI generated generic example where plans take shape.',
          vi: 'Ví dụ AI tạo.',
          blank: 'take shape',
        },
      ],
    });

    const q = QuestionGenerator.makeContext(item);
    expect(q.mode).toBe('context');
    expect(q.promptTitle).toContain('coherent climate treaty has finally ________.');
    expect(q.promptSub).toContain('Cambridge IELTS 18');
    expect(q.accepted).toContain('taken shape');
    expect(q.accepted).toContain('take shape');
  });

  it('classifies slot-bearing sentence structures like "a fondness for something comes through in something" as structure and auto-repairs existing mislabeled data idempotently', () => {
    const mislabeled = {
      ...createManualVocabularyItem({
        term: 'a fondness for something comes through in something',
        pos: 'collocation',
        meaningsVi: ['sự yêu thích cái gì thể hiện rõ qua cái gì'],
      }),
      item_type: 'phrase' as const,
      expression_type: 'collocation' as const,
      pos: 'collocation',
    };

    expect(
      inferExpressionType({
        term: mislabeled.term,
        pos: 'collocation',
        explicit: 'collocation',
      })
    ).toBe('structure');

    const issues = inspectVocabularyQuality(mislabeled);
    expect(issues.some((i) => i.code === 'mislabeled_structure')).toBe(true);

    const repaired = repairVocabularyItemLabels(mislabeled);
    expect(repaired).not.toBeNull();
    expect(repaired!.item_type).toBe('structure');
    expect(repaired!.expression_type).toBe('structure');
    expect(repaired!.pos).toBe('structure');
    expect(repaired!.revision).toBe(mislabeled.revision + 1);

    // Idempotent: running repair again returns null
    expect(repairVocabularyItemLabels(repaired!)).toBeNull();
    expect(matchesSmartFilter(repaired!, 'expr:structure')).toBe(true);
  });
});
