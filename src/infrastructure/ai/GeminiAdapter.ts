import type { ZodType } from 'zod';
import type { AIHealthStatus, AIRequest, AIResult } from '@/core/domain/ai';
import { APP_CONFIG } from '@/app/app-config';
import { cleanApiKey, formatAIUsage, type AIProvider } from './AIProvider';
import { redactSecrets } from '@/core/utils/errors';

export class GeminiAdapter implements AIProvider {
  readonly type = 'private_gemini' as const;

  constructor(
    private readonly rawApiKey: string,
    readonly model: string = APP_CONFIG.geminiDefaultModel
  ) {}

  private async fetchEndpoint(
    endpoint: 'ai_studio' | 'vertex_express',
    apiKey: string,
    request: AIRequest
  ): Promise<{ text: string; usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number } }> {
    const modelId = request.model || this.model;
    const url =
      endpoint === 'vertex_express'
        ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelId)}:generateContent`
        : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;

    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      request.youtubeUrl
        ? APP_CONFIG.aiLimits.requestVideoTimeoutMs
        : APP_CONFIG.aiLimits.requestTimeoutMs
    );
    if (request.signal) {
      request.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    try {
      const userParts: Record<string, unknown>[] = [];
      if (request.youtubeUrl) {
        userParts.push({
          fileData: {
            mimeType: 'video/*',
            fileUri: request.youtubeUrl,
          },
        });
      }
      userParts.push({ text: request.userPrompt });

      const payload: Record<string, unknown> = {
        systemInstruction: { parts: [{ text: request.systemPrompt }] },
        contents: [{ role: 'user', parts: userParts }],
        generationConfig: {
          temperature: request.temperature ?? 0.3,
          maxOutputTokens: request.maxTokens ?? 4000,
          ...(request.jsonMode === false ? {} : { responseMimeType: 'application/json' }),
        },
      };

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let detail = errText;
        try {
          const parsedErr = JSON.parse(errText) as { error?: { message?: string } };
          detail = parsedErr.error?.message || errText;
        } catch {
          // keep text
        }
        const err = new Error(`Gemini lỗi (${res.status}): ${redactSecrets(detail).slice(0, 180)}`) as Error & {
          httpStatus?: number;
        };
        err.httpStatus = res.status;
        throw err;
      }

      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
      };
      const parts = data.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p.text || '').join('').trim();
      const um = data.usageMetadata;
      return {
        text,
        usage: um
          ? {
              inputTokens: um.promptTokenCount,
              outputTokens: um.candidatesTokenCount,
              totalTokens: um.totalTokenCount,
            }
          : undefined,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async generate<T>(request: AIRequest, schema: ZodType<T>): Promise<AIResult<T>> {
    const apiKey = cleanApiKey(this.rawApiKey);
    if (!apiKey) {
      throw new Error('Chưa nhập Gemini API Key (chỉ lưu tạm trong phiên hiện tại).');
    }

    let rawResult: Awaited<ReturnType<typeof this.fetchEndpoint>>;
    try {
      rawResult = await this.fetchEndpoint('ai_studio', apiKey, request);
    } catch (err) {
      const status = (err as { httpStatus?: number }).httpStatus;
      if (apiKey.startsWith('AQ.') && (status === 401 || status === 403)) {
        rawResult = await this.fetchEndpoint('vertex_express', apiKey, request);
      } else {
        throw err;
      }
    }

    const modelUsed = request.model || this.model;
    const usageText = formatAIUsage(rawResult.usage, `Gemini riêng · ${modelUsed}`);

    if (request.rawText) {
      return {
        data: schema.parse(rawResult.text),
        rawText: rawResult.text,
        provider: this.type,
        model: modelUsed,
        usage: rawResult.usage,
        usageText,
        fromCache: false,
      };
    }

    return {
      data: schema.parse(rawResult.text),
      rawText: rawResult.text,
      provider: this.type,
      model: modelUsed,
      usage: rawResult.usage,
      usageText,
      fromCache: false,
    };
  }

  async healthCheck(): Promise<AIHealthStatus> {
    const started = performance.now();
    try {
      const apiKey = cleanApiKey(this.rawApiKey);
      if (!apiKey) {
        return { ok: false, provider: this.type, model: this.model, latencyMs: 0, message: 'Chưa có key.' };
      }
      await this.fetchEndpoint('ai_studio', apiKey, {
        taskType: 'health_check',
        systemPrompt: 'Return JSON only.',
        userPrompt: 'Return {"ok":true}',
        promptVersion: '1',
        schemaVersion: '1',
        rawText: true,
        temperature: 0,
        maxTokens: 16,
      });
      return {
        ok: true,
        provider: this.type,
        model: this.model,
        latencyMs: Math.round(performance.now() - started),
        message: 'Kết nối Gemini thành công.',
      };
    } catch (err) {
      return {
        ok: false,
        provider: this.type,
        model: this.model,
        latencyMs: Math.round(performance.now() - started),
        message: err instanceof Error ? redactSecrets(err.message) : 'Lỗi kết nối Gemini.',
      };
    }
  }
}
