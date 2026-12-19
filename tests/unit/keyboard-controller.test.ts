import { describe, expect, it, vi } from 'vitest';
import { handlePracticeKeyDown } from '@/features/practice/KeyboardController';

function makeEvent(overrides: Partial<KeyboardEvent> & { key: string; defaultPrevented?: boolean }) {
  const preventDefault = vi.fn();
  return {
    key: overrides.key,
    code: overrides.code || '',
    repeat: overrides.repeat || false,
    isComposing: overrides.isComposing || false,
    keyCode: overrides.keyCode || 0,
    shiftKey: overrides.shiftKey || false,
    ctrlKey: overrides.ctrlKey || false,
    metaKey: overrides.metaKey || false,
    defaultPrevented: overrides.defaultPrevented || false,
    target: overrides.target || null,
    preventDefault,
  } as unknown as KeyboardEvent;
}

describe('KeyboardController', () => {
  it('ignores already-prevented, repeated, or IME-composing Enter events', () => {
    const onSubmitText = vi.fn();
    const base = {
      phase: 'answering' as const,
      mode: 'active_recall' as const,
      modalOpen: false,
      onChoice: vi.fn(),
      onSubmitText,
      onNext: vi.fn(),
      onSpeak: vi.fn(),
      onExit: vi.fn(),
    };

    handlePracticeKeyDown(makeEvent({ key: 'Enter', defaultPrevented: true }), base);
    handlePracticeKeyDown(makeEvent({ key: 'Enter', repeat: true }), base);
    handlePracticeKeyDown(makeEvent({ key: 'Enter', isComposing: true }), base);
    expect(onSubmitText).not.toHaveBeenCalled();

    const okEvent = makeEvent({ key: 'Enter' });
    handlePracticeKeyDown(okEvent, base);
    expect(onSubmitText).toHaveBeenCalledTimes(1);
    expect(okEvent.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('calls onNext once on Enter during feedback phase', () => {
    const onNext = vi.fn();
    handlePracticeKeyDown(makeEvent({ key: 'Enter' }), {
      phase: 'feedback',
      mode: 'multiple_choice',
      modalOpen: false,
      onChoice: vi.fn(),
      onSubmitText: vi.fn(),
      onNext,
      onSpeak: vi.fn(),
      onExit: vi.fn(),
    });
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});
