export type VocabularyItemType = 'word' | 'phrase' | 'structure';

export type ReviewStatus = 'unreviewed' | 'reviewed' | 'edited' | 'verified';

export type SourceType = 'passage' | 'video' | 'book' | 'article' | 'transcript' | 'manual' | 'community' | 'starter';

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
}

export interface VocabularyItem {
  id: string;
  owner_id?: string | null;
  term: string;
  normalized_term: string;
  item_type: VocabularyItemType;
  pos: string;
  ipa: string;
  meanings_vi: string[];
  definition_en: string;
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
