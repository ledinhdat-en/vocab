export type VocabularyItemType = 'word' | 'phrase' | 'structure';

export type ExpressionType =
  | 'single_word'
  | 'collocation'
  | 'phrasal_verb'
  | 'idiom'
  | 'fixed_expression'
  | 'academic_phrase'
  | 'structure';

export const EXPRESSION_TYPES: readonly ExpressionType[] = [
  'single_word',
  'collocation',
  'phrasal_verb',
  'idiom',
  'fixed_expression',
  'academic_phrase',
  'structure',
];

export type ReviewStatus = 'unreviewed' | 'reviewed' | 'edited' | 'verified';

export type VerificationStatus = 'unverified' | 'ai_audited' | 'human_verified';

export type VerifiableField =
  | 'pos'
  | 'ipa'
  | 'meanings_vi'
  | 'definition_en'
  | 'collocations'
  | 'synonyms'
  | 'antonyms'
  | 'examples';

export type SourceType =
  | 'passage'
  | 'video'
  | 'book'
  | 'article'
  | 'transcript'
  | 'manual'
  | 'community'
  | 'starter';

export interface VocabularyExample {
  en: string;
  vi: string;
  blank?: string;
  source?: string;
}

export interface VocabularySource {
  id: string;
  user_id?: string | null;
  source_type: SourceType;
  title: string;
  source_url?: string | null;
  original_sentence?: string | null;
  paragraph_context?: string | null;
  captured_at: string;
  metadata?: Record<string, unknown>;
}

export interface VocabularyAIMetadata {
  generated_by: 'ai' | 'manual' | 'starter' | 'community';
  provider?: string;
  model?: string;
  prompt_version?: string;
  generated_at?: string;
  review_status: ReviewStatus;
  verification_status?: VerificationStatus;
  verified_fields?: VerifiableField[];
  confidence?: number | null;
  audit_notes?: string[];
}

