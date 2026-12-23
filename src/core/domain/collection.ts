import type { ExpressionType } from './vocabulary';

export type CollectionVisibility = 'private' | 'public' | 'unlisted';

export interface VocabularySet {
  id: string;
  owner_id?: string | null;
  title: string;
  description: string;
  source: string;
  visibility: CollectionVisibility;
  is_public?: boolean; // legacy read compatibility
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface VocabularySetItem {
  set_id: string;
  item_id: string;
  position: number;
  added_at: string;
}

export interface CommunityPackItemSnapshot {
  term: string;
  item_type: 'word' | 'phrase' | 'structure';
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
  examples: { en: string; vi: string; blank?: string }[];
  tags: string[];
  difficulty: number;
}

export interface CommunityPack {
  id: string;
  owner_id?: string | null;
  title: string;
  description: string;
  source: string;
  author_label: string;
  status: 'published' | 'unpublished';
  published_at: string;
  created_at: string;
  updated_at: string;
  items: CommunityPackItemSnapshot[];
  /** Total item count reported by lightweight summary query before items are lazy-loaded. */
  item_count?: number;
  /** False when only pack metadata + count has been fetched and items will be loaded on demand. */
  items_loaded?: boolean;
}
