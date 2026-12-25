import { z } from 'zod';
import { APP_CONFIG } from '@/app/app-config';
import type { AIProviderType } from '@/core/domain/settings';
import type {
  AIAuditDiffEntry,
  AICandidateItem,
  AIGenerationHistoryEntry,
  AIHealthStatus,
  AITaskType,
} from '@/core/domain/ai';
import { inferExpressionType, type VocabularyItem } from '@/core/domain/vocabulary';
import {
  AI_SCHEMA_VERSION,
  parseAndValidateAIJson,
  runSemanticValidation,
  type AIVocabularyItemOutput,
} from '@/core/schemas/ai-output.schema';
import {
  hasTautologicalRootRepetition,
  isAwkwardAntonym,
} from '@/core/services/VocabQualityService';
import { detectDuplicates } from '@/core/services/VocabularyService';
import { AIHistoryRepository } from '@/infrastructure/database/local/ai-history.repository';
import { hashString, normalizeAnswer } from '@/core/utils/normalize';
import { formatWordEntryForPrompt, parseWordListInput } from '@/core/utils/wordList';
import { uid } from '@/core/utils/id';
import { getErrorMessage } from '@/core/utils/errors';
import type { AIProvider } from './AIProvider';
import { AIRequestCache } from './AIRequestCache';
import { EdgeFunctionPoolAdapter } from './EdgeFunctionPoolAdapter';
import { GeminiAdapter } from './GeminiAdapter';
import { DeepInfraAdapter } from './DeepInfraAdapter';
import {
  PROMPTS,
  resolveSystemPrompt,
  type CustomSystemPrompts,
  type ExtractionDepth,
} from './prompts';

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
 * Splits a reading passage or transcript along paragraph/sentence boundaries into
 * balanced chunks so each LLM call stays fast (<7s, well under Edge Function timeouts)
 * and thoroughly extracts 20–40 words & collocations across the whole text.
 */
export function splitTextIntoSmartChunks(text: string, depth: ExtractionDepth = 'deep'): string[] {
  const clean = text.trim();
  if (!clean) return [];

  const desiredChunks =
    depth === 'deep'
      ? clean.length >= 5200
        ? 4
        : clean.length >= 1700
          ? 3
          : clean.length >= 750
            ? 2
            : 1
      : clean.length >= 4200
        ? 2
        : 1;

  if (desiredChunks <= 1) return [clean];

  const rawParagraphs = clean.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
  if (
    rawParagraphs.length === desiredChunks &&
    rawParagraphs.every((p) => p.length >= 160)
  ) {
    return rawParagraphs;
  }

  // Split into sentence units without breaking sentences mid-way
  const units: string[] = [];
  for (const para of rawParagraphs) {
    const sentences = para.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
    units.push(...(sentences.length ? sentences : [para]));
  }

  if (units.length <= 1) return [clean];

  const targetLen = Math.ceil(clean.length / desiredChunks);
  const chunks: string[] = [];
  let current: string[] = [];
  let currentLen = 0;

  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i]!;
    const nextUnitLen = units[i + 1]?.length ?? 0;
    const remainingUnits = units.length - i - 1;

    current.push(unit);
    currentLen += unit.length + 1;

    const remainingBucketsAfterThis = desiredChunks - chunks.length - 1;
    const reachedTarget =
      currentLen >= targetLen * 0.9 || currentLen + nextUnitLen * 0.55 >= targetLen;
    const mustLeaveUnitsForRemaining = remainingUnits <= remainingBucketsAfterThis;

    if (
      remainingBucketsAfterThis > 0 &&
      (reachedTarget || mustLeaveUnitsForRemaining) &&
      current.join(' ').trim().length >= 120
    ) {
      chunks.push(current.join(' ').trim());
      current = [];
      currentLen = 0;
    }
  }

  if (current.length > 0) {
    const tail = current.join('\n\n').trim();
    if (tail.length < 120 && chunks.length > 0) {
      chunks[chunks.length - 1] = `${chunks[chunks.length - 1]}\n\n${tail}`;
    } else if (tail) {
      chunks.push(tail);
    }
  }

  return chunks.length ? chunks : [clean];
}

