import type { PracticeMode, PracticeQuestion } from '@/core/domain/practice';
import type { VocabularyItem } from '@/core/domain/vocabulary';

/**
 * Pure TypeScript port of LexiFlow v1 QuestionGenerator.
 * Preserves all 6 exercise modes verbatim (P0 requirement).
 */
export const QuestionGenerator = {
  generate(
    itemId: string,
    mode: PracticeMode,
    allItems: VocabularyItem[],
    rng: () => number = Math.random
  ): PracticeQuestion | null {
    const item = allItems.find((i) => !i.deleted_at && i.id === itemId);
    if (!item) return null;
    switch (mode) {
      case 'multiple_choice':
        return this.makeMultipleChoice(item, allItems, rng);
      case 'active_recall':
        return this.makeActiveRecall(item);
      case 'listening':
        return this.makeListening(item);
      case 'missing_letters':
        return this.makeMissingLetters(item);
      case 'context':
        return this.makeContext(item);
      case 'collocation':
        return this.makeCollocation(item, allItems, rng);
      default:
        return this.makeMultipleChoice(item, allItems, rng);
    }
  },

  makeMultipleChoice(
    item: VocabularyItem,
    allItems: VocabularyItem[],
    rng: () => number = Math.random
  ): PracticeQuestion {
    const correctText = item.meanings_vi.join(', ');
    const distractors = allItems
      .filter((o) => !o.deleted_at && o.id !== item.id && o.meanings_vi?.length)
      .sort(() => rng() - 0.5)
      .slice(0, 3)
      .map((o) => o.meanings_vi.join(', '));
    const fallbacks = [
      'tăng cường, củng cố',
      'phân biệt, nhận diện',
      'duy trì ổn định',
      'trì hoãn, kéo dài',
    ];
    while (distractors.length < 3) {
      const fb = fallbacks[distractors.length] || 'mở rộng phạm vi';
      distractors.push(fb === correctText ? 'mở rộng phạm vi' : fb);
    }
    const options = [
      { text: correctText, isCorrect: true },
      ...distractors.map((t) => ({ text: t, isCorrect: false })),
    ].sort(() => rng() - 0.5);

    return {
      mode: 'multiple_choice',
      item,
      promptTitle: item.term,
      promptSub: [item.ipa, item.pos].filter(Boolean).join(' · '),
      options,
    };
  },

  makeActiveRecall(item: VocabularyItem): PracticeQuestion {
    return {
      mode: 'active_recall',
      item,
      promptTitle: item.meanings_vi.join(' / '),
      promptSub: item.definition_en || '',
      accepted: [item.term, ...(item.accepted_answers || [])],
    };
  },

  makeListening(item: VocabularyItem): PracticeQuestion {
    return {
      mode: 'listening',
      item,
      promptTitle: 'Nghe và gõ lại từ',
      promptSub: item.pos
        ? `Loại từ: ${item.pos}`
        : 'Nhấn Space để nghe lại · Shift + Space để nghe chậm',
      accepted: [item.term, ...(item.accepted_answers || [])],
    };
  },

  makeMissingLetters(item: VocabularyItem): PracticeQuestion {
    const chars = item.term.split('');
    const masked = chars
      .map((ch, idx) => {
        if (ch === ' ' || ch === '-') return ch;
        if (idx === 0 || idx === chars.length - 1) return ch;
        return idx % 2 === 1 ? '_' : ch;
      })
      .join(' ');
    return {
      mode: 'missing_letters',
      item,
      promptTitle: masked,
      promptSub: item.meanings_vi.join(', '),
      accepted: [item.term, ...(item.accepted_answers || [])],
    };
  },

  makeContext(item: VocabularyItem): PracticeQuestion {
    const candidates = [item.term, ...(item.accepted_answers || [])]
      .map((s) => s.trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);

    if (item.original_sentence && item.original_sentence.trim()) {
      const orig = item.original_sentence.trim();
      const matchedSurface = candidates.find((cand) => {
        const re = new RegExp(cand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        return re.test(orig);
      });
      if (matchedSurface) {
        const regex = new RegExp(matchedSurface.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        return {
          mode: 'context',
          item,
          promptTitle: orig.replace(regex, '________'),
          promptSub: item.source_title
            ? `${item.meanings_vi.join(', ')} · (${item.source_title})`
            : item.meanings_vi.join(', '),
          accepted: Array.from(new Set([matchedSurface, item.term, ...(item.accepted_answers || [])])),
        };
      }
    }

    const ex = item.examples[0];
    if (!ex) {
      return this.makeActiveRecall(item);
    }
    const target = ex.blank || item.term;
    const regex = new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    return {
      mode: 'context',
      item,
      promptTitle: ex.en.replace(regex, '________'),
      promptSub: ex.vi || item.meanings_vi.join(', '),
      accepted: Array.from(new Set([target, item.term, ...(item.accepted_answers || [])])),
    };
  },

  makeCollocation(
    item: VocabularyItem,
    allItems: VocabularyItem[],
    rng: () => number = Math.random
  ): PracticeQuestion {
    const correctColloc = item.collocations[0] || item.term;
    const distractors = allItems
      .filter((o) => !o.deleted_at && o.id !== item.id && o.collocations?.length)
      .sort(() => rng() - 0.5)
      .slice(0, 3)
      .map((o) => o.collocations[0]!)
      .filter(Boolean);
    const fallbacks = [
      'make a rapid decision',
      'take heavy responsibility',
      'conduct a broad survey',
    ];
    while (distractors.length < 3) {
      distractors.push(fallbacks[distractors.length] || 'achieve steady progress');
    }

    const options = [
      { text: correctColloc, isCorrect: true },
      ...distractors.map((t) => ({ text: t, isCorrect: false })),
    ].sort(() => rng() - 0.5);

    return {
      mode: 'collocation',
      item,
      promptTitle: item.term,
      promptSub: `Chọn collocation tự nhiên · ${item.meanings_vi.join(', ')}`,
      options,
    };
  },
};
