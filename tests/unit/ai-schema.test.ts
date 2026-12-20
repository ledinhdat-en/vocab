import { describe, expect, it } from 'vitest';
import {
  parseAndValidateAIJson,
  runSemanticValidation,
} from '@/core/schemas/ai-output.schema';
import { getDefaultSystemPrompt, resolveSystemPrompt } from '@/infrastructure/ai/prompts';
import { AIRequestCache } from '@/infrastructure/ai/AIRequestCache';
import { cleanExplanationText, splitTextIntoSmartChunks } from '@/infrastructure/ai/AIService';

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
      original_sentence: '',
      tags: [],
      difficulty: 3,
    });
    expect(warnings.some((w) => w.includes('Thiếu nghĩa'))).toBe(true);
    expect(warnings.some((w) => w.includes('IPA'))).toBe(true);
    expect(warnings.some((w) => w.includes('blank'))).toBe(true);
    expect(warnings.some((w) => w.includes('accepted_answers'))).toBe(true);
  });

  it('locks JSON contract onto custom vocab prompts and isolates cache keys per system prompt', () => {
    expect(resolveSystemPrompt('explain_word', {})).toBe(getDefaultSystemPrompt('explain_word'));
    expect(resolveSystemPrompt('explain_word', { explain_word: '  Custom coach prompt  ' })).toBe(
      'Custom coach prompt'
    );

    // Custom vocabulary instructions never lose the immutable JSON & 14-topic contract
    const resolvedJson = resolveSystemPrompt('word_list_generation', {
      word_list_generation: 'Ưu tiên nghĩa kinh tế C1-C2.',
    });
    expect(resolvedJson).toContain('Ưu tiên nghĩa kinh tế C1-C2.');
    expect(resolvedJson).toContain('"items":[');
    expect(resolvedJson).toContain('original_sentence');

    const cache = new AIRequestCache();
    const k1 = cache.buildKey({
      provider: 'pool_gemini',
      model: 'gemini-3.8-flash',
      taskType: 'word_list_generation',
      promptVersion: '2.1.0',
      schemaVersion: '2.0',
      input: 'mitigate',
      systemPromptHash: 'aaa',
    });
    const k2 = cache.buildKey({
      provider: 'pool_gemini',
      model: 'gemini-3.8-flash',
      taskType: 'word_list_generation',
      promptVersion: '2.1.0',
      schemaVersion: '2.0',
      input: 'mitigate',
      systemPromptHash: 'bbb',
    });
    expect(k1).not.toBe(k2);
  });

  it('unwraps accidental JSON wrappers on plain-text explanation outputs', () => {
    expect(cleanExplanationText('{"explanation":"Giải thích ngắn gọn dễ hiểu."}')).toBe(
      'Giải thích ngắn gọn dễ hiểu.'
    );
    expect(
      cleanExplanationText('```json\n{"nuance":"Sắc thái trang trọng.","mistakes":"Hay nhầm giới từ."}\n```')
    ).toBe('Sắc thái trang trọng.\n\nHay nhầm giới từ.');
    expect(cleanExplanationText('Văn bản thuần tiếng Việt.')).toBe('Văn bản thuần tiếng Việt.');
  });

  it('coerces null fields, collocation item_types, and salvages truncated JSON streams', () => {
    const truncated = `{"items":[
      {"term":"bear the brunt of","item_type":"collocation","pos":null,"ipa":null,"meanings_vi":"gánh chịu hậu quả nặng nề","definition_en":null,"examples":["Low-income areas bear the brunt of heatwaves."],"original_sentence":null,"difficulty":"4"},
      {"term":"stark contrast","type":"idiom","meanings_vi":["sự tương phản rõ rệt"],"difficulty":9},
      {"term":"cut_off_item","meanings_vi":["dở dang`;

    const res = parseAndValidateAIJson(truncated);
    expect(res.items).toHaveLength(2);
    expect(res.items[0]!.term).toBe('bear the brunt of');
    expect(res.items[0]!.item_type).toBe('phrase');
    expect(res.items[0]!.difficulty).toBe(4);
    expect(res.items[0]!.meanings_vi).toEqual(['gánh chịu hậu quả nặng nề']);
    expect(res.items[1]!.item_type).toBe('phrase');
    expect(res.items[1]!.difficulty).toBe(5);
  });

  it('splits multi-paragraph IELTS passages into balanced chunks and strips legacy 8-18 cap', () => {
    const p1 = 'Urban sprawl alters microclimates across major metropolitan regions. '.repeat(12);
    const p2 = 'Retrofitting commercial districts with permeable pavements mitigates runoff. '.repeat(12);
    const p3 = 'Policymakers must introduce targeted fiscal incentives and streamline codes. '.repeat(12);
    const passage = `${p1}\n\n${p2}\n\n${p3}`;

    const chunks = splitTextIntoSmartChunks(passage, 'deep');
    expect(chunks.length).toBe(3);
    expect(chunks.every((c) => c.length > 200)).toBe(true);

    const legacyCleaned = resolveSystemPrompt('passage_extraction', {
      passage_extraction: 'Extract 8-18 academic words.\nReturn ONLY valid JSON {"items":[]}',
    });
    expect(legacyCleaned).not.toContain('Extract 8-18');
  });
});
