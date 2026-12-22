import { z } from 'zod';
import { inferExpressionType, type ExpressionType } from '@/core/domain/vocabulary';
import { inspectVocabularyQuality } from '@/core/services/VocabQualityService';
import { normalizeAnswer } from '@/core/utils/normalize';

export const AI_SCHEMA_VERSION = '2.2';

const cleanStr = (maxLen: number) =>
  z.preprocess(
    (v) => (v === null || v === undefined ? '' : String(v).trim().slice(0, maxLen)),
    z.string()
  );

const cleanOptionalStr = (maxLen: number) =>
  z.preprocess((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim().slice(0, maxLen);
    return s.length > 0 ? s : undefined;
  }, z.string().optional());

const cleanStrList = (itemMaxLen: number) =>
  z.preprocess((v) => {
    if (Array.isArray(v)) {
      return v
        .map((x) => (x === null || x === undefined ? '' : String(x).trim().slice(0, itemMaxLen)))
        .filter(Boolean);
    }
    if (typeof v === 'string' && v.trim()) {
      return v
        .split(/[,;\n]+/)
        .map((x) => x.trim().slice(0, itemMaxLen))
        .filter(Boolean);
    }
    return [];
  }, z.array(z.string()));

const cleanItemType = z.preprocess((v) => {
  if (typeof v !== 'string') return undefined;
  const norm = v.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (norm === 'word' || norm === 'single_word') return 'word';
  if (
    norm === 'phrase' ||
    norm === 'collocation' ||
    norm === 'idiom' ||
    norm === 'phrasal_verb' ||
    norm === 'expression' ||
    norm === 'compound'
  ) {
    return 'phrase';
  }
  if (norm === 'structure' || norm === 'clause' || norm === 'pattern' || norm === 'grammar') {
    return 'structure';
  }
  return undefined;
}, z.enum(['word', 'phrase', 'structure']).optional());

const cleanDifficulty = z.preprocess((v) => {
  const num = Number(v);
  if (!Number.isFinite(num) || num <= 0) return 3;
  return Math.min(5, Math.max(1, Math.round(num)));
}, z.number().int().min(1).max(5));

const cleanExamples = z.preprocess((v) => {
  if (!Array.isArray(v)) {
    if (typeof v === 'string' && v.trim()) {
      return [{ en: v.trim().slice(0, 600), vi: '' }];
    }
    return [];
  }
  const out: { en: string; vi: string; blank?: string }[] = [];
  for (const raw of v) {
    if (typeof raw === 'string' && raw.trim()) {
      out.push({ en: raw.trim().slice(0, 600), vi: '' });
    } else if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      const en = obj.en == null ? '' : String(obj.en).trim().slice(0, 600);
      if (!en) continue;
      const vi = obj.vi == null ? '' : String(obj.vi).trim().slice(0, 600);
      const blank = obj.blank == null ? undefined : String(obj.blank).trim().slice(0, 120) || undefined;
      out.push(blank ? { en, vi, blank } : { en, vi });
    }
  }
  return out;
}, z.array(z.object({ en: z.string(), vi: z.string(), blank: z.string().optional() })));

const cleanExpressionType = z.preprocess((v) => {
  if (typeof v !== 'string') return undefined;
  const norm = v.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (norm === 'single_word' || norm === 'word') return 'single_word';
  if (norm === 'phrasal_verb') return 'phrasal_verb';
  if (norm === 'idiom' || norm === 'proverb') return 'idiom';
  if (norm === 'collocation') return 'collocation';
  if (
    norm === 'fixed_expression' ||
    norm === 'fixed_phrase' ||
    norm === 'adjective_phrase' ||
    norm === 'prepositional_phrase'
  ) {
    return 'fixed_expression';
  }
  if (
    norm === 'structure' ||
    norm === 'pattern' ||
    norm === 'sentence_structure' ||
    norm === 'clause' ||
    norm === 'grammar' ||
    norm === 'construction'
  ) {
    return 'structure';
  }
  if (norm === 'academic_phrase') return 'academic_phrase';
  return undefined;
}, z.enum(['single_word', 'phrasal_verb', 'idiom', 'collocation', 'fixed_expression', 'academic_phrase', 'structure']).optional());