function computeChunkItemBounds(
  chunkCount: number,
  depth: ExtractionDepth
): { minItems: number; maxItems: number } {
  if (depth === 'standard') {
    return chunkCount === 1 ? { minItems: 12, maxItems: 18 } : { minItems: 8, maxItems: 12 };
  }
  // 'deep' targets 20–40 rich words & collocations across the passage
  if (chunkCount === 1) return { minItems: 16, maxItems: 24 };
  if (chunkCount === 2) return { minItems: 11, maxItems: 16 };
  if (chunkCount === 3) return { minItems: 9, maxItems: 13 };
  return { minItems: 8, maxItems: 11 };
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

  private createAdapter(cfg: AIRuntimeConfig, modelOverride?: string): AIProvider {
    if (cfg.provider === 'private_gemini') {
      return new GeminiAdapter(cfg.sessionGeminiKey, modelOverride || cfg.geminiModel);
    }
    if (cfg.provider === 'private_deepinfra') {
      return new DeepInfraAdapter(cfg.sessionDeepInfraKey, modelOverride || cfg.deepInfraModel);
    }
    return new EdgeFunctionPoolAdapter(modelOverride || cfg.geminiModel);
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

  private mapOutputsToCandidates(
    outputs: AIVocabularyItemOutput[],
    existingItems: VocabularyItem[]
  ): AICandidateItem[] {
    const seenBatchNorms = new Set<string>();
    const candidates: AICandidateItem[] = [];

    for (const item of outputs) {
      const normKey = item.term.trim().toLowerCase().replace(/[^a-z0-9\s'-]+/g, '').replace(/\s+/g, ' ');
      if (!normKey || seenBatchNorms.has(normKey)) continue;
      seenBatchNorms.add(normKey);

      const cleanedAntonyms = item.antonyms.filter((a) => !isAwkwardAntonym(a));
      const cleanedCollocations = item.collocations.filter(
        (c) => !hasTautologicalRootRepetition(c)
      );
      const rawItemType = item.item_type ?? (item.term.includes(' ') ? 'phrase' : 'word');
      const expression_type = inferExpressionType({
        term: item.term,
        pos: item.pos,
        item_type: rawItemType,
        explicit: item.expression_type,
      });
      const item_type = expression_type === 'structure' ? 'structure' : rawItemType;
      const sanitizedOutput: AIVocabularyItemOutput = {
        ...item,
        item_type,
        expression_type,
        antonyms: cleanedAntonyms,
        collocations: cleanedCollocations,
      };
      const warnings = runSemanticValidation(sanitizedOutput);
      const dupes = detectDuplicates(item.term, item.pos, existingItems);
      const primaryDupe = dupes[0];
      const autoSelectDupe = primaryDupe ? isIncompleteVocabularyItem(primaryDupe.item) : false;

      candidates.push({
        tempId: uid('cand'),
        term: item.term,
        item_type,
        expression_type,
        pos: item.pos || '',
        ipa: item.ipa || '',
        meanings_vi: item.meanings_vi,
        definition_en: item.definition_en || '',
        sense_label: item.sense_label,
        usage_note: item.usage_note,
        accepted_answers: item.accepted_answers.length ? item.accepted_answers : [item.term],
        synonyms: item.synonyms,
        antonyms: cleanedAntonyms,
        collocations: cleanedCollocations,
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
      });
    }

    return candidates;
  }

  private async callSingleChunk(params: {
    taskType: AITaskType;
    systemPrompt: string;
    userPrompt: string;
    cacheInputKey: string;
    promptVersion: string;
    cfg: AIRuntimeConfig;
    modelOverride?: string;
    youtubeUrl?: string;
    skipCache?: boolean;
    temperature?: number;
    signal?: AbortSignal;
  }): Promise<{
    items: AIVocabularyItemOutput[];
    droppedCount: number;
    modelUsed: string;
    usageText: string;
    fromCache: boolean;
  }> {
    const model = params.modelOverride || this.getModelForProvider(params.cfg);
    const cacheKey = this.cache.buildKey({
      provider: params.cfg.provider,
      model,
      taskType: params.taskType,
      promptVersion: params.promptVersion,
      schemaVersion: AI_SCHEMA_VERSION,
      input: params.cacheInputKey,
      systemPromptHash: hashString(params.systemPrompt),
      userScope: params.cfg.userScope,
    });

    const cached = params.skipCache
      ? null
      : this.cache.get<{ rawText: string; usageText: string; model: string }>(cacheKey);

    let rawText = '';
    let usageText = '';
    let modelUsed = model;
    let fromCache = false;

    if (cached) {
      rawText = cached.rawText;
      usageText = `Cache · ${cached.model}`;
      modelUsed = cached.model;
      fromCache = true;
    } else {
      const adapter = this.createAdapter(params.cfg, model);
      const res = await adapter.generate(
        {
          taskType: params.taskType,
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
    }

    const parsed = parseAndValidateAIJson(rawText);
    // Only cache responses that actually parsed cleanly into >= 1 item
    if (!fromCache && parsed.items.length > 0) {
      this.cache.set(cacheKey, { rawText, usageText, model: modelUsed });
    }

    return {
      items: parsed.items,
      droppedCount: parsed.droppedCount,
      modelUsed,
      usageText,
      fromCache,
    };
  }

  private async runMultiChunkVocabTask(params: {
    taskType: AITaskType;
    inputTitle: string;
    systemPrompt: string;
    promptVersion: string;
    rawInputForHash: string;
    cfg: AIRuntimeConfig;
    existingItems: VocabularyItem[];
    buildChunkPrompts: (alreadyExtractedTerms: string[], chunkIndex: number) => string;
    chunkCount: number;
    youtubeUrl?: string;
    skipCache?: boolean;
    recordHistory?: boolean;
    temperature?: number;
    signal?: AbortSignal;
    onStage?: (stage: string) => void;
  }): Promise<AIBatchGenerationResult> {
    const historyId = uid('aih');
    const inputHash = hashString(params.rawInputForHash);
    let activeModel = this.getModelForProvider(params.cfg);
    let allOutputs: AIVocabularyItemOutput[] = [];
    let totalDropped = 0;
    let allFromCache = true;
    let lastUsageText = '';
    const extractedTerms: string[] = [];

    try {
      for (let i = 0; i < params.chunkCount; i += 1) {
        if (params.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (params.chunkCount > 1) {
          params.onStage?.(
            `Đang xử lý phần ${i + 1}/${params.chunkCount}${allOutputs.length ? ` (đã lọc ${allOutputs.length} mục)` : ''}...`
          );
        } else {
          params.onStage?.('Đang gọi AI trích xuất từ & collocations...');
        }

        const userPrompt = params.buildChunkPrompts(extractedTerms, i);
        const cacheInputKey = `${params.rawInputForHash}::chunk_${i}_of_${params.chunkCount}`;

        try {
          const chunkRes = await this.callSingleChunk({
            taskType: params.taskType,
            systemPrompt: params.systemPrompt,
            userPrompt,
            cacheInputKey,
            promptVersion: params.promptVersion,
            cfg: params.cfg,
            modelOverride: activeModel,
            youtubeUrl: params.youtubeUrl,
            skipCache: params.skipCache,
            temperature: params.temperature,
            signal: params.signal,
          });

          // Pin fallback model (e.g. flash-lite) for subsequent chunks to avoid 10s dead timeouts
          if (chunkRes.modelUsed && chunkRes.modelUsed !== activeModel) {
            activeModel = chunkRes.modelUsed;
          }
          if (!chunkRes.fromCache) allFromCache = false;
          lastUsageText = chunkRes.usageText;
          totalDropped += chunkRes.droppedCount;

          for (const it of chunkRes.items) {
            allOutputs.push(it);
            extractedTerms.push(it.term);
          }
        } catch (chunkErr) {
          const isAbort =
            (chunkErr instanceof DOMException && chunkErr.name === 'AbortError') ||
            (chunkErr instanceof Error && chunkErr.name === 'AbortError');
          if (isAbort) throw chunkErr;

          // If single chunk or zero items collected so far (and last chunk), retry once with flash-lite on Gemini
          const canRetryLite =
            (params.cfg.provider === 'pool_gemini' || params.cfg.provider === 'private_gemini') &&
            activeModel !== 'gemini-3.5-flash-lite';

          if (canRetryLite) {
            activeModel = 'gemini-3.5-flash-lite';
            try {
              const retryRes = await this.callSingleChunk({
                taskType: params.taskType,
                systemPrompt: params.systemPrompt,
                userPrompt,
                cacheInputKey: `${cacheInputKey}::retry_lite`,
                promptVersion: params.promptVersion,
                cfg: params.cfg,
                modelOverride: activeModel,
                youtubeUrl: params.youtubeUrl,
                skipCache: true,
                temperature: params.temperature,
                signal: params.signal,
              });
              allFromCache = false;
              lastUsageText = retryRes.usageText;
              totalDropped += retryRes.droppedCount;
              for (const it of retryRes.items) {
                allOutputs.push(it);
                extractedTerms.push(it.term);
              }
              continue;
            } catch (retryErr) {
              if (allOutputs.length === 0 && i === params.chunkCount - 1) throw retryErr;
            }
          }

          // Preserve partial extraction if other chunks succeeded
          if (allOutputs.length === 0 && i === params.chunkCount - 1) {
            throw chunkErr;
          }
        }
      }

      const candidates = this.mapOutputsToCandidates(allOutputs, params.existingItems);
      if (candidates.length === 0) {
        throw new Error('AI không tìm thấy từ vựng hợp lệ trong nội dung này. Hãy thử đoạn văn dài hơn.');
      }

      const usageLabel =
        params.chunkCount > 1 ? `${lastUsageText} · ${params.chunkCount} phần` : lastUsageText;

      if (params.recordHistory !== false) {
        const entry: AIGenerationHistoryEntry = {
          id: historyId,
          task_type: params.taskType,
          input_title: params.inputTitle.slice(0, 120),
          input_hash: inputHash,
          provider: params.cfg.provider,
          model: activeModel,
          prompt_version: params.promptVersion,
          status: 'success',
          generated_count: candidates.length,
          saved_count: 0,
          created_at: new Date().toISOString(),
        };
        await this.historyRepo.add(entry);
      }

      params.onStage?.('Hoàn tất!');
      return {
        historyId,
        candidates,
        droppedCount: totalDropped,
        provider: params.cfg.provider,
        model: activeModel,
        usageText: usageLabel,
        fromCache: allFromCache,
      };
    } catch (err) {
      const cancelled =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      if (params.recordHistory !== false) {
        await this.historyRepo.add({
          id: historyId,
          task_type: params.taskType,
          input_title: params.inputTitle.slice(0, 120),
          input_hash: inputHash,
          provider: params.cfg.provider,
          model: activeModel,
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
    opts?: {
      title?: string;
      contextHint?: string;
      signal?: AbortSignal;
      onStage?: (stage: string) => void;
    }
  ): Promise<AIBatchGenerationResult> {
    const parsedInput = parseWordListInput(rawList);
    const entries = parsedInput.entries;

    if (!entries.length) {
      throw new Error('Vui lòng nhập ít nhất 1 từ hoặc cụm từ tiếng Anh hợp lệ.');
    }

    // No word-count cap: automatically split into fast sub-batches so large pasted lists
    // or tables never hit output-token cutoffs or timeouts.
    const batchSize = APP_CONFIG.aiLimits.wordListBatchSize;
    const batches: typeof entries[] = [];
    for (let i = 0; i < entries.length; i += batchSize) {
      batches.push(entries.slice(i, i + batchSize));
    }

    const label =
      opts?.title?.trim() ||
      (entries.length <= 3
        ? entries.map((e) => e.term).join(', ')
        : `${entries
            .slice(0, 3)
            .map((e) => e.term)
            .join(', ')} (+${entries.length - 3})`);

    return this.runMultiChunkVocabTask({
      taskType: 'word_list_generation',
      inputTitle: label,
      systemPrompt: resolveSystemPrompt('word_list_generation', cfg.customSystemPrompts),
      promptVersion: PROMPTS.wordListGeneration.version,
      rawInputForHash: `${entries.map(formatWordEntryForPrompt).join('\n')}::${opts?.contextHint || ''}`,
      cfg,
      existingItems,
      chunkCount: batches.length,
      buildChunkPrompts: (_excluded, idx) =>
        PROMPTS.wordListGeneration.buildUser(
          batches[idx]!.map(formatWordEntryForPrompt).join('\n'),
          opts?.contextHint
        ),
      signal: opts?.signal,
      onStage: opts?.onStage,
    });
  }

  async regenerateCandidate(
    term: string,
    contextHint: string | undefined,
    cfg: AIRuntimeConfig,
    existingItems: VocabularyItem[],
    signal?: AbortSignal
  ): Promise<AICandidateItem | null> {
    const clean = term.trim();
    if (!clean) return null;
    const res = await this.runMultiChunkVocabTask({
      taskType: 'word_list_generation',
      inputTitle: clean,
      systemPrompt: resolveSystemPrompt('word_list_generation', cfg.customSystemPrompts),
      promptVersion: PROMPTS.wordListGeneration.version,
      rawInputForHash: `regen::${clean}::${contextHint || ''}`,
      cfg,
      existingItems,
      chunkCount: 1,
      buildChunkPrompts: () => PROMPTS.wordListGeneration.buildUser(clean, contextHint),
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
    signal?: AbortSignal,
    depth: ExtractionDepth = 'deep'
  ): Promise<AIBatchGenerationResult> {
    const clean = passage.trim();
    if (clean.length < 30) throw new Error('Đoạn văn quá ngắn (cần tối thiểu 30 ký tự).');
    if (clean.length > APP_CONFIG.aiLimits.maxPassageChars) {
      throw new Error(
        `Đoạn văn vượt quá giới hạn ${APP_CONFIG.aiLimits.maxPassageChars} ký tự.`
      );
    }

    const chunks = splitTextIntoSmartChunks(clean, depth);
    const bounds = computeChunkItemBounds(chunks.length, depth);

    return this.runMultiChunkVocabTask({
      taskType: 'passage_extraction',
      inputTitle: title.trim() || clean.slice(0, 48),
      systemPrompt: resolveSystemPrompt('passage_extraction', cfg.customSystemPrompts),
      promptVersion: PROMPTS.passageExtraction.version,
      rawInputForHash: `${depth}::${clean}`,
      cfg,
      existingItems,
      chunkCount: chunks.length,
      buildChunkPrompts: (alreadyExtracted, idx) =>
        PROMPTS.passageExtraction.buildUser(chunks[idx]!, {
          minItems: bounds.minItems,
          maxItems: bounds.maxItems,
          excludeTerms: alreadyExtracted,
          chunkLabel: chunks.length > 1 ? `section ${idx + 1} of ${chunks.length}` : undefined,
        }),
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
    signal?: AbortSignal,
    depth: ExtractionDepth = 'deep'
  ): Promise<AIBatchGenerationResult> {
    const clean = transcript.trim();
    if (clean.length < 30) throw new Error('Nội dung phụ đề quá ngắn (cần tối thiểu 30 ký tự).');
    const bounded = clean.slice(0, APP_CONFIG.aiLimits.maxPassageChars);
    const chunks = splitTextIntoSmartChunks(bounded, depth);
    const bounds = computeChunkItemBounds(chunks.length, depth);

    return this.runMultiChunkVocabTask({
      taskType: 'transcript_extraction',
      inputTitle: title.trim() || bounded.slice(0, 48),
      systemPrompt: resolveSystemPrompt('transcript_extraction', cfg.customSystemPrompts),
      promptVersion: PROMPTS.transcriptExtraction.version,
      rawInputForHash: `${depth}::${bounded}`,
      cfg,
      existingItems,
      chunkCount: chunks.length,
      buildChunkPrompts: (alreadyExtracted, idx) =>
        PROMPTS.transcriptExtraction.buildUser(chunks[idx]!, {
          minItems: bounds.minItems,
          maxItems: bounds.maxItems,
          excludeTerms: alreadyExtracted,
          chunkLabel: chunks.length > 1 ? `part ${idx + 1} of ${chunks.length}` : undefined,
        }),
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
    signal?: AbortSignal,
    depth: ExtractionDepth = 'deep'
  ): Promise<AIBatchGenerationResult> {
    if (cfg.provider === 'private_deepinfra') {
      throw new Error(
        'DeepInfra không hỗ trợ phân tích trực tiếp video YouTube. Hãy chọn Pool Gemini hoặc Gemini riêng.'
      );
    }
    const rangeText = depth === 'deep' ? '22 to 35' : '12 to 20';
    return this.runMultiChunkVocabTask({
      taskType: 'transcript_extraction',
      inputTitle: title || 'YouTube Video',
      systemPrompt: resolveSystemPrompt('transcript_extraction', cfg.customSystemPrompts),
      promptVersion: PROMPTS.transcriptExtraction.version,
      rawInputForHash: `youtube::${depth}::${canonicalUrl}`,
      cfg,
      existingItems,
      chunkCount: 1,
      buildChunkPrompts: () =>
        `Listen to the attached public YouTube video and extract ${rangeText} distinct high-value B2-C2 English words, collocations, phrasal verbs, and idioms. Include the exact spoken sentence from the video in original_sentence.`,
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
        maxTokens: 8192,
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

  async auditVocabularyBatch(
    targets: VocabularyItem[],
    cfg: AIRuntimeConfig,
    opts?: { signal?: AbortSignal; onStage?: (stage: string) => void }
  ): Promise<{
    historyId: string;
    diffs: AIAuditDiffEntry[];
    usageText: string;
    model: string;
  }> {
    if (!targets.length) {
      throw new Error('Không có mục từ nào để kiểm định.');
    }

    // Sub-batches of 8 items keep each request around ~3–5s (<10s Edge Function timeout)
    const BATCH_SIZE = 8;
    const batches: VocabularyItem[][] = [];
    for (let i = 0; i < targets.length; i += BATCH_SIZE) {
      batches.push(targets.slice(i, i + BATCH_SIZE));
    }

    const historyId = uid('aih');
    const inputTitle = `Audit (${targets.length} items)`;
    const inputHash = hashString(targets.map((t) => `${t.id}:${t.revision}`).join('|'));
    let activeModel = this.getModelForProvider(cfg);
    let lastUsageText = '';
    const diffs: AIAuditDiffEntry[] = [];

    const sameList = (a: string[], b: string[]) =>
      a.length === b.length && a.every((v, idx) => v.trim() === (b[idx] || '').trim());

    try {
      for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
        if (opts?.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const sub = batches[bIdx]!;
        opts?.onStage?.(
          batches.length > 1
            ? `Đang kiểm định lô ${bIdx + 1}/${batches.length} (${diffs.length}/${targets.length})...`
            : `Đang kiểm định ${sub.length} mục từ bằng AI...`
        );

        const compactPayload = sub.map((item) => ({
          id: item.id,
          term: item.term,
          pos: item.pos,
          expression_type:
            item.expression_type ??
            inferExpressionType({
              term: item.term,
              pos: item.pos,
              item_type: item.item_type,
            }),
          ipa: item.ipa,
          meanings_vi: item.meanings_vi,
          definition_en: item.definition_en,
          collocations: item.collocations,
          antonyms: item.antonyms,
          original_sentence: item.original_sentence || null,
        }));

        const userPrompt = PROMPTS.vocabAudit.buildUser(compactPayload);
        let chunkItems: AIVocabularyItemOutput[] = [];

        try {
          const res = await this.callSingleChunk({
            taskType: 'vocab_audit',
            systemPrompt: PROMPTS.vocabAudit.systemPrompt,
            userPrompt,
            cacheInputKey: `audit::${inputHash}::${bIdx}`,
            promptVersion: PROMPTS.vocabAudit.version,
            cfg,
            modelOverride: activeModel,
            skipCache: true,
            temperature: 0.2,
            signal: opts?.signal,
          });
          if (res.modelUsed && res.modelUsed !== activeModel) {
            activeModel = res.modelUsed;
          }
          lastUsageText = res.usageText;
          chunkItems = res.items;
        } catch (err) {
          const isAbort =
            (err instanceof DOMException && err.name === 'AbortError') ||
            (err instanceof Error && err.name === 'AbortError');
          if (isAbort) throw err;

          const canRetryLite =
            (cfg.provider === 'pool_gemini' || cfg.provider === 'private_gemini') &&
            activeModel !== 'gemini-3.5-flash-lite';
          if (canRetryLite) {
            activeModel = 'gemini-3.5-flash-lite';
            const retryRes = await this.callSingleChunk({
              taskType: 'vocab_audit',
              systemPrompt: PROMPTS.vocabAudit.systemPrompt,
              userPrompt,
              cacheInputKey: `audit::${inputHash}::${bIdx}::lite`,
              promptVersion: PROMPTS.vocabAudit.version,
              cfg,
              modelOverride: activeModel,
              skipCache: true,
              temperature: 0.2,
              signal: opts?.signal,
            });
            lastUsageText = retryRes.usageText;
            chunkItems = retryRes.items;
          } else if (diffs.length === 0 && bIdx === batches.length - 1) {
            throw err;
          }
        }

        const byId = new Map<string, AIVocabularyItemOutput>();
        for (const out of chunkItems) {
          if (out.id) byId.set(out.id, out);
        }

        for (let idx = 0; idx < sub.length; idx += 1) {
          const orig = sub[idx]!;
          const out =
            byId.get(orig.id) ??
            chunkItems.find((c) => normalizeAnswer(c.term) === normalizeAnswer(orig.term)) ??
            (chunkItems.length === sub.length ? chunkItems[idx] : undefined);
          if (!out) continue;

          const origExpr =
            orig.expression_type ??
            inferExpressionType({
              term: orig.term,
              pos: orig.pos,
              item_type: orig.item_type,
            });

          const propTerm = out.term.trim() || orig.term;
          const propPos = out.pos.trim() || orig.pos;
          const propExpr = inferExpressionType({
            term: propTerm,
            pos: propPos,
            item_type: propTerm.includes(' ') ? 'phrase' : 'word',
            explicit: out.expression_type,
          });
          const propIpa = out.ipa.trim() || orig.ipa;
          const propMeanings = out.meanings_vi.length ? out.meanings_vi : orig.meanings_vi;
          const propDef = out.definition_en.trim() || orig.definition_en;
          const propCollocations = out.collocations.filter(
            (c) => !hasTautologicalRootRepetition(c)
          );
          const propAntonyms = out.antonyms.filter((a) => !isAwkwardAntonym(a));
          const propUsageNote = (out.usage_note ?? orig.usage_note ?? '').trim();
          const propAccepted = Array.from(
            new Set([
              propTerm,
              orig.term,
              ...(orig.accepted_answers || []),
              ...(out.accepted_answers || []),
            ].map((x) => x.trim()).filter(Boolean))
          );

          const changed =
            propTerm !== orig.term ||
            propPos.toLowerCase() !== orig.pos.toLowerCase() ||
            propExpr !== origExpr ||
            propIpa !== orig.ipa ||
            !sameList(propMeanings, orig.meanings_vi) ||
            propDef !== orig.definition_en ||
            !sameList(propCollocations, orig.collocations) ||
            !sameList(propAntonyms, orig.antonyms) ||
            propUsageNote !== (orig.usage_note || '').trim();

          diffs.push({
            id: orig.id,
            original: {
              term: orig.term,
              pos: orig.pos,
              expression_type: origExpr,
              ipa: orig.ipa,
              meanings_vi: orig.meanings_vi,
              definition_en: orig.definition_en,
              synonyms: orig.synonyms,
              antonyms: orig.antonyms,
              collocations: orig.collocations,
              usage_note: orig.usage_note || '',
            },
            proposed: {
              term: propTerm,
              pos: propPos,
              expression_type: propExpr,
              ipa: propIpa,
              meanings_vi: propMeanings,
              definition_en: propDef,
              accepted_answers: propAccepted,
              synonyms: out.synonyms.length ? out.synonyms : orig.synonyms,
              antonyms: propAntonyms,
              collocations: propCollocations,
              usage_note: propUsageNote,
            },
            changed,
            issuesFixed: out.reasons || [],
            selected: true,
          });
        }
      }

      await this.historyRepo.add({
        id: historyId,
        task_type: 'vocab_audit',
        input_title: inputTitle,
        input_hash: inputHash,
        provider: cfg.provider,
        model: activeModel,
        prompt_version: PROMPTS.vocabAudit.version,
        status: 'success',
        generated_count: diffs.length,
        saved_count: 0,
        created_at: new Date().toISOString(),
      });

      return {
        historyId,
        diffs,
        usageText: batches.length > 1 ? `${lastUsageText} · ${batches.length} lô` : lastUsageText,
        model: activeModel,
      };
    } catch (err) {
      const cancelled =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      await this.historyRepo.add({
        id: historyId,
        task_type: 'vocab_audit',
        input_title: inputTitle,
        input_hash: inputHash,
        provider: cfg.provider,
        model: activeModel,
        prompt_version: PROMPTS.vocabAudit.version,
        status: cancelled ? 'cancelled' : 'error',
        generated_count: 0,
        saved_count: 0,
        error_message: cancelled ? 'Cancelled' : getErrorMessage(err),
        created_at: new Date().toISOString(),
      });
      throw err;
    }
  }

  async markHistorySaved(historyId: string, savedCount: number): Promise<void> {
    await this.historyRepo.updateSavedCount(historyId, savedCount);
  }
}

export const aiService = new AIService();
