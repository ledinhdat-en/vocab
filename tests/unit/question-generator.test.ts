import { describe, expect, it } from 'vitest';
import { STARTER_ITEMS } from '@/core/data/starter-pack';
import { QuestionGenerator } from '@/features/practice/QuestionGenerator';
import { createPracticeSession, evaluateTextAnswer } from '@/features/practice/PracticeEngine';

describe('QuestionGenerator & PracticeEngine', () => {
  const item = STARTER_ITEMS[0]!; // mitigate

  it('generates all 6 exercise formats with valid prompts', () => {
    const mc = QuestionGenerator.generate(item.id, 'multiple_choice', STARTER_ITEMS, () => 0.4)!;
    expect(mc.options).toHaveLength(4);
    expect(mc.options?.filter((o) => o.isCorrect)).toHaveLength(1);

    const ar = QuestionGenerator.generate(item.id, 'active_recall', STARTER_ITEMS)!;
    expect(ar.promptTitle).toContain('giảm nhẹ');
    expect(evaluateTextAnswer(ar, 'Mitigate!')).toBe(true);
    expect(evaluateTextAnswer(ar, 'wrong')).toBe(false);

    const lis = QuestionGenerator.generate(item.id, 'listening', STARTER_ITEMS)!;
    expect(lis.promptTitle).toBe('Nghe và gõ lại từ');

    const ml = QuestionGenerator.generate(item.id, 'missing_letters', STARTER_ITEMS)!;
    expect(ml.promptTitle.startsWith('m')).toBe(true);
    expect(ml.promptTitle).toContain('_');

    const ctx = QuestionGenerator.generate(item.id, 'context', STARTER_ITEMS)!;
    expect(ctx.promptTitle).toContain('________');
    expect(ctx.promptTitle.toLowerCase()).not.toContain('mitigate');

    const col = QuestionGenerator.generate(item.id, 'collocation', STARTER_ITEMS, () => 0.3)!;
    expect(col.options).toHaveLength(4);
    expect(col.options?.filter((o) => o.isCorrect)).toHaveLength(1);
  });

  it('creates valid practice sessions with bounded length', () => {
    const session = createPracticeSession({
      items: STARTER_ITEMS,
      progressMap: {},
      limit: 5,
    });
    expect(session).not.toBeNull();
    expect(session!.queue).toHaveLength(5);
    expect(session!.status).toBe('active');
    expect(session!.completed).toBe(false);
  });
});
