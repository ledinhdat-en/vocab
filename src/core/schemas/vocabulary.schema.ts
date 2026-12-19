import { z } from 'zod';
import type { VocabularyItem } from '@/core/domain/vocabulary';
import { normalizeAnswer, slugify } from '@/core/utils/normalize';

export const VocabularyExampleSchema = z.object({
  en: z.string().min(1).max(600),
  vi: z.string().max(600).default(''),
  blank: z.string().max(120).optional(),
  source: z.string().max(120).optional(),
});

export const VocabularyItemSchema = z.object({
  id: z.string().min(1).max(120),
  term: z.string().min(1).max(160),
  normalized_term: z.string().min(1).max(160),
  item_type: z.enum(['word', 'phrase', 'structure']).default('word'),
  pos: z.string().max(60).default(''),
  ipa: z.string().max(120).default(''),
  meanings_vi: z.array(z.string().min(1).max(200)).min(1),
  definition_en: z.string().max(800).default(''),
  accepted_answers: z.array(z.string().min(1).max(160)).default([]),
  synonyms: z.array(z.string().min(1).max(100)).default([]),
  antonyms: z.array(z.string().min(1).max(100)).default([]),
  collocations: z.array(z.string().min(1).max(160)).default([]),
  examples: z.array(VocabularyExampleSchema).default([]),
  tags: z.array(z.string().min(1).max(60)).default([]),
  difficulty: z.number().int().min(1).max(5).default(3),
  source_id: z.string().nullable().optional(),
  original_sentence: z.string().max(1000).nullable().optional(),
  paragraph_context: z.string().max(3000).nullable().optional(),
  source_title: z.string().max(200).nullable().optional(),
  source_url: z.string().max(2048).nullable().optional(),
  source_type: z
    .enum(['passage', 'video', 'book', 'article', 'transcript', 'manual', 'community', 'starter'])
    .optional(),
  ai_generated: z.boolean().default(false),
  ai_explanation: z.string().max(6000).nullable().optional(),
  revision: z.number().int().min(1).default(1),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable().optional(),
});

export function normalizeRawVocabularyItem(
  raw: Record<string, unknown>,
  defaults?: {
    source_type?: VocabularyItem['source_type'];
    ai_generated?: boolean;
    preserveId?: boolean;
  }
): VocabularyItem | null {
  const term = String(raw.term ?? raw.word ?? '').trim();
  if (!term) return null;

  const meaningsRaw = raw.meanings_vi;
  const meanings_vi = Array.isArray(meaningsRaw)
    ? meaningsRaw.map((s) => String(s ?? '').trim()).filter(Boolean)
    : typeof meaningsRaw === 'string' && meaningsRaw.trim()
      ? meaningsRaw.split(/[,;]/).map((s) => s.trim()).filter(Boolean)
      : [];

  const collocRaw = raw.collocations;
  const collocations = Array.isArray(collocRaw)
    ? collocRaw.map((s) => String(s ?? '').trim()).filter(Boolean)
    : typeof collocRaw === 'string' && collocRaw.trim()
      ? collocRaw.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

  const examplesRaw = raw.examples;
  const examples = Array.isArray(examplesRaw)
    ? examplesRaw
        .map((ex) => {
          if (typeof ex === 'string' && ex.trim()) {
            return { en: ex.trim(), vi: '', blank: term };
          }
          if (ex && typeof ex === 'object' && 'en' in ex && String((ex as { en?: unknown }).en ?? '').trim()) {
            const o = ex as { en: unknown; vi?: unknown; blank?: unknown; source?: unknown };
            return {
              en: String(o.en).trim(),
              vi: String(o.vi ?? '').trim(),
              blank: String(o.blank ?? term).trim(),
              ...(o.source ? { source: String(o.source).trim() } : {}),
            };
          }
          return null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : [];

  const acceptedRaw = raw.accepted_answers;
  const accepted_answers =
    Array.isArray(acceptedRaw) && acceptedRaw.length
      ? acceptedRaw.map((s) => String(s ?? '').trim()).filter(Boolean)
      : [term];

  const toStringList = (val: unknown): string[] =>
    Array.isArray(val) ? val.map((s) => String(s ?? '').trim()).filter(Boolean) : [];

  const itemTypeRaw = raw.item_type ?? raw.type;
  const item_type: VocabularyItem['item_type'] =
    itemTypeRaw === 'word' || itemTypeRaw === 'phrase' || itemTypeRaw === 'structure'
      ? itemTypeRaw
      : term.includes(' ')
        ? 'phrase'
        : 'word';

  const now = new Date().toISOString();
  const idStr =
    defaults?.preserveId && typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim()
      : slugify(typeof raw.id === 'string' && raw.id.trim() ? raw.id : term);

  return {
    id: idStr,
    owner_id: typeof raw.owner_id === 'string' ? raw.owner_id : null,
    term,
    normalized_term: normalizeAnswer(term),
    item_type,
    pos: String(raw.pos ?? '').trim(),
    ipa: String(raw.ipa ?? '').trim(),
    meanings_vi: meanings_vi.length ? meanings_vi : ['(chưa có nghĩa)'],
    definition_en: String(raw.definition_en ?? '').trim(),
    accepted_answers,
    synonyms: toStringList(raw.synonyms),
    antonyms: toStringList(raw.antonyms),
    collocations,
    examples,
    tags: toStringList(raw.tags),
    difficulty: Math.min(5, Math.max(1, Math.round(Number(raw.difficulty) || 3))),
    source_id: typeof raw.source_id === 'string' ? raw.source_id : null,
    original_sentence: typeof raw.original_sentence === 'string' ? raw.original_sentence : null,
    paragraph_context: typeof raw.paragraph_context === 'string' ? raw.paragraph_context : null,
    source_title: typeof raw.source_title === 'string' ? raw.source_title : null,
    source_url: typeof raw.source_url === 'string' ? raw.source_url : null,
    source_type: defaults?.source_type ?? (raw.source_type as VocabularyItem['source_type']) ?? 'manual',
    ai_generated: defaults?.ai_generated ?? Boolean(raw.ai_generated),
    ai_explanation: typeof raw.ai_explanation === 'string' ? raw.ai_explanation : null,
    revision: Math.max(1, Number(raw.revision) || 1),
    created_at: typeof raw.created_at === 'string' && raw.created_at ? raw.created_at : now,
    updated_at: typeof raw.updated_at === 'string' && raw.updated_at ? raw.updated_at : now,
    deleted_at: typeof raw.deleted_at === 'string' ? raw.deleted_at : null,
  };
}
