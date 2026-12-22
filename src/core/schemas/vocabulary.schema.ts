import { z } from 'zod';
import {
  deriveVerificationStatus,
  inferExpressionType,
  type VerifiableField,
  type VocabularyAIMetadata,
  type VocabularyItem,
} from '@/core/domain/vocabulary';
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
  expression_type: z
    .enum([
      'single_word',
      'phrasal_verb',
      'idiom',
      'collocation',
      'fixed_expression',
      'academic_phrase',
      'structure',
    ])
    .optional(),
  pos: z.string().max(60).default(''),
  ipa: z.string().max(120).default(''),
  meanings_vi: z.array(z.string().min(1).max(200)).min(1),
  definition_en: z.string().max(800).default(''),
  sense_label: z.string().max(160).nullable().optional(),
  usage_note: z.string().max(600).nullable().optional(),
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
  verification_status: z.enum(['unverified', 'ai_audited', 'human_verified']).optional(),
  verified_fields: z
    .array(
      z.enum([
        'pos',
        'ipa',
        'meanings_vi',
        'definition_en',
        'collocations',
        'synonyms',
        'antonyms',
        'examples',
      ])
    )
    .optional(),
  confidence: z.number().nullable().optional(),
  ai_explanation: z.string().max(6000).nullable().optional(),
  revision: z.number().int().min(1).default(1),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable().optional(),
});

const VALID_VERIFIABLE_FIELDS = new Set<VerifiableField>([
  'pos',
  'ipa',
  'meanings_vi',
  'definition_en',
  'collocations',
  'synonyms',
  'antonyms',
  'examples',
]);

export function normalizeRawVocabularyItem(
  raw: Record<string, unknown>,
  defaults?: {
    source_type?: VocabularyItem['source_type'];
    ai_generated?: boolean;
    preserveId?: boolean;
    isRemoteRowWithoutSourceCols?: boolean;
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
          if (
            ex &&
            typeof ex === 'object' &&
            'en' in ex &&
            String((ex as { en?: unknown }).en ?? '').trim()
          ) {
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

  const pos = String(raw.pos ?? '').trim();
  const itemTypeRaw = raw.item_type ?? raw.type;
  const item_type: VocabularyItem['item_type'] =
    itemTypeRaw === 'word' || itemTypeRaw === 'phrase' || itemTypeRaw === 'structure'
      ? itemTypeRaw
      : term.includes(' ')
        ? 'phrase'
        : 'word';

  const expression_type = inferExpressionType({
    term,
    pos,
    item_type,
    explicit: raw.expression_type,
  });
  const normalizedItemType: VocabularyItem['item_type'] =
    expression_type === 'structure' ? 'structure' : item_type;

  const ai_generated = defaults?.ai_generated ?? Boolean(raw.ai_generated);
  const rawMeta =
    raw.ai_meta && typeof raw.ai_meta === 'object'
      ? (raw.ai_meta as Partial<VocabularyAIMetadata>)
      : undefined;

  const verified_fields = Array.isArray(raw.verified_fields)
    ? (raw.verified_fields.filter(
        (f): f is VerifiableField =>
          typeof f === 'string' && VALID_VERIFIABLE_FIELDS.has(f as VerifiableField)
      ))
    : Array.isArray(rawMeta?.verified_fields)
      ? rawMeta!.verified_fields.filter((f) => VALID_VERIFIABLE_FIELDS.has(f))
      : [];

  const ai_meta: VocabularyAIMetadata | undefined = rawMeta
    ? {
        generated_by: rawMeta.generated_by || (ai_generated ? 'ai' : 'manual'),
        provider: rawMeta.provider,
        model: rawMeta.model,
        prompt_version: rawMeta.prompt_version,
        generated_at: rawMeta.generated_at,
        review_status: rawMeta.review_status || (ai_generated ? 'unreviewed' : 'verified'),
        verification_status: rawMeta.verification_status,
        verified_fields,
        confidence: null,
        audit_notes: Array.isArray(rawMeta.audit_notes)
          ? rawMeta.audit_notes.map(String)
          : undefined,
      }
    : undefined;

  const verification_status = deriveVerificationStatus({
    ai_generated,
    verification_status: raw.verification_status as VocabularyItem['verification_status'],
    ai_meta,
  });

  const now = new Date().toISOString();
  const idStr =
    defaults?.preserveId && typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim()
      : slugify(typeof raw.id === 'string' && raw.id.trim() ? raw.id : term);

  const explicitSourceType =
    typeof raw.source_type === 'string'
      ? (raw.source_type as VocabularyItem['source_type'])
      : undefined;

  const source_type =
    explicitSourceType ??
    defaults?.source_type ??
    (defaults?.isRemoteRowWithoutSourceCols ? undefined : 'manual');

  return {
    id: idStr,
    owner_id: typeof raw.owner_id === 'string' ? raw.owner_id : null,
    term,
    normalized_term: normalizeAnswer(term),
    item_type: normalizedItemType,
    expression_type,
    pos,
    ipa: String(raw.ipa ?? '').trim(),
    meanings_vi: meanings_vi.length ? meanings_vi : ['(chưa có nghĩa)'],
    definition_en: String(raw.definition_en ?? '').trim(),
    sense_label:
      typeof raw.sense_label === 'string' && raw.sense_label.trim()
        ? raw.sense_label.trim()
        : null,
    usage_note:
      typeof raw.usage_note === 'string' && raw.usage_note.trim()
        ? raw.usage_note.trim()
        : null,
    accepted_answers,
    synonyms: toStringList(raw.synonyms),
    antonyms: toStringList(raw.antonyms),
    collocations,
    examples,
    tags: toStringList(raw.tags),
    difficulty: Math.min(5, Math.max(1, Math.round(Number(raw.difficulty) || 3))),
    source_id: typeof raw.source_id === 'string' ? raw.source_id : null,
    original_sentence:
      typeof raw.original_sentence === 'string' && raw.original_sentence.trim()
        ? raw.original_sentence.trim()
        : null,
    paragraph_context:
      typeof raw.paragraph_context === 'string' && raw.paragraph_context.trim()
        ? raw.paragraph_context.trim()
        : null,
    source_title:
      typeof raw.source_title === 'string' && raw.source_title.trim()
        ? raw.source_title.trim()
        : null,
    source_url:
      typeof raw.source_url === 'string' && raw.source_url.trim()
        ? raw.source_url.trim()
        : null,
    ...(source_type ? { source_type } : {}),
    ai_generated,
    ...(ai_meta ? { ai_meta } : {}),
    verification_status,
    verified_fields,
    confidence: null,
    ai_explanation: typeof raw.ai_explanation === 'string' ? raw.ai_explanation : null,
    revision: Math.max(1, Number(raw.revision) || 1),
    created_at: typeof raw.created_at === 'string' && raw.created_at ? raw.created_at : now,
    updated_at: typeof raw.updated_at === 'string' && raw.updated_at ? raw.updated_at : now,
    deleted_at: typeof raw.deleted_at === 'string' ? raw.deleted_at : null,
  };
}
