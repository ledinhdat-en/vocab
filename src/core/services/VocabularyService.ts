import {
  inferExpressionType,
  type DuplicateMatch,
  type ExpressionType,
  type VerifiableField,
  type VerificationStatus,
  type VocabularyItem,
} from '@/core/domain/vocabulary';
import type { VocabularySet, VocabularySetItem } from '@/core/domain/collection';
import { canonicalSpellingKey, normalizeAnswer, normalizeVietnamese, slugify } from '@/core/utils/normalize';
import { uid } from '@/core/utils/id';

export function detectDuplicates(
  candidateTerm: string,
  candidatePos: string | undefined,
  existingItems: VocabularyItem[],
  excludeId?: string
): DuplicateMatch[] {
  const normCandidate = normalizeAnswer(candidateTerm);
  if (!normCandidate) return [];
  const canonCandidate = canonicalSpellingKey(candidateTerm);
  const normPos = String(candidatePos || '').trim().toLowerCase();

  const matches: DuplicateMatch[] = [];

  for (const item of existingItems) {
    if (item.deleted_at || (excludeId && item.id === excludeId)) continue;
    const itemNorm = item.normalized_term || normalizeAnswer(item.term);
    const samePos = !normPos || !item.pos || item.pos.trim().toLowerCase() === normPos;

    if (item.term.trim() === candidateTerm.trim()) {
      matches.push({
        item,
        matchType: 'exact',
        samePos,
        reason: `Trùng chính xác với "${item.term}"${item.pos ? ` (${item.pos})` : ''}.`,
      });
      continue;
    }

    if (itemNorm === normCandidate) {
      matches.push({
        item,
        matchType: 'normalized',
        samePos,
        reason: `Trùng dạng chuẩn hóa với "${item.term}".`,
      });
      continue;
    }

    if (canonicalSpellingKey(item.term) === canonCandidate) {
      matches.push({
        item,
        matchType: 'spelling_variant',
        samePos,
        reason: `Biến thể chính tả (Anh–Anh / Anh–Mỹ) của "${item.term}".`,
      });
    }
  }

  return matches;
}

export interface SearchGroupResults {
  items: VocabularyItem[];
  collocations: { item: VocabularyItem; phrase: string }[];
  collections: VocabularySet[];
}

/**
 * Instant local search across English term, Vietnamese meaning (with & without diacritics),
 * English definition, collocations, synonyms, tags, and collections (PRD §15).
 */
export function searchEverywhere(
  rawQuery: string,
  items: VocabularyItem[],
  sets: VocabularySet[]
): SearchGroupResults {
  const q = rawQuery.trim().toLowerCase();
  const qVi = normalizeVietnamese(rawQuery);
  if (!q) {
    return { items: [], collocations: [], collections: [] };
  }

  const matchedItems: VocabularyItem[] = [];
  const matchedCollocations: { item: VocabularyItem; phrase: string }[] = [];

  for (const item of items) {
    if (item.deleted_at) continue;
    const termMatch = item.term.toLowerCase().includes(q) || item.normalized_term.includes(q);
    const viMatch = item.meanings_vi.some(
      (m) => m.toLowerCase().includes(q) || (qVi.length > 0 && normalizeVietnamese(m).includes(qVi))
    );
    const defMatch = item.definition_en.toLowerCase().includes(q);
    const synMatch = item.synonyms.some((s) => s.toLowerCase().includes(q));
    const tagMatch = item.tags.some((t) => t.toLowerCase().includes(q));

    if (termMatch || viMatch || defMatch || synMatch || tagMatch) {
      matchedItems.push(item);
    }

    for (const c of item.collocations) {
      if (c.toLowerCase().includes(q)) {
        matchedCollocations.push({ item, phrase: c });
      }
    }
  }

  const matchedCollections = sets.filter(
    (s) =>
      !s.deleted_at &&
      (s.title.toLowerCase().includes(q) ||
        normalizeVietnamese(s.title).includes(qVi) ||
        s.description.toLowerCase().includes(q))
  );

  return {
    items: matchedItems,
    collocations: matchedCollocations.slice(0, 30),
    collections: matchedCollections,
  };
}

