import { MODES_META, type PracticeMode } from '@/core/domain/practice';

export interface PracticeKeyHandlerOptions {
  phase: 'idle' | 'answering' | 'feedback';
  mode: PracticeMode;
  /** Override choice detection when a normally-input mode is rendered as 4-option choice. */
  isChoice?: boolean;
  modalOpen: boolean;
  onChoice: (index: number) => void;
  onSubmitText: () => void;
  onNext: () => void;
  onSpeak: (slow: boolean) => void;
  onExit: () => void;
}

/**
 * Keyboard shortcut rules (PRD §8.3):
 * - Respects Vietnamese IME (isComposing / keyCode 229)
 * - Blocks shortcuts when any modal/dialog is open
 * - Blocks 1-4 when typing inside INPUT / TEXTAREA / SELECT
 * - Blocks repeated Enter (e.repeat)
 * - Blocks choice selection during feedback phase
 */
export function handlePracticeKeyDown(e: KeyboardEvent, opts: PracticeKeyHandlerOptions): void {
  if (e.defaultPrevented) return;
  if (e.isComposing || e.keyCode === 229) return;
  if (opts.modalOpen) return;
  if (opts.phase === 'idle') return;

  // Allow Ctrl/Cmd+K command palette to bubble
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') return;

  const target = e.target as HTMLElement | null;
  const tag = target?.tagName || '';
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);

  if (e.key === 'Escape') {
    e.preventDefault();
    opts.onExit();
    return;
  }

  if (e.code === 'Space' && (!isTyping || opts.phase === 'feedback')) {
    e.preventDefault();
    opts.onSpeak(e.shiftKey);
    return;
  }

  if (e.key === 'Enter' && e.repeat) {
    e.preventDefault();
    return;
  }

  const isChoice = opts.isChoice ?? MODES_META[opts.mode].type === 'choice';

  if (opts.phase === 'answering') {
    if (isChoice && !isTyping && ['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault();
      opts.onChoice(Number(e.key) - 1);
      return;
    }
    if (!isChoice && e.key === 'Enter') {
      e.preventDefault();
      opts.onSubmitText();
    }
  } else if (opts.phase === 'feedback' && e.key === 'Enter') {
    e.preventDefault();
    opts.onNext();
  }
}
