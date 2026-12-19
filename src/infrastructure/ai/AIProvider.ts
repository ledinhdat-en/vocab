import type { ZodType } from 'zod';
import type { AIHealthStatus, AIRequest, AIResult } from '@/core/domain/ai';
import type { AIProviderType } from '@/core/domain/settings';

export interface AIProvider {
  readonly type: AIProviderType;
  readonly model: string;
  generate<T>(request: AIRequest, schema: ZodType<T>): Promise<AIResult<T>>;
  healthCheck(): Promise<AIHealthStatus>;
}

export function cleanApiKey(rawKey: string): string {
  return String(rawKey || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

export function formatAIUsage(
  usage: { inputTokens?: number; outputTokens?: number; totalTokens?: number; estimatedCost?: number } | undefined,
  label: string
): string {
  const parts = [label];
  if (typeof usage?.totalTokens === 'number') {
    parts.push(`${usage.totalTokens} tokens`);
  }
  if (typeof usage?.estimatedCost === 'number') {
    parts.push(`$${usage.estimatedCost.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')}`);
  }
  return parts.join(' · ');
}