export function createManualVocabularyItem(params: {
  term: string;
  meaningsVi?: string[];
  pos?: string;
  expressionType?: ExpressionType;
  ipa?: string;
  definitionEn?: string;
  senseLabel?: string;
  usageNote?: string;
  acceptedAnswers?: string[];
  collocations?: string[];
  synonyms?: string[];
  antonyms?: string[];
  examples?: { en: string; vi: string; blank?: string }[];
  tags?: string[];
  difficulty?: number;
  sourceTitle?: string;
  sourceUrl?: string;
  originalSentence?: string;
  paragraphContext?: string;
  sourceType?: VocabularyItem['source_type'];
  aiGenerated?: boolean;
  aiMeta?: VocabularyItem['ai_meta'];
  verificationStatus?: VerificationStatus;
  verifiedFields?: VerifiableField[];
  forceNewId?: boolean;
}): VocabularyItem {
  const now = new Date().toISOString();
  const term = params.term.trim();
  const baseSlug = slugify(term);
  const id = params.forceNewId ? `${baseSlug}_${uid('sense').slice(-6)}` : `${baseSlug}_${Math.random().toString(36).slice(2, 6)}`;
  const meanings = (params.meaningsVi || []).map((m) => m.trim()).filter(Boolean);
  const pos = (params.pos || '').trim();
  const rawItemType: VocabularyItem['item_type'] = term.includes(' ') ? 'phrase' : 'word';
  const expression_type = inferExpressionType({
    term,
    pos,
    item_type: rawItemType,
    explicit: params.expressionType,
  });
  const item_type: VocabularyItem['item_type'] =
    expression_type === 'structure' ? 'structure' : rawItemType;
  const ai_generated = Boolean(params.aiGenerated);
  const verification_status: VerificationStatus =
    params.verificationStatus ?? (ai_generated ? 'unverified' : 'human_verified');
  const verified_fields: VerifiableField[] =
    params.verifiedFields ?? (ai_generated ? [] : ['pos', 'meanings_vi']);
  const accepted = Array.from(
    new Set([term, ...(params.acceptedAnswers || []).map((a) => a.trim()).filter(Boolean)])
  );

  return {
    id,
    term,
    normalized_term: normalizeAnswer(term),
    item_type,
    expression_type,
    pos,
    ipa: (params.ipa || '').trim(),
    meanings_vi: meanings.length ? meanings : ['(chưa bổ sung nghĩa)'],
    definition_en: (params.definitionEn || '').trim(),
    sense_label: params.senseLabel?.trim() || null,
    usage_note: params.usageNote?.trim() || null,
    accepted_answers: accepted,
    synonyms: (params.synonyms || []).map((s) => s.trim()).filter(Boolean),
    antonyms: (params.antonyms || []).map((s) => s.trim()).filter(Boolean),
    collocations: (params.collocations || []).map((s) => s.trim()).filter(Boolean),
    examples: params.examples || [],
    tags: (params.tags || []).map((s) => s.trim()).filter(Boolean),
    difficulty: Math.min(5, Math.max(1, Math.round(params.difficulty || 3))),
    original_sentence: params.originalSentence?.trim() || null,
    paragraph_context: params.paragraphContext?.trim() || null,
    source_title: params.sourceTitle?.trim() || null,
    source_url: params.sourceUrl?.trim() || null,
    source_type: params.sourceType || 'manual',
    ai_generated,
    ai_meta: params.aiMeta
      ? {
          ...params.aiMeta,
          verification_status,
          verified_fields,
          confidence: null,
        }
      : {
          generated_by: ai_generated ? 'ai' : 'manual',
          review_status: ai_generated ? 'unreviewed' : 'verified',
          verification_status,
          verified_fields,
          confidence: null,
        },
    verification_status,
    verified_fields,
    confidence: null,
    revision: 1,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
}

export function createCollection(title: string, description = '', source = 'Personal'): VocabularySet {
  const now = new Date().toISOString();
  return {
    id: uid('set'),
    title: title.trim() || 'New Collection',
    description: description.trim(),
    source: source.trim() || 'Personal',
    visibility: 'private',
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
}

export function getSetIdsForItem(itemId: string, links: VocabularySetItem[]): string[] {
  return links.filter((l) => l.item_id === itemId).map((l) => l.set_id);
}

export function getItemIdsForSet(setId: string, links: VocabularySetItem[]): Set<string> {
  return new Set(links.filter((l) => l.set_id === setId).map((l) => l.item_id));
}
