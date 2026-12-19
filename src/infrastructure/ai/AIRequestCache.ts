import { hashString } from '@/core/utils/normalize';
import { APP_CONFIG } from '@/app/app-config';

export class AIRequestCache {
  private readonly store = new Map<string, { value: unknown; expiresAt: number }>();

  constructor(
    private readonly maxEntries = APP_CONFIG.aiLimits.cacheMaxEntries,
    private readonly ttlMs = 30 * 60 * 1000
  ) {}

  buildKey(parts: {
    provider: string;
    model: string;
    taskType: string;
    promptVersion: string;
    schemaVersion: string;
    input: string;
    systemPromptHash?: string;
    userScope?: string;
  }): string {
    const scope = parts.userScope || 'anon';
    const inputHash = hashString(parts.input.trim().toLowerCase());
    const sysHash = parts.systemPromptHash || 'default';
    return `${scope}::${parts.provider}::${parts.model}::${parts.taskType}::${parts.promptVersion}::${sysHash}::${parts.schemaVersion}::${inputHash}`;
  }

  get<T>(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) this.store.delete(oldestKey);
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  clear(): void {
    this.store.clear();
  }
}
