import { z } from 'zod';
import { APP_CONFIG } from '@/app/app-config';
import type { AIProviderType } from '@/core/domain/settings';
import type { AICandidateItem, AIGenerationHistoryEntry, AIHealthStatus, AITaskType } from '@/core/domain/ai';
import type { VocabularyItem } from '@/core/domain/vocabulary';
import {
  AI_SCHEMA_VERSION,
  parseAndValidateAIJson,
  runSemanticValidation,
} from '@/core/schemas/ai-output.schema';
import { detectDuplicates } from '@/core/services/VocabularyService';
import { AIHistoryRepository } from '@/infrastructure/database/local/ai-history.repository';
import { hashString } from '@/core/utils/normalize';
import { uid } from '@/core/utils/id';
import { getErrorMessage } from '@/core/utils/errors';
import type { AIProvider } from './AIProvider';
import { AIRequestCache } from './AIRequestCache';
import { EdgeFunctionPoolAdapter } from './EdgeFunctionPoolAdapter';
import { GeminiAdapter } from './GeminiAdapter';
import { DeepInfraAdapter } from './DeepInfraAdapter';
import { PROMPTS, resolveSystemPrompt, type CustomSystemPrompts } from './prompts';

export interface AIRuntimeConfig {
  provider: AIProviderType;
  geminiModel: string;
  deepInfraModel: string;
  // Session-only in-memory BYOK keys (never persisted in localStorage/IndexedDB)
  sessionGeminiKey: string;
  sessionDeepInfraKey: string;
  customSystemPrompts?: CustomSystemPrompts;
  userScope?: string;
}

export interface AIBatchGenerationResult {
  historyId: string;
  candidates: AICandidateItem[];
  droppedCount: number;
  provider: AIProviderType;
  model: string;
  usageText: string;
  fromCache: boolean;
}