export const AIVocabularyItemSchema = z.object({
  id: z.preprocess((v) => (v == null ? undefined : String(v)), z.string().optional()),
  term: z.preprocess(
    (v) => (v == null ? '' : String(v).trim().slice(0, 160)),
    z.string().min(1)
  ),
  item_type: cleanItemType,
  type: cleanItemType,
  expression_type: cleanExpressionType,
  pos: cleanStr(60),
  ipa: cleanStr(120),
  meanings_vi: cleanStrList(200),
  definition_en: cleanStr(800),
  sense_label: cleanOptionalStr(160),
  usage_note: cleanOptionalStr(600),
  accepted_answers: cleanStrList(160),
  synonyms: cleanStrList(100),
  antonyms: cleanStrList(100),
  collocations: cleanStrList(160),
  examples: cleanExamples,
  tags: cleanStrList(60),
  difficulty: cleanDifficulty,
  original_sentence: cleanStr(800),
  reasons: cleanStrList(240).optional(),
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
  const isSingleWord = !item.term.trim().includes(' ');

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
    if (
      !((trimmed.startsWith('/') && trimmed.endsWith('/')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']')))
    ) {
      warnings.push('IPA chưa nằm trong dấu /.../ — vui lòng kiểm tra lại.');
    }
  } else if (isSingleWord) {
    warnings.push('Thiếu IPA (chưa được xác minh).');
  }

  if (item.examples.length > 0) {
    const ex = item.examples[0]!;
    const target = (ex.blank || item.term).trim().toLowerCase();
    if (target && !ex.en.toLowerCase().includes(target)) {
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

  const qualityIssues = inspectVocabularyQuality({
    term: item.term,
    pos: item.pos,
    ipa: item.ipa,
    expression_type: item.expression_type,
    meanings_vi: item.meanings_vi,
    collocations: item.collocations,
    antonyms: item.antonyms,
  });
  for (const issue of qualityIssues) {
    if (issue.code === 'missing_ipa' || issue.code === 'missing_meaning') continue;
    warnings.push(issue.messageVi);
  }

  return warnings;
}

function stripTrailingCommas(jsonLike: string): string {
  return jsonLike.replace(/,\s*([}\]])/g, '$1');
}

/**
 * Extracts complete balanced `{...}` item objects from a truncated JSON stream
 * (e.g. when maxOutputTokens cuts off mid-array after 20 valid items).
 */
export function salvagePartialJsonObjects(text: string): unknown[] {
  const salvaged: unknown[] = [];
  const arrayKeyMatch = /"(?:items|words|vocabulary|entries|data|results)"\s*:\s*\[/i.exec(text);
  const startIdx = arrayKeyMatch
    ? arrayKeyMatch.index + arrayKeyMatch[0].length
    : text.indexOf('[') !== -1
      ? text.indexOf('[') + 1
      : 0;

  let depth = 0;
  let objStart = -1;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && objStart !== -1) {
          const candidate = stripTrailingCommas(text.slice(objStart, i + 1));
          try {
            const parsed = JSON.parse(candidate) as Record<string, unknown>;
            if (parsed && typeof parsed === 'object' && ('term' in parsed || 'word' in parsed)) {
              salvaged.push(parsed);
            }
          } catch {
            // Skip malformed object fragment
          }
          objStart = -1;
        }
      }
    }
  }

  return salvaged;
}

function extractRawList(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    for (const key of ['items', 'words', 'vocabulary', 'entries', 'data', 'results']) {
      if (Array.isArray(obj[key])) return obj[key] as unknown[];
    }
    if (typeof obj.term === 'string' || typeof obj.word === 'string') {
      return [obj];
    }
  }
  return null;
}

/**
 * Safely parses JSON from AI output text (including truncated responses) and validates with Zod.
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
      try {
        return JSON.parse(stripTrailingCommas(str));
      } catch {
        return null;
      }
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

  let rawList = extractRawList(parsed);
  if (!rawList) {
    const salvaged = salvagePartialJsonObjects(cleaned);
    if (salvaged.length > 0) {
      rawList = salvaged;
    }
  }

  if (!rawList) {
    throw new Error('Phản hồi từ AI không đúng định dạng JSON hợp lệ.');
  }

  const items: AIVocabularyItemOutput[] = [];
  let droppedCount = 0;

  for (const rawEntry of rawList) {
    const normalizedEntry =
      rawEntry &&
      typeof rawEntry === 'object' &&
      !('term' in rawEntry) &&
      'word' in (rawEntry as Record<string, unknown>)
        ? { ...(rawEntry as Record<string, unknown>), term: (rawEntry as Record<string, unknown>).word }
        : rawEntry;

    const res = AIVocabularyItemSchema.safeParse(normalizedEntry);
    if (res.success) {
      const val = res.data;
      const rawObj =
        rawEntry && typeof rawEntry === 'object' ? (rawEntry as Record<string, unknown>) : {};
      const resolvedItemType =
        val.item_type ?? val.type ?? (val.term.includes(' ') ? 'phrase' : 'word');
      const resolvedExprType: ExpressionType = inferExpressionType({
        term: val.term,
        pos: val.pos,
        item_type: resolvedItemType,
        explicit: val.expression_type ?? rawObj.expression_type ?? rawObj.item_type ?? rawObj.type,
      });
      const finalItemType = resolvedExprType === 'structure' ? 'structure' : resolvedItemType;
      const uniqueMeanings = Array.from(
        new Set(val.meanings_vi.map((m) => m.trim()).filter(Boolean))
      );
      items.push({
        ...val,
        item_type: finalItemType,
        expression_type: resolvedExprType,
        meanings_vi: uniqueMeanings,
        accepted_answers: val.accepted_answers.length ? val.accepted_answers : [val.term],
      });
    } else {
      droppedCount += 1;
    }
  }

  return { items, droppedCount };
}
