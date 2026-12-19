import { describe, expect, it } from 'vitest';
import { parseAndValidateAIJson, runSemanticValidation } from '@/core/schemas/ai-output.schema';
import { getDefaultSystemPrompt, resolveSystemPrompt } from '@/infrastructure/ai/prompts';
import { AIRequestCache } from '@/infrastructure/ai/AIRequestCache';

describe('AI output schema & semantic validation', () => {
  it('strips markdown fences, validates valid items, and drops invalid entries', () => {
    const raw = `\`\`\`json
{
  "items": [
    {
      "term": "alleviate",
      "item_type": "word",
      "pos": "verb",
      "ipa": "/əˈliːvieɪt/",
      "meanings_vi": ["làm giảm nhẹ", "làm giảm nhẹ"],
      "definition_en": "To make pain or suffering less severe.",
      "collocations": ["alleviate poverty"],
      "examples": [{"en": "Aid can help alleviate poverty.", "vi": "Viện trợ giúp giảm nghèo.", "blank": "alleviate"}],
      "difficulty": 4
    },
    {
      "term": "",
      "meanings_vi": ["invalid"]
    }
  ]
}
\`\`\``;
    const res = parseAndValidateAIJson(raw);
    expect(res.items).toHaveLength(1);
    expect(res.droppedCount).toBe(1);
    expect(res.items[0]!.meanings_vi).toEqual(['làm giảm nhẹ']);
    expect(runSemanticValidation(res.items[0]!)).toHaveLength(0);
  });

  it('flags semantic issues (missing slashes in IPA, blank not inside example)', () => {
    const warnings = runSemanticValidation({
      term: 'mitigate',
      pos: 'verb',
      ipa: 'mitigate',
      meanings_vi: [],
      definition_en: '',
      accepted_answers: ['m'],
      synonyms: [],
      antonyms: [],
      collocations: [],
      examples: [{ en: 'The policy improved growth.', vi: '', blank: 'mitigate' }],
      tags: [],
      difficulty: 3,
    });
    expect(warnings.some((w) => w.includes('Thiếu nghĩa'))).toBe(true);
    expect(warnings.some((w) => w.includes('IPA'))).toBe(true);
    expect(warnings.some((w) => w.includes('blank'))).toBe(true);
    expect(warnings.some((w) => w.includes('accepted_answers'))).toBe(true);
  });

  it('resolves custom system prompts and isolates cache keys per system prompt', () => {
    expect(resolveSystemPrompt('quick_enrichment', {})).toBe(getDefaultSystemPrompt('quick_enrichment'));
    expect(resolveSystemPrompt('quick_enrichment', { quick_enrichment: '  Custom IELTS prompt  ' })).toBe('Custom IELTS prompt');

    const cache = new AIRequestCache();
    const k1 = cache.buildKey({
      provider: 'pool_gemini',
      model: 'gemini-3.8-flash',
      taskType: 'quick_enrichment',
      promptVersion: '2.0.0',
      schemaVersion: '2.0',
      input: 'mitigate',
      systemPromptHash: 'aaa',
    });
    const k2 = cache.buildKey({
      provider: 'pool_gemini',
      model: 'gemini-3.8-flash',
      taskType: 'quick_enrichment',
      promptVersion: '2.0.0',
      schemaVersion: '2.0',
      input: 'mitigate',
      systemPromptHash: 'bbb',
    });
    expect(k1).not.toBe(k2);
  });
});
