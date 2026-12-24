import type { PracticeMode, PracticeQuestion, QuestionOption } from '@/core/domain/practice';
import type { VocabularyItem } from '@/core/domain/vocabulary';
import { normalizeAnswer } from '@/core/utils/normalize';

const FALLBACK_TERMS = ['mitigate', 'substantial', 'resilient', 'coherent', 'pragmatic', 'catalyst'];
const FALLBACK_MEANINGS = [
  'tăng cường, củng cố',
  'phân biệt, nhận diện',
  'duy trì ổn định',
  'trì hoãn, kéo dài',
];

function primaryPos(pos?: string): string {
  return String(pos || '')
    .toLowerCase()
    .split(/[/,|]/)[0]!
    .trim();
}

function buildTermOptions(
  correctText: string,
  item: VocabularyItem,
  allItems: VocabularyItem[],
  rng: () => number
): QuestionOption[] {
  const correctNorm = normalizeAnswer(correctText);
  const itemPos = primaryPos(item.pos);
  const pool = allItems.filter(
    (o) => !o.deleted_at && o.id !== item.id && normalizeAnswer(o.term) !== correctNorm
  );

  // Prefer same part-of-speech distractors so grammar doesn't give away the answer
  const samePos = itemPos
    ? pool.filter((o) => primaryPos(o.pos) === itemPos).sort(() => rng() - 0.5)
    : [];
  const otherPos = pool
    .filter((o) => !itemPos || primaryPos(o.pos) !== itemPos)
    .sort(() => rng() - 0.5);

  const distractors: string[] = [];
  const seen = new Set<string>([correctNorm]);
  for (const cand of [...samePos, ...otherPos]) {
    if (distractors.length >= 3) break;
    const norm = normalizeAnswer(cand.term);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    distractors.push(cand.term);
  }
  for (const fb of FALLBACK_TERMS) {
    if (distractors.length >= 3) break;
    const norm = normalizeAnswer(fb);
    if (seen.has(norm)) continue;
    seen.add(norm);
    distractors.push(fb);
  }

  return [
    { text: correctText, isCorrect: true },
    ...distractors.slice(0, 3).map((text) => ({ text, isCorrect: false })),
  ].sort(() => rng() - 0.5);
}

/**
 * Pure TypeScript QuestionGenerator.
 * Supports both classic 6-mode (choice + typing) and 6-variety Choice-Only mode
 * (100% 4-option multiple choice across EN→VI, VI→EN, Audio→EN, EN→EN Definition, Context Cloze, and Collocation).
 */