export interface VocabularyItem {
  id: string;
  owner_id?: string | null;
  term: string;
  normalized_term: string;
  item_type: VocabularyItemType;
  expression_type?: ExpressionType;
  pos: string;
  ipa: string;
  meanings_vi: string[];
  definition_en: string;
  sense_label?: string | null;
  usage_note?: string | null;
  accepted_answers: string[];
  synonyms: string[];
  antonyms: string[];
  collocations: string[];
  examples: VocabularyExample[];
  tags: string[];
  difficulty: number;
  source_id?: string | null;
  original_sentence?: string | null;
  paragraph_context?: string | null;
  source_title?: string | null;
  source_url?: string | null;
  source_type?: SourceType;
  ai_generated: boolean;
  ai_meta?: VocabularyAIMetadata;
  verification_status?: VerificationStatus;
  verified_fields?: VerifiableField[];
  confidence?: number | null;
  ai_explanation?: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface DuplicateMatch {
  item: VocabularyItem;
  matchType: 'exact' | 'normalized' | 'spelling_variant';
  samePos: boolean;
  reason: string;
}

const ADJECTIVE_PREP_HEADS = new Set([
  'struck',
  'based',
  'keen',
  'devoid',
  'fraught',
  'intent',
  'bent',
  'hooked',
  'fed',
  'caught',
  'dressed',
  'known',
  'made',
  'built',
  'born',
  'accustomed',
  'addicted',
  'opposed',
  'committed',
  'dedicated',
  'devoted',
  'exposed',
  'immune',
  'prone',
  'subject',
  'tantamount',
  'akin',
  'privy',
  'void',
  'short',
  'indicative',
  'reminiscent',
  'void',
]);

const FIXED_FRAME_PREFIXES = [
  'at odds',
  'against all odds',
  'in the wake of',
  'on the verge of',
  'by virtue of',
  'with regard to',
  'in light of',
  'in tandem with',
  'at the expense of',
  'for the sake of',
  'in terms of',
  'on behalf of',
  'as a result of',
  'in contrast to',
  'by means of',
  'to the detriment of',
  'in accordance with',
];

const STRUCTURE_SLOT_RE =
  /\b(something|someone|somebody|sth|sb|one's|oneself|v-ing|to-v|that-clause|clause)\b|\.{3}|…/i;

const STRUCTURE_POS_RE = /\b(structure|pattern|construction|grammar|sentence frame|clause)\b/i;

const STRUCTURE_FRAME_RE =
  /\b(far from being|not so much\b.+\bas\b|little did\b|no sooner\b.+\bthan\b|had it not been for|be tantamount to|what strikes .+ about|there is a growing body of|it is imperative that|comes through in|come through in|whether .+ or|the more .+ the more)\b/i;

/**
 * Detects grammatical / rhetorical sentence structures (slot-bearing patterns or clause frames)
 * such as "a fondness for something comes through in something", "not so much A as B", "far from being X".
 */
export function isSentenceStructureTerm(
  term: string,
  pos?: string,
  itemType?: VocabularyItemType
): boolean {
  const cleanTerm = String(term || '').trim();
  const words = cleanTerm.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return false;

  const cleanPos = String(pos || '').trim().toLowerCase();
  if (itemType === 'structure' || STRUCTURE_POS_RE.test(cleanPos)) {
    return true;
  }

  // Keep short 2-3 word phrasal verbs with object placeholder (e.g. "put sb off") as phrasal_verb
  if (words.length <= 3 && cleanPos.includes('phrasal')) {
    return false;
  }

  if (words.length >= 4 && STRUCTURE_SLOT_RE.test(cleanTerm)) {
    return true;
  }

  if (STRUCTURE_FRAME_RE.test(cleanTerm)) {
    return true;
  }

  return false;
}

/**
 * Deterministically classifies any vocabulary entry into 1 of 7 granular lexical types.
 */
export function inferExpressionType(params: {
  term: string;
  pos?: string;
  item_type?: VocabularyItemType;
  explicit?: unknown;
}): ExpressionType {
  const term = String(params.term || '').trim();
  const lowerTerm = term.toLowerCase();
  const words = lowerTerm.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return 'single_word';

  const pos = String(params.pos || '').trim().toLowerCase();
  const firstWord = words[0]!;

  // Slot-bearing sentence patterns & clause frames are ALWAYS 'structure', even if mislabeled 'collocation'
  if (isSentenceStructureTerm(term, pos, params.item_type)) {
    return 'structure';
  }

  if (typeof params.explicit === 'string') {
    const clean = params.explicit.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (
      clean === 'single_word' ||
      clean === 'phrasal_verb' ||
      clean === 'idiom' ||
      clean === 'collocation' ||
      clean === 'fixed_expression' ||
      clean === 'academic_phrase' ||
      clean === 'structure'
    ) {
      if (clean === 'phrasal_verb' && ADJECTIVE_PREP_HEADS.has(firstWord)) {
        return 'fixed_expression';
      }
      return clean;
    }
  }

  if (pos.includes('idiom') || pos.includes('proverb')) return 'idiom';

  if (FIXED_FRAME_PREFIXES.some((prefix) => lowerTerm.startsWith(prefix))) {
    return lowerTerm === 'against all odds' ? 'idiom' : 'fixed_expression';
  }

  if (
    pos.includes('adjective phrase') ||
    pos.includes('adj phrase') ||
    pos.includes('prepositional') ||
    pos.includes('fixed') ||
    ADJECTIVE_PREP_HEADS.has(firstWord)
  ) {
    return 'fixed_expression';
  }

  if (pos.includes('phrasal')) {
    // Past participle + noun like "taken shape" is a collocation/idiom, not a phrasal verb
    if (firstWord === 'taken' || (firstWord === 'take' && words[1] === 'shape')) {
      return 'collocation';
    }
    return 'phrasal_verb';
  }

  if (pos.includes('colloc')) return 'collocation';

  if (pos.includes('academic') || words.length >= 4) {
    return 'academic_phrase';
  }

  return 'collocation';
}

export function deriveVerificationStatus(item: {
  ai_generated?: boolean;
  verification_status?: VerificationStatus;
  ai_meta?: VocabularyAIMetadata;
}): VerificationStatus {
  if (
    item.verification_status === 'human_verified' ||
    item.verification_status === 'ai_audited' ||
    item.verification_status === 'unverified'
  ) {
    return item.verification_status;
  }
  const rev = item.ai_meta?.verification_status;
  if (rev === 'human_verified' || rev === 'ai_audited' || rev === 'unverified') {
    return rev;
  }
  if (item.ai_meta?.review_status === 'verified') return 'human_verified';
  if (item.ai_meta?.review_status === 'reviewed') return 'ai_audited';
  if (!item.ai_generated && item.ai_meta?.generated_by !== 'ai') return 'human_verified';
  return 'unverified';
}
