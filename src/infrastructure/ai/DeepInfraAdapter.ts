import type { ZodType } from 'zod';
import type { AIHealthStatus, AIRequest, AIResult } from '@/core/domain/ai';
import { APP_CONFIG } from '@/app/app-config';
import { cleanApiKey, formatAIUsage, type AIProvider } from './AIProvider';
import { redactSecrets } from '@/core/utils/errors';

export class DeepInfraAdapter implements AIProvider {
  readonly type = 'private_deepinfra' as const;

  constructor(
    private readonly rawApiKey: string,
    readonly model: string = APP_CONFIG.deepInfraDefaultModel
  ) {}

  private async requestRaw(request: AIRequest) {
    const apiKey = cleanApiKey(this.rawApiKey);
    if (!apiKey) {
      throw new Error('Chưa nhập DeepInfra API Key (chỉ lưu tạm trong phiên hiện tại).');
    }

    const modelId = request.model || this.model;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), APP_CONFIG.aiLimits.requestTimeoutMs);
    if (request.signal) {
      request.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    try {
      const res = await fetch(APP_CONFIG.deepInfraUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          messages: [
            { role: 'system', content: request.systemPrompt },
            { role: 'user', content: request.userPrompt },
          ],
          temperature: request.temperature ?? 0.3,
          max_tokens: request.maxTokens ?? 8192,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        if (res.status === 401) throw new Error('DeepInfra lỗi 401: API Key không hợp lệ hoặc hết hạn.');
        if (res.status === 403) throw new Error('DeepInfra lỗi 403: Không có quyền truy cập model đã chọn.');
        if (res.status === 429) throw new Error('DeepInfra lỗi 429: Vượt giới hạn request.');
        const errText = await res.text().catch(() => '');
        throw new Error(`DeepInfra lỗi (${res.status}): ${redactSecrets(errText).slice(0, 180)}`);
      }

      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; estimated_cost?: number };
      };
      const text = data.choices?.[0]?.message?.content || '';
      const u = data.usage;
      return {
        text,
        model: modelId,
        usage: u
          ? {
              inputTokens: u.prompt_tokens,
              outputTokens: u.completion_tokens,
              totalTokens: u.total_tokens,
              estimatedCost: u.estimated_cost,
            }
          : undefined,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async generate<T>(request: AIRequest, schema: ZodType<T>): Promise<AIResult<T>> {
    const raw = await this.requestRaw(request);
    return {
      data: schema.parse(raw.text),
      rawText: raw.text,
      provider: this.type,
      model: raw.model,
      usage: raw.usage,
      usageText: formatAIUsage(raw.usage, `DeepInfra · ${raw.model}`),
      fromCache: false,
    };
  }

  async healthCheck(): Promise<AIHealthStatus> {
    const started = performance.now();
    try {
      await this.requestRaw({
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
        message: 'Kết nối DeepInfra thành công.',
      };
    } catch (err) {
      return {
        ok: false,
        provider: this.type,
        model: this.model,
        latencyMs: Math.round(performance.now() - started),
        message: err instanceof Error ? redactSecrets(err.message) : 'Lỗi kết nối DeepInfra.',
      };
    }
  }
}