export const QuestionGenerator = {
  generate(
    itemId: string,
    mode: PracticeMode,
    allItems: VocabularyItem[],
    rng: () => number = Math.random,
    opts?: { choiceOnly?: boolean }
  ): PracticeQuestion | null {
    const item = allItems.find((i) => !i.deleted_at && i.id === itemId);
    if (!item) return null;
    const choiceOnly = Boolean(opts?.choiceOnly);

    switch (mode) {
      case 'multiple_choice':
        return this.makeMultipleChoice(item, allItems, rng);
      case 'active_recall':
        return choiceOnly
          ? this.makeReverseChoice(item, allItems, rng)
          : this.makeActiveRecall(item);
      case 'listening':
        return choiceOnly
          ? this.makeListeningChoice(item, allItems, rng)
          : this.makeListening(item);
      case 'missing_letters':
        return choiceOnly
          ? this.makeDefinitionChoice(item, allItems, rng)
          : this.makeMissingLetters(item);
      case 'context':
        return choiceOnly
          ? this.makeContextChoice(item, allItems, rng)
          : this.makeContext(item);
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
    const itemPos = primaryPos(item.pos);
    const pool = allItems.filter((o) => !o.deleted_at && o.id !== item.id && o.meanings_vi?.length);
    const samePos = itemPos
      ? pool.filter((o) => primaryPos(o.pos) === itemPos).sort(() => rng() - 0.5)
      : [];
    const otherPos = pool
      .filter((o) => !itemPos || primaryPos(o.pos) !== itemPos)
      .sort(() => rng() - 0.5);

    const distractors: string[] = [];
    const seen = new Set<string>([correctText.toLowerCase()]);
    for (const o of [...samePos, ...otherPos]) {
      if (distractors.length >= 3) break;
      const m = o.meanings_vi.join(', ');
      if (!m || seen.has(m.toLowerCase())) continue;
      seen.add(m.toLowerCase());
      distractors.push(m);
    }
    for (const fb of FALLBACK_MEANINGS) {
      if (distractors.length >= 3) break;
      if (seen.has(fb.toLowerCase())) continue;
      seen.add(fb.toLowerCase());
      distractors.push(fb);
    }

    const options = [
      { text: correctText, isCorrect: true },
      ...distractors.slice(0, 3).map((t) => ({ text: t, isCorrect: false })),
    ].sort(() => rng() - 0.5);

    return {
      mode: 'multiple_choice',
      item,
      promptTitle: item.term,
      promptSub: [item.ipa, item.pos].filter(Boolean).join(' · '),
      options,
    };
  },

  /** VI → EN 4-option choice (reverse recall without typing) */
  makeReverseChoice(
    item: VocabularyItem,
    allItems: VocabularyItem[],
    rng: () => number = Math.random
  ): PracticeQuestion {
    return {
      mode: 'active_recall',
      item,
      variantLabel: 'Việt → Anh',
      promptTitle: item.meanings_vi.join(' / '),
      promptSub: [item.pos, item.sense_label].filter(Boolean).join(' · '),
      options: buildTermOptions(item.term, item, allItems, rng),
    };
  },

  /** Audio → EN 4-option choice (listening recognition without typing) */
  makeListeningChoice(
    item: VocabularyItem,
    allItems: VocabularyItem[],
    rng: () => number = Math.random
  ): PracticeQuestion {
    return {
      mode: 'listening',
      item,
      variantLabel: 'Nghe → Chọn từ',
      promptTitle: 'Nghe phát âm & chọn từ đúng',
      promptSub: item.pos
        ? `Loại từ: ${item.pos} · Nhấn Space để nghe lại`
        : 'Nhấn Space để nghe lại · Shift + Space để nghe chậm',
      options: buildTermOptions(item.term, item, allItems, rng),
    };
  },

  /** EN → EN Definition (or Synonym / Masked fallback) 4-option choice */
  makeDefinitionChoice(
    item: VocabularyItem,
    allItems: VocabularyItem[],
    rng: () => number = Math.random
  ): PracticeQuestion {
    const def = (item.definition_en || '').trim();
    const hasDef = def.length >= 12 && !def.toLowerCase().includes(item.term.toLowerCase());
    if (hasDef) {
      return {
        mode: 'missing_letters',
        item,
        variantLabel: 'Định nghĩa EN → EN',
        promptTitle: def,
        promptSub: item.pos ? `Chọn từ khớp định nghĩa (${item.pos})` : 'Chọn từ khớp định nghĩa tiếng Anh',
        options: buildTermOptions(item.term, item, allItems, rng),
      };
    }

    if (item.synonyms && item.synonyms.length > 0) {
      return {
        mode: 'missing_letters',
        item,
        variantLabel: 'Đồng nghĩa',
        promptTitle: item.synonyms.slice(0, 3).join(', '),
        promptSub: `Chọn từ đồng nghĩa${item.pos ? ` (${item.pos})` : ''}`,
        options: buildTermOptions(item.term, item, allItems, rng),
      };
    }

    return this.makeReverseChoice(item, allItems, rng);
  },

  /** Context sentence cloze with 4 term choices (IELTS Reading style, no typing) */
  makeContextChoice(
    item: VocabularyItem,
    allItems: VocabularyItem[],
    rng: () => number = Math.random
  ): PracticeQuestion {
    const base = this.makeContext(item);
    if (base.mode !== 'context') {
      return this.makeReverseChoice(item, allItems, rng);
    }
    const targetSurface = base.accepted?.[0] || item.term;
    return {
      mode: 'context',
      item,
      variantLabel: 'Điền ngữ cảnh',
      promptTitle: base.promptTitle,
      promptSub: base.promptSub,
      options: buildTermOptions(targetSurface, item, allItems, rng),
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
