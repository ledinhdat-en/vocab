import type { ZodType } from 'zod';
import type { AIHealthStatus, AIRequest, AIResult } from '@/core/domain/ai';
import { APP_CONFIG } from '@/app/app-config';
import { getSupabaseClient } from '@/infrastructure/database/remote/supabase';
import { cleanApiKey, type AIProvider } from './AIProvider';
import { redactSecrets } from '@/core/utils/errors';

let globalLastPoolCallAt = 0;

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class EdgeFunctionPoolAdapter implements AIProvider {
  readonly type = 'pool_gemini' as const;
  private inFlight = false;

  constructor(readonly model: string = APP_CONFIG.geminiDefaultModel) {}

  private async callEdgeFunction(
    payload: Record<string, unknown>,
    signal?: AbortSignal,
    timeoutMs: number = APP_CONFIG.aiLimits.requestTimeoutMs
  ) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      apikey: APP_CONFIG.supabasePublishableKey,
    };

    const client = getSupabaseClient();
    if (client) {
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        throw new Error('Vui lòng đăng nhập trong Settings → Account để sử dụng Pool Gemini.');
      }
      headers.Authorization = `Bearer ${token}`;
    } else {
      throw new Error('Supabase chưa được cấu hình.');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    if (signal) {
      signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    try {
      const res = await fetch(APP_CONFIG.geminiPoolUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        text?: string;
        model?: string;
        message?: string;
        error?: string;
      } | null;

      if (!res.ok || !data || data.ok === false) {
        const msg = data?.error || `Pool Gemini tạm không khả dụng (HTTP ${res.status}).`;
        const err = new Error(redactSecrets(msg)) as Error & { httpStatus?: number };
        err.httpStatus = res.status;
        throw err;
      }
      return data;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async generate<T>(request: AIRequest, schema: ZodType<T>): Promise<AIResult<T>> {
    if (this.inFlight) {
      throw new Error('Đang có một yêu cầu AI khác đang chạy. Vui lòng chờ hoàn tất.');
    }
    const now = Date.now();
    const minGapMs = 900;
    const gap = now - globalLastPoolCallAt;
    if (globalLastPoolCallAt > 0 && gap < minGapMs) {
      await sleepWithAbort(minGapMs - gap, request.signal);
    }

    this.inFlight = true;
    globalLastPoolCallAt = Date.now();
    try {
      const data = await this.callEdgeFunction(
        {
          action: 'generate',
          task_type: request.taskType,
          system: request.systemPrompt,
          prompt: request.userPrompt,
          model: request.model || this.model,
          json_mode: request.jsonMode !== false,
          ...(request.youtubeUrl ? { youtube_url: request.youtubeUrl } : {}),
        },
        request.signal,
        request.youtubeUrl
          ? APP_CONFIG.aiLimits.requestVideoTimeoutMs
          : APP_CONFIG.aiLimits.requestTimeoutMs
      );

      const text = String(data.text || '').trim();
      const modelUsed = data.model || request.model || this.model;
      return {
        data: schema.parse(text),
        rawText: text,
        provider: this.type,
        model: modelUsed,
        usageText: `Pool chung · ${modelUsed}`,
        fromCache: false,
      };
    } finally {
      this.inFlight = false;
    }
  }

  async healthCheck(): Promise<AIHealthStatus> {
    const started = performance.now();
    try {
      const data = await this.callEdgeFunction({
        action: 'generate',
        system: 'Return valid JSON only.',
        prompt: 'Return {"ok":true}',
        model: this.model,
        json_mode: true,
      });
      return {
        ok: true,
        provider: this.type,
        model: data.model || this.model,
        latencyMs: Math.round(performance.now() - started),
        message: 'Kết nối Pool Gemini thành công.',
      };
    } catch (err) {
      return {
        ok: false,
        provider: this.type,
        model: this.model,
        latencyMs: Math.round(performance.now() - started),
        message: err instanceof Error ? redactSecrets(err.message) : 'Pool Gemini tạm bận.',
      };
    }
  }

  async donateKey(rawKey: string, donorName = 'anonymous'): Promise<{ masked: string; message: string }> {
    const clean = cleanApiKey(rawKey);
    if (clean.length < 20) {
      throw new Error('API key Gemini không hợp lệ (quá ngắn).');
    }
    const data = await this.callEdgeFunction({
      action: 'donate',
      api_key: clean,
      donor_name: donorName.trim() || 'anonymous',
    });
    const masked = clean.length <= 12 ? '••••••' : `${clean.slice(0, 4)}•••${clean.slice(-4)}`;
    return {
      masked,
      message: data.message || `Cảm ơn bạn! Đã gửi key ${masked} vào Pool chung.`,
    };
  }
}