function isIncompleteVocabularyItem(item: VocabularyItem): boolean {
  const hasPlaceholderMeaning =
    !item.meanings_vi.length ||
    (item.meanings_vi.length === 1 && /^\(chưa/i.test(item.meanings_vi[0]!.trim()));
  return hasPlaceholderMeaning || !item.ipa.trim() || item.examples.length === 0;
}

/**
 * Unwraps accidental JSON wrappers or markdown fences if a provider enforces JSON mode
 * on plain-text explanation tasks.
 */
export function cleanExplanationText(raw: string): string {
  const stripped = String(raw || '')
    .replace(/^```(?:json|markdown|text)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!stripped) return '';

  if (stripped.startsWith('{') && stripped.endsWith('}')) {
    try {
      const parsed = JSON.parse(stripped) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const directKeys = ['explanation', 'text', 'content', 'answer', 'message', 'result'];
        for (const k of directKeys) {
          if (typeof parsed[k] === 'string' && (parsed[k] as string).trim()) {
            return (parsed[k] as string).trim();
          }
        }
        const lines: string[] = [];
        for (const [, val] of Object.entries(parsed)) {
          if (typeof val === 'string' && val.trim()) {
            lines.push(val.trim());
          } else if (Array.isArray(val)) {
            for (const sub of val) {
              if (typeof sub === 'string' && sub.trim()) lines.push(`• ${sub.trim()}`);
            }
          }
        }
        if (lines.length > 0) return lines.join('\n\n');
      }
    } catch {
      // Keep raw stripped text
    }
  }

  return stripped;
}

export class AIService {
  private readonly cache = new AIRequestCache();
  private readonly historyRepo = new AIHistoryRepository();

  private createAdapter(cfg: AIRuntimeConfig): AIProvider {
    if (cfg.provider === 'private_gemini') {
      return new GeminiAdapter(cfg.sessionGeminiKey, cfg.geminiModel);
    }
    if (cfg.provider === 'private_deepinfra') {
      return new DeepInfraAdapter(cfg.sessionDeepInfraKey, cfg.deepInfraModel);
    }
    return new EdgeFunctionPoolAdapter(cfg.geminiModel);
  }

  private getModelForProvider(cfg: AIRuntimeConfig): string {
    return cfg.provider === 'private_deepinfra' ? cfg.deepInfraModel : cfg.geminiModel;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async checkHealth(cfg: AIRuntimeConfig): Promise<AIHealthStatus> {
    const adapter = this.createAdapter(cfg);
    return adapter.healthCheck();
  }

  private async runVocabTask(params: {
    taskType: AITaskType;
    inputTitle: string;
    systemPrompt: string;
    userPrompt: string;
    rawInputForHash: string;
    promptVersion: string;
    cfg: AIRuntimeConfig;
    existingItems: VocabularyItem[];
    youtubeUrl?: string;
    skipCache?: boolean;
    recordHistory?: boolean;
    temperature?: number;
    signal?: AbortSignal;
    onStage?: (stage: string) => void;
  }): Promise<AIBatchGenerationResult> {
    const { cfg, taskType, onStage } = params;
    const model = this.getModelForProvider(cfg);
    const cacheKey = this.cache.buildKey({
      provider: cfg.provider,
      model,
      taskType,
      promptVersion: params.promptVersion,
      schemaVersion: AI_SCHEMA_VERSION,
      input: params.rawInputForHash,
      systemPromptHash: hashString(params.systemPrompt),
      userScope: cfg.userScope,
    });
    const inputHash = hashString(params.rawInputForHash);
    const historyId = uid('aih');

    onStage?.('Đang chuẩn bị dữ liệu...');

    const cached = params.skipCache
      ? null
      : this.cache.get<{ rawText: string; usageText: string; model: string }>(cacheKey);
    let rawText = '';
    let usageText = '';
    let modelUsed = model;
    let fromCache = false;

    try {
      if (cached) {
        rawText = cached.rawText;
        usageText = `Cache · ${cached.model}`;
        modelUsed = cached.model;
        fromCache = true;
      } else {
        onStage?.('Đang gọi AI...');
        const adapter = this.createAdapter(cfg);
        const res = await adapter.generate(
          {
            taskType,
            systemPrompt: params.systemPrompt,
            userPrompt: params.userPrompt,
            promptVersion: params.promptVersion,
            schemaVersion: AI_SCHEMA_VERSION,
            model,
            rawText: true,
            jsonMode: true,
            temperature: params.temperature,
            youtubeUrl: params.youtubeUrl,
            signal: params.signal,
          },
          z.string()
        );
        rawText = res.rawText || res.data;
        usageText = res.usageText;
        modelUsed = res.model;
        this.cache.set(cacheKey, { rawText, usageText, model: modelUsed });
      }

      onStage?.('Đang kiểm tra dữ liệu...');
      const { items, droppedCount } = parseAndValidateAIJson(rawText);

      const candidates: AICandidateItem[] = items.map((item) => {
        const warnings = runSemanticValidation(item);
        const dupes = detectDuplicates(item.term, item.pos, params.existingItems);
        const primaryDupe = dupes[0];
        const autoSelectDupe = primaryDupe ? isIncompleteVocabularyItem(primaryDupe.item) : false;

        return {
          tempId: uid('cand'),
          term: item.term,
          item_type: item.item_type ?? (item.term.includes(' ') ? 'phrase' : 'word'),
          pos: item.pos || '',
          ipa: item.ipa || '',
          meanings_vi: item.meanings_vi,
          definition_en: item.definition_en || '',
          accepted_answers: item.accepted_answers.length ? item.accepted_answers : [item.term],
          synonyms: item.synonyms,
          antonyms: item.antonyms,
          collocations: item.collocations,
          examples: item.examples.map((e) => ({
            en: e.en,
            vi: e.vi || '',
            blank: e.blank || item.term,
          })),
          original_sentence: item.original_sentence?.trim() || '',
          tags: item.tags.length ? item.tags : ['B2', 'Academic'],
          difficulty: item.difficulty ?? 3,
          selected: primaryDupe ? autoSelectDupe : true,
          validationWarnings: warnings,
          isDuplicate: Boolean(primaryDupe),
          duplicateReason: primaryDupe?.reason,
          duplicateItemId: primaryDupe?.item.id,
        };
      });

      if (params.recordHistory !== false) {
        const entry: AIGenerationHistoryEntry = {
          id: historyId,
          task_type: taskType,
          input_title: params.inputTitle.slice(0, 120),
          input_hash: inputHash,
          provider: cfg.provider,
          model: modelUsed,
          prompt_version: params.promptVersion,
          status: 'success',
          generated_count: candidates.length,
          saved_count: 0,
          created_at: new Date().toISOString(),
        };
        await this.historyRepo.add(entry);
      }

      onStage?.('Hoàn tất!');
      return {
        historyId,
        candidates,
        droppedCount,
        provider: cfg.provider,
        model: modelUsed,
        usageText,
        fromCache,
      };
    } catch (err) {
      const cancelled =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      if (params.recordHistory !== false) {
        await this.historyRepo.add({
          id: historyId,
          task_type: taskType,
          input_title: params.inputTitle.slice(0, 120),
          input_hash: inputHash,
          provider: cfg.provider,
          model: modelUsed,
          prompt_version: params.promptVersion,
          status: cancelled ? 'cancelled' : 'error',
          generated_count: 0,
          saved_count: 0,
          error_message: cancelled ? 'Cancelled' : getErrorMessage(err),
          created_at: new Date().toISOString(),
        });
      }
      throw err;
    }
  }

  async generateFromWordList(
    rawList: string,
    cfg: AIRuntimeConfig,
    existingItems: VocabularyItem[],
    opts?: { title?: string; contextHint?: string; signal?: AbortSignal; onStage?: (stage: string) => void }
  ): Promise<AIBatchGenerationResult> {
    const tokens = rawList
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!tokens.length) throw new Error('Vui lòng nhập ít nhất 1 từ hoặc cụm từ.');
    if (tokens.length > APP_CONFIG.aiLimits.maxWordsBatch) {
      throw new Error(`Mỗi lượt tối đa ${APP_CONFIG.aiLimits.maxWordsBatch} từ để đảm bảo chất lượng.`);
    }
    const label =
      opts?.title?.trim() ||
      (tokens.length <= 3 ? tokens.join(', ') : `${tokens.slice(0, 3).join(', ')} (+${tokens.length - 3})`);
    return this.runVocabTask({
      taskType: 'word_list_generation',
      inputTitle: label,
      systemPrompt: resolveSystemPrompt('word_list_generation', cfg.customSystemPrompts),
      userPrompt: PROMPTS.wordListGeneration.buildUser(tokens.join('\n'), opts?.contextHint),
      rawInputForHash: `${tokens.join('\n')}::${opts?.contextHint || ''}`,
      promptVersion: PROMPTS.wordListGeneration.version,
      cfg,
      existingItems,
      signal: opts?.signal,
      onStage: opts?.onStage,
    });
  }

  /**
   * Regenerates a single candidate fresh (always bypasses cache and preserves context).
   */
  async regenerateCandidate(
    term: string,
    contextHint: string | undefined,
    cfg: AIRuntimeConfig,
    existingItems: VocabularyItem[],
    signal?: AbortSignal
  ): Promise<AICandidateItem | null> {
    const clean = term.trim();
    if (!clean) return null;
    const res = await this.runVocabTask({
      taskType: 'word_list_generation',
      inputTitle: clean,
      systemPrompt: resolveSystemPrompt('word_list_generation', cfg.customSystemPrompts),
      userPrompt: PROMPTS.wordListGeneration.buildUser(clean, contextHint),
      rawInputForHash: `regen::${clean}::${contextHint || ''}`,
      promptVersion: PROMPTS.wordListGeneration.version,
      cfg,
      existingItems,
      skipCache: true,
      recordHistory: false,
      temperature: 0.5,
      signal,
    });
    const cand = res.candidates[0];
    if (!cand) return null;
    if (contextHint && !cand.original_sentence) {
      cand.original_sentence = contextHint;
    }
    return cand;
  }

  async extractFromPassage(
    passage: string,
    title: string,
    cfg: AIRuntimeConfig,
    existingItems: VocabularyItem[],
    onStage?: (stage: string) => void,
    signal?: AbortSignal
  ): Promise<AIBatchGenerationResult> {
    const clean = passage.trim();
    if (clean.length < 30) throw new Error('Đoạn văn quá ngắn (cần tối thiểu 30 ký tự).');
    if (clean.length > APP_CONFIG.aiLimits.maxPassageChars) {
      throw new Error(`Đoạn văn vượt quá giới hạn ${APP_CONFIG.aiLimits.maxPassageChars} ký tự.`);
    }
    return this.runVocabTask({
      taskType: 'passage_extraction',
      inputTitle: title.trim() || clean.slice(0, 48),
      systemPrompt: resolveSystemPrompt('passage_extraction', cfg.customSystemPrompts),
      userPrompt: PROMPTS.passageExtraction.buildUser(clean),
      rawInputForHash: clean,
      promptVersion: PROMPTS.passageExtraction.version,
      cfg,
      existingItems,
      signal,
      onStage,
    });
  }

  async extractFromTranscript(
    transcript: string,
    title: string,
    cfg: AIRuntimeConfig,
    existingItems: VocabularyItem[],
    onStage?: (stage: string) => void,
    signal?: AbortSignal
  ): Promise<AIBatchGenerationResult> {
    const clean = transcript.trim();
    if (clean.length < 30) throw new Error('Nội dung phụ đề quá ngắn (cần tối thiểu 30 ký tự).');
    const bounded = clean.slice(0, APP_CONFIG.aiLimits.maxPassageChars);
    return this.runVocabTask({
      taskType: 'transcript_extraction',
      inputTitle: title.trim() || bounded.slice(0, 48),
      systemPrompt: resolveSystemPrompt('transcript_extraction', cfg.customSystemPrompts),
      userPrompt: PROMPTS.transcriptExtraction.buildUser(bounded),
      rawInputForHash: bounded,
      promptVersion: PROMPTS.transcriptExtraction.version,
      cfg,
      existingItems,
      signal,
      onStage,
    });
  }

  async extractFromYouTubeVideo(
    canonicalUrl: string,
    title: string,
    cfg: AIRuntimeConfig,
    existingItems: VocabularyItem[],
    onStage?: (stage: string) => void,
    signal?: AbortSignal
  ): Promise<AIBatchGenerationResult> {
    if (cfg.provider === 'private_deepinfra') {
      throw new Error(
        'DeepInfra không hỗ trợ phân tích trực tiếp video YouTube. Hãy chọn Pool Gemini hoặc Gemini riêng.'
      );
    }
    return this.runVocabTask({
      taskType: 'transcript_extraction',
      inputTitle: title || 'YouTube Video',
      systemPrompt: resolveSystemPrompt('transcript_extraction', cfg.customSystemPrompts),
      userPrompt:
        'Listen to the attached public YouTube video and extract high-value B2-C2 English vocabulary, phrasal verbs, idioms, and collocations. Include the exact spoken sentence from the video in original_sentence.',
      rawInputForHash: `youtube::${canonicalUrl}`,
      promptVersion: PROMPTS.transcriptExtraction.version,
      cfg,
      existingItems,
      youtubeUrl: canonicalUrl,
      signal,
      onStage,
    });
  }

  async transcribeYouTubeVideo(
    canonicalUrl: string,
    cfg: AIRuntimeConfig,
    onStage?: (stage: string) => void,
    signal?: AbortSignal
  ): Promise<{ text: string; model: string; usageText: string }> {
    if (cfg.provider === 'private_deepinfra') {
      throw new Error(
        'DeepInfra không hỗ trợ đọc trực tiếp video YouTube. Hãy chọn Pool Gemini hoặc Gemini riêng.'
      );
    }
    onStage?.('Đang nhờ Gemini chép lời video YouTube...');
    const adapter = this.createAdapter(cfg);
    const res = await adapter.generate(
      {
        taskType: 'youtube_transcribe',
        systemPrompt:
          'Return ONLY valid JSON (no markdown fences, no commentary) with the exact shape: {"transcript":"full spoken English transcript text"}. Preserve exact wording and punctuation. Do not invent dialogue.',
        userPrompt:
          'Transcribe the spoken dialogue of this public YouTube video into clean plain text (no timestamps, no speaker labels unless essential).',
        promptVersion: '1.0.0',
        schemaVersion: '1.0',
        model: this.getModelForProvider(cfg),
        rawText: true,
        jsonMode: true,
        youtubeUrl: canonicalUrl,
        temperature: 0.1,
        maxTokens: 4000,
        signal,
      },
      z.string()
    );
    const raw = (res.rawText || res.data || '').trim();
    const cleanedJson = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    let transcript = '';
    try {
      const parsed = JSON.parse(cleanedJson) as { transcript?: unknown };
      if (typeof parsed.transcript === 'string') transcript = parsed.transcript.trim();
    } catch {
      transcript = cleanedJson;
    }
    if (!transcript) {
      throw new Error('Gemini không trả về nội dung chép lời hợp lệ.');
    }
    return {
      text: transcript.slice(0, APP_CONFIG.aiLimits.maxPassageChars),
      model: res.model,
      usageText: res.usageText,
    };
  }

  async explainWord(item: VocabularyItem, cfg: AIRuntimeConfig): Promise<string> {
    const adapter = this.createAdapter(cfg);
    const res = await adapter.generate(
      {
        taskType: 'explain_word',
        systemPrompt: resolveSystemPrompt('explain_word', cfg.customSystemPrompts),
        userPrompt: PROMPTS.explainWord.buildUser(
          item.term,
          item.synonyms,
          item.collocations,
          item.original_sentence || item.examples[0]?.en
        ),
        promptVersion: PROMPTS.explainWord.version,
        schemaVersion: '1.0',
        rawText: true,
        jsonMode: false,
        temperature: 0.35,
        maxTokens: 900,
      },
      z.string()
    );
    return cleanExplanationText(res.rawText || res.data);
  }

  async explainMistake(
    params: {
      term: string;
      expected: string;
      learnerAnswer: string;
      mode: string;
      questionContext?: string;
    },
    cfg: AIRuntimeConfig
  ): Promise<string> {
    const adapter = this.createAdapter(cfg);
    const res = await adapter.generate(
      {
        taskType: 'explain_mistake',
        systemPrompt: resolveSystemPrompt('explain_mistake', cfg.customSystemPrompts),
        userPrompt: PROMPTS.explainMistake.buildUser(
          params.term,
          params.expected,
          params.learnerAnswer,
          params.mode,
          params.questionContext
        ),
        promptVersion: PROMPTS.explainMistake.version,
        schemaVersion: '1.0',
        rawText: true,
        jsonMode: false,
        temperature: 0.3,
        maxTokens: 600,
      },
      z.string()
    );
    return cleanExplanationText(res.rawText || res.data);
  }

  async markHistorySaved(historyId: string, savedCount: number): Promise<void> {
    await this.historyRepo.updateSavedCount(historyId, savedCount);
  }
}

export const aiService = new AIService();
