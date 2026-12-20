import type { AIProviderType } from './settings';
import type { ExpressionType, VocabularyItemType } from './vocabulary';

export type AITaskType =
  | 'quick_enrichment'
  | 'word_list_generation'
  | 'passage_extraction'
  | 'transcript_extraction'
  | 'youtube_transcribe'
  | 'vocab_audit'
  | 'explain_word'
  | 'explain_mistake'
  | 'health_check';

export interface AIRequest {
  taskType: AITaskType;
  systemPrompt: string;
  userPrompt: string;
  promptVersion: string;
  schemaVersion: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  rawText?: boolean;
  jsonMode?: boolean;
  cacheKey?: string | null;
  userScope?: string;
  youtubeUrl?: string;
  signal?: AbortSignal;
}

export interface AIUsageMetrics {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCost?: number;
}

export interface AIResult<T> {
  data: T;
  rawText?: string;
  provider: AIProviderType;
  model: string;
  usage?: AIUsageMetrics;
  usageText: string;
  fromCache: boolean;
}

export interface AIHealthStatus {
  ok: boolean;
  provider: AIProviderType;
  model: string;
  latencyMs: number;
  message: string;
}

export interface AICandidateItem {
  tempId: string;
  term: string;
  item_type: VocabularyItemType;
  expression_type: ExpressionType;
  pos: string;
  ipa: string;
  meanings_vi: string[];
  definition_en: string;
  sense_label?: string;
  usage_note?: string;
  accepted_answers: string[];
  synonyms: string[];
  antonyms: string[];
  collocations: string[];
  examples: { en: string; vi: string; blank?: string }[];
  original_sentence: string;
  tags: string[];
  difficulty: number;
  selected: boolean;
  validationWarnings: string[];
  isDuplicate: boolean;
  duplicateReason?: string;
  duplicateItemId?: string;
}

export interface AIAuditDiffEntry {
  id: string;
  original: {
    term: string;
    pos: string;
    expression_type: ExpressionType;
    ipa: string;
    meanings_vi: string[];
    definition_en: string;
    synonyms: string[];
    antonyms: string[];
    collocations: string[];
    usage_note: string;
  };
  proposed: {
    term: string;
    pos: string;
    expression_type: ExpressionType;
    ipa: string;
    meanings_vi: string[];
    definition_en: string;
    accepted_answers: string[];
    synonyms: string[];
    antonyms: string[];
    collocations: string[];
    usage_note: string;
  };
  changed: boolean;
  issuesFixed: string[];
  selected: boolean;
}

export interface AIGenerationHistoryEntry {
  id: string;
  task_type: AITaskType;
  input_title: string;
  input_hash: string;
  provider: AIProviderType;
  model: string;
  prompt_version: string;
  status: 'success' | 'error' | 'cancelled';
  generated_count: number;
  saved_count: number;
  error_message?: string | null;
  created_at: string;
}
