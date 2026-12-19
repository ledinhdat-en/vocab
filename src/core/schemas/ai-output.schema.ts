import { z } from 'zod';
import { normalizeAnswer } from '@/core/utils/normalize';

export const AI_SCHEMA_VERSION = '2.0';

export const AIVocabularyItemSchema = z.object({
  id: z.string().optional(),
  term: z.string().trim().min(1).max(160),
  item_type: z.enum(['word', 'phrase', 'structure']).optional(),
  type: z.enum(['word', 'phrase', 'structure']).optional(),
  pos: z.string().trim().max(60).optional().default(''),
  ipa: z.string().trim().max(120).optional().default(''),
  meanings_vi: z.array(z.string().trim().min(1).max(200)).default([]),
  definition_en: z.string().trim().max(800).optional().default(''),
  accepted_answers: z.array(z.string().trim().min(1).max(160)).default([]),
  synonyms: z.array(z.string().trim().min(1).max(100)).default([]),
  antonyms: z.array(z.string().trim().min(1).max(100)).default([]),
  collocations: z.array(z.string().trim().min(1).max(160)).default([]),
  examples: z
    .array(
      z.object({
        en: z.string().trim().min(1).max(600),
        vi: z.string().trim().max(600).optional().default(''),
        blank: z.string().trim().max(120).optional(),
      })
    )
    .default([]),
  tags: z.array(z.string().trim().min(1).max(60)).default([]),
  difficulty: z.number().int().min(1).max(5).optional().default(3),
  original_sentence: z.string().trim().max(800).optional(),
});

export const AIBatchResponseSchema = z.object({
  items: z.array(AIVocabularyItemSchema),
});

export type AIVocabularyItemOutput = z.infer<typeof AIVocabularyItemSchema>;

/**
 * Semantic validation beyond JSON schema (PRD §33).
 * Returns human-readable warnings so users can inspect/fix before saving.
 */
export function runSemanticValidation(item: AIVocabularyItemOutput): string[] {
  const warnings: string[] = [];
  const normTerm = normalizeAnswer(item.term);

  if (!item.meanings_vi.length) {
    warnings.push('Thiếu nghĩa tiếng Việt.');
  } else {
    const seen = new Set<string>();
    for (const m of item.meanings_vi) {
      const key = m.trim().toLowerCase();
      if (seen.has(key)) {
        warnings.push(`Nghĩa bị lặp: "${m}".`);
        break;
      }
      seen.add(key);
    }
  }

  if (item.ipa) {
    const trimmed = item.ipa.trim();
    if (!((trimmed.startsWith('/') && trimmed.endsWith('/')) || (trimmed.startsWith('[') && trimmed.endsWith(']')))) {
      warnings.push('IPA chưa nằm trong dấu /.../ — vui lòng kiểm tra lại.');
    }
  } else {
    warnings.push('Thiếu IPA (chưa được xác minh).');
  }

  if (item.examples.length > 0) {
    const ex = item.examples[0]!;
    const target = (ex.blank || item.term).trim().toLowerCase();
    if (!ex.en.toLowerCase().includes(target)) {
      warnings.push('Câu ví dụ chưa chứa chính xác từ cần điền (blank).');
    }
  } else {
    warnings.push('Chưa có câu ví dụ ngữ cảnh.');
  }

  if (item.accepted_answers.length > 0) {
    const tooShort = item.accepted_answers.find((a) => {
      const n = normalizeAnswer(a);
      return n.length > 0 && n.length < 2 && normTerm.length > 2;
    });
    if (tooShort) {
      warnings.push(`accepted_answers chứa giá trị quá ngắn ("${tooShort}").`);
    }
  }

  return warnings;
}

/**
 * Safely parses JSON from AI output text and validates with Zod.
 */
export function parseAndValidateAIJson(rawText: string): {
  items: AIVocabularyItemOutput[];
  droppedCount: number;
} {
  const cleaned = String(rawText || '')
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .trim();

  const tryParse = (str: string): unknown => {
    try {
      return JSON.parse(str);
    } catch {
      return null;
    }
  };

  let parsed = tryParse(cleaned);
  if (!parsed) {
    const objStart = cleaned.indexOf('{');
    const objEnd = cleaned.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      parsed = tryParse(cleaned.slice(objStart, objEnd + 1));
    }
  }
  if (!parsed) {
    const arrStart = cleaned.indexOf('[');
    const arrEnd = cleaned.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart) {
      parsed = tryParse(cleaned.slice(arrStart, arrEnd + 1));
    }
  }
  if (!parsed) {
    throw new Error('Phản hồi từ AI không đúng định dạng JSON hợp lệ.');
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { items?: unknown }).items)
      ? (parsed as { items: unknown[] }).items
      : null;

  if (!rawList) {
    throw new Error('Cấu trúc JSON từ AI thiếu mảng "items".');
  }

  const items: AIVocabularyItemOutput[] = [];
  let droppedCount = 0;

  for (const entry of rawList) {
    const res = AIVocabularyItemSchema.safeParse(entry);
    if (res.success) {
      const val = res.data;
      // Deduplicate meanings cleanly
      const uniqueMeanings = Array.from(new Set(val.meanings_vi.map((m) => m.trim()).filter(Boolean)));
      items.push({
        ...val,
        item_type: val.item_type ?? val.type ?? (val.term.includes(' ') ? 'phrase' : 'word'),
        meanings_vi: uniqueMeanings,
        accepted_answers: val.accepted_answers.length ? val.accepted_answers : [val.term],
      });
    } else {
      droppedCount += 1;
    }
  }

  return { items, droppedCount };
}
