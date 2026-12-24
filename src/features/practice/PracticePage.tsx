import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Volume2,
  Play,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Clock,
  SlidersHorizontal,
  History,
  AlertTriangle,
  Sparkles,
  Keyboard,
  X,
  ArrowRight,
  Trash2,
} from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { EmptyState } from '@/components/common/States';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useAppStore } from '@/stores/app.store';
import { usePracticeStore } from '@/stores/practice.store';
import { useUIStore } from '@/stores/ui.store';
import { LearningEngine } from './LearningEngine';
import { AudioEngine } from './AudioEngine';
import { handlePracticeKeyDown } from './KeyboardController';
import { MODES_META, PRACTICE_MODES, type PracticeMode } from '@/core/domain/practice';
import type { LearningStatus } from '@/core/domain/progress';
import { formatDateTime, formatTime } from '@/core/utils/date';
import { getItemIdsForSet } from '@/core/services/VocabularyService';
import { aiService } from '@/infrastructure/ai/AIService';
import { getErrorMessage } from '@/core/utils/errors';
import { useI18n } from '@/core/i18n/useI18n';
import { LetterTileInput } from './LetterTileInput';

type HubTab = 'adaptive' | 'due' | 'weak' | 'custom' | 'history';

export function PracticePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as HubTab) || 'adaptive';
  const [tab, setTab] = useState<HubTab>(
    ['adaptive', 'due', 'weak', 'custom', 'history'].includes(initialTab) ? initialTab : 'adaptive'
  );

  const session = usePracticeStore((s) => s.session);
  const phase = usePracticeStore((s) => s.phase);
  const currentQuestion = usePracticeStore((s) => s.currentQuestion);
  const lastResult = usePracticeStore((s) => s.lastResult);
  const remainingSec = usePracticeStore((s) => s.remainingSec);
  const submitChoice = usePracticeStore((s) => s.submitChoice);
  const submitTextInput = usePracticeStore((s) => s.submitTextInput);
  const nextQuestion = usePracticeStore((s) => s.nextQuestion);
  const deleteCurrentWord = usePracticeStore((s) => s.deleteCurrentWord);
  const exitSession = usePracticeStore((s) => s.exitSession);
  const startNew = usePracticeStore((s) => s.startNew);
  const resumeSaved = usePracticeStore((s) => s.resumeSaved);
  const giveUp = usePracticeStore((s) => s.giveUp);

  const items = useAppStore((s) => s.items);
  const sets = useAppStore((s) => s.sets);
  const setLinks = useAppStore((s) => s.setLinks);
  const progressMap = useAppStore((s) => s.progressMap);
  const logs = useAppStore((s) => s.logs);
  const sessions = useAppStore((s) => s.sessions);
  const settings = useAppStore((s) => s.settings);
  const updateSetting = useAppStore((s) => s.updateSetting);
  const getAIRuntimeConfig = useAppStore((s) => s.getAIRuntimeConfig);

  const commandPaletteOpen = useUIStore((s) => s.commandPaletteOpen);
  const quickAddOpen = useUIStore((s) => s.quickAddOpen);
  const detailItemId = useUIStore((s) => s.detailItemId);
  const openWordDetail = useUIStore((s) => s.openWordDetail);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t } = useI18n();

  const [textInput, setTextInput] = useState('');
  const [tilesComplete, setTilesComplete] = useState(false);
  const [inputMethodPref, setInputMethodPref] = useState<'auto' | 'tiles' | 'keyboard'>('auto');
  const [isMobileDevice, setIsMobileDevice] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(max-width: 639px), (pointer: coarse)').matches
      : false
  );
  const [mistakeExplanation, setMistakeExplanation] = useState<string | null>(null);
  const [explainingMistake, setExplainingMistake] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [confirmDeleteWord, setConfirmDeleteWord] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia('(max-width: 639px), (pointer: coarse)');
    const onChange = () => setIsMobileDevice(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  const useTiles =
    inputMethodPref === 'tiles' || (inputMethodPref === 'auto' && isMobileDevice);

  // Custom Practice form state
  const [customLimit, setCustomLimit] = useState(settings.questionsPerSession || 15);
  const [customModes, setCustomModes] = useState<PracticeMode[]>([]);
  const [customStatuses, setCustomStatuses] = useState<LearningStatus[]>([]);
  const [customSetId, setCustomSetId] = useState('');
  const [customDiffMin, setCustomDiffMin] = useState(1);

  useEffect(() => {
    const paramTab = searchParams.get('tab') as HubTab | null;
    if (paramTab && ['adaptive', 'due', 'weak', 'custom', 'history'].includes(paramTab)) {
      setTab(paramTab);
    }
  }, [searchParams]);

  // Reset input & mistake explanation per question
  useEffect(() => {
    setTextInput('');
    setTilesComplete(false);
    setMistakeExplanation(null);
    if (
      phase === 'answering' &&
      currentQuestion &&
      MODES_META[currentQuestion.mode].type === 'input' &&
      !useTiles
    ) {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [currentQuestion?.item.id, currentQuestion?.mode, phase, useTiles]);

  // Global keyboard shortcuts for Zen Practice session
  useEffect(() => {
    if (phase === 'idle' || !currentQuestion) return;
    const onKey = (e: KeyboardEvent) => {
      handlePracticeKeyDown(e, {
        phase,
        mode: currentQuestion.mode,
        isChoice: Boolean(currentQuestion.options && currentQuestion.options.length > 0),
        modalOpen:
          commandPaletteOpen || quickAddOpen || Boolean(detailItemId) || confirmDeleteWord,
        onChoice: (idx) => submitChoice(idx),
        onSubmitText: () => {
          if (useTiles && !tilesComplete) return;
          submitTextInput(textInput);
        },
        onNext: () => nextQuestion(),
        onSpeak: (slow) => AudioEngine.speak(currentQuestion.item.term, slow, settings.speechRate),
        onExit: () => exitSession(),
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    phase,
    currentQuestion,
    commandPaletteOpen,
    quickAddOpen,
    detailItemId,
    confirmDeleteWord,
    textInput,
    useTiles,
    tilesComplete,
    submitChoice,
    submitTextInput,
    nextQuestion,
    exitSession,
    settings.speechRate,
  ]);

  const dueItems = useMemo(() => LearningEngine.getDueItems(items, progressMap), [items, progressMap]);
  const poolStats = useMemo(
    () => LearningEngine.getLearningPoolStats(items, progressMap, settings.activeLearningCap),
    [items, progressMap, settings.activeLearningCap]
  );
  const weakWords = useMemo(
    () => LearningEngine.getWeakWords(items, progressMap, logs),
    [items, progressMap, logs]
  );
  const activeSaved = useMemo(
    () => sessions.find((s) => s.status === 'active' && !s.completed && s.index < s.queue.length),
    [sessions]
  );

  // ==================== ZEN COMPLETED SCREEN ====================
  if (session?.completed && phase === 'idle' && session.total_questions > 0) {
    const total = session.correct + session.wrong;
    const acc = total ? Math.round((session.correct / total) * 100) : 0;
    const avgSec = total ? (session.total_time_ms / total / 1000).toFixed(1) : '0.0';

    return (
      <div className="min-h-[82vh] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-surface border border-border rounded-modal p-7 text-center space-y-6 animate-fade-in">
          <div className="w-12 h-12 mx-auto rounded-full bg-success-soft text-success flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{t.practice.finishedTitle}</h2>
            <p className="text-xs text-text-secondary mt-1">{t.practice.finishedDesc}</p>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-[10px] bg-surface-secondary">
              <div className="text-xl font-semibold text-success">{acc}%</div>
              <div className="text-[11px] text-text-secondary">{t.practice.colAcc}</div>
            </div>
            <div className="p-3 rounded-[10px] bg-surface-secondary">
              <div className="text-xl font-semibold">
                {session.correct}/{total}
              </div>
              <div className="text-[11px] text-text-secondary">{t.practice.correctLabel}</div>
            </div>
            <div className="p-3 rounded-[10px] bg-surface-secondary">
              <div className="text-xl font-semibold">{avgSec}s</div>
              <div className="text-[11px] text-text-secondary">{t.practice.avgTime}</div>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Button
              size="lg"
              variant="primary"
              onClick={() => {
                const ok = startNew({ modeOverride: null });
                if (!ok) pushToast(t.overview.emptyTitle, 'info');
              }}
            >
              {t.practice.newSession}
            </Button>
            <Button size="lg" variant="secondary" onClick={() => exitSession()}>
              {t.practice.backToPractice}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== ZEN ACTIVE PRACTICE SCREEN ====================
  if (phase !== 'idle' && session && currentQuestion) {
    const meta = MODES_META[currentQuestion.mode];
    const currentNum = phase === 'feedback' ? session.index : session.index + 1;
    const progressPct = Math.round((currentNum / session.queue.length) * 100);
    const isChoice = Boolean(currentQuestion.options && currentQuestion.options.length > 0);
    const isLongPrompt = currentQuestion.promptTitle.length > 42;

    const handleExplainMistake = async () => {
      if (!lastResult) return;
      setExplainingMistake(true);
      try {
        const expected =
          currentQuestion.mode === 'multiple_choice' || currentQuestion.mode === 'collocation'
            ? currentQuestion.options?.find((o) => o.isCorrect)?.text || currentQuestion.item.term
            : currentQuestion.mode === 'context'
              ? currentQuestion.accepted?.[0] || currentQuestion.item.term
              : currentQuestion.item.term;
        const questionContext = [currentQuestion.promptTitle, currentQuestion.promptSub]
          .filter(Boolean)
          .join(' — ');
        const text = await aiService.explainMistake(
          {
            term: currentQuestion.item.term,
            expected,
            learnerAnswer: lastResult.userAnswer,
            mode: meta.label,
            questionContext,
          },
          getAIRuntimeConfig()
        );
        setMistakeExplanation(text);
      } catch (err) {
        pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
      } finally {
        setExplainingMistake(false);
      }
    };

    return (
      <div className="min-h-[100dvh] flex flex-col bg-bg pt-safe pb-safe">
        {/* Ultra-thin top progress bar */}
        <div className="h-1 w-full bg-surface-secondary shrink-0">
          <div
            className="h-full bg-primary transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Minimal header */}
        <div className="max-w-3xl w-full mx-auto px-3 sm:px-4 pt-3 flex items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              size="sm"
              variant="ghost"
              className="h-9 px-2.5"
              onClick={exitSession}
              aria-label="Thoát phiên (Esc)"
            >
              <X className="w-4 h-4" />
              <span>{t.practice.exit}</span>
            </Button>
            <Badge tone="primary">
              {currentQuestion.variantLabel || t.modes[currentQuestion.mode].label}
            </Badge>
            <span className="font-mono text-text-secondary shrink-0">
              {String(currentNum).padStart(2, '0')}/{String(session.queue.length).padStart(2, '0')}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`inline-flex items-center gap-1 font-mono font-semibold px-2.5 py-1 rounded-[8px] bg-surface border border-border ${
                remainingSec !== null && remainingSec <= 5 ? 'text-danger' : 'text-text-secondary'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {phase === 'feedback'
                ? formatTime((lastResult?.elapsedMs || 0) / 1000)
                : remainingSec === null
                  ? '∞'
                  : formatTime(remainingSec)}
            </span>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t.practice.deleteWordBtn}
              title={t.practice.deleteWordBtn}
              onClick={() => setConfirmDeleteWord(true)}
            >
              <Trash2 className="w-4 h-4 text-text-secondary hover:text-danger" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="hidden sm:inline-flex"
              aria-label="Phím tắt"
              onClick={() => setShowShortcuts((v) => !v)}
            >
              <Keyboard className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {showShortcuts ? (
          <div className="max-w-xl w-full mx-auto mt-3 px-4">
            <div className="p-3 rounded-[10px] bg-surface border border-border flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-text-secondary">
              <span><kbd className="font-mono text-text-primary">1–4</kbd> {t.practice.shortcuts.choice}</span>
              <span><kbd className="font-mono text-text-primary">Enter</kbd> {t.practice.shortcuts.submit}</span>
              <span><kbd className="font-mono text-text-primary">Space</kbd> {t.practice.shortcuts.speak}</span>
              <span><kbd className="font-mono text-text-primary">Shift+Space</kbd> {t.practice.shortcuts.slow}</span>
              <span><kbd className="font-mono text-text-primary">Esc</kbd> {t.practice.shortcuts.exit}</span>
            </div>
          </div>
        ) : null}

        {/* Centered Zen question area */}
        <div className="flex-1 flex flex-col justify-center max-w-xl w-full mx-auto px-4 py-5 sm:py-8 space-y-6 sm:space-y-8">
          <div className="text-center space-y-2.5 sm:space-y-3">
            {!(currentQuestion.mode === 'missing_letters' && !isChoice && useTiles && phase === 'answering') ? (
              <div className="flex items-center justify-center gap-2.5 sm:gap-3 flex-wrap">
                <h2
                  className={`${
                    isLongPrompt ? 'text-lg sm:text-2xl' : 'text-2xl sm:text-4xl'
                  } font-semibold tracking-tight leading-snug text-text-primary break-words max-w-full ${
                    currentQuestion.mode === 'missing_letters' && !isChoice
                      ? 'font-mono tracking-wider sm:tracking-widest'
                      : ''
                  }`}
                >
                  {currentQuestion.promptTitle}
                </h2>
                {currentQuestion.mode === 'multiple_choice' ||
                currentQuestion.mode === 'listening' ||
                currentQuestion.mode === 'collocation' ||
                phase === 'feedback' ? (
                  <button
                    onClick={() =>
                      AudioEngine.speak(currentQuestion.item.term, false, settings.speechRate)
                    }
                    title="Phát âm (Space)"
                    aria-label="Phát âm"
                    className="w-11 h-11 sm:w-10 sm:h-10 rounded-[11px] bg-primary-soft text-primary flex items-center justify-center hover:opacity-85 active:scale-95 transition-ui shrink-0"
                  >
                    <Volume2 className="w-5 h-5" />
                  </button>
                ) : null}
              </div>
            ) : null}
            {currentQuestion.promptSub ? (
              <p
                className={
                  currentQuestion.mode === 'missing_letters' && useTiles && phase === 'answering'
                    ? 'text-xl sm:text-2xl font-semibold tracking-tight text-text-primary max-w-md mx-auto'
                    : 'text-sm sm:text-base text-text-secondary max-w-md mx-auto'
                }
              >
                {currentQuestion.promptSub}
              </p>
            ) : null}
          </div>

          {/* Choices or Input */}
          {isChoice && currentQuestion.options ? (
            <div className="space-y-2.5">
              {currentQuestion.mode === 'listening' && phase === 'answering' ? (
                <div className="flex justify-center gap-2 pb-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => AudioEngine.speak(currentQuestion.item.term, false, settings.speechRate)}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    {t.practice.listen}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => AudioEngine.speak(currentQuestion.item.term, true, settings.speechRate)}
                  >
                    {t.practice.listenSlow}
                  </Button>
                </div>
              ) : null}
              {currentQuestion.options.map((opt, idx) => {
                let style =
                  'bg-surface border-border hover:border-primary/60 text-text-primary';
                if (phase === 'feedback' && lastResult) {
                  if (opt.isCorrect) {
                    style = 'bg-success-soft border-success text-text-primary';
                  } else if (lastResult.selectedIdx === idx) {
                    style = 'bg-danger-soft border-danger text-text-primary';
                  } else {
                    style = 'bg-surface/60 border-border opacity-45 text-text-secondary';
                  }
                }
                return (
                  <button
                    key={idx}
                    disabled={phase === 'feedback'}
                    onClick={() => submitChoice(idx)}
                    className={`w-full min-h-[54px] text-left px-4 py-3.5 rounded-card border transition-ui active:scale-[0.99] flex items-center gap-3.5 ${style}`}
                  >
                    <span className="w-7 h-7 shrink-0 rounded-[7px] bg-surface-secondary border border-border flex items-center justify-center text-xs font-mono font-semibold text-text-secondary">
                      {idx + 1}
                    </span>
                    <span className="text-sm sm:text-base font-medium">{opt.text}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {currentQuestion.mode === 'listening' && phase === 'answering' ? (
                <div className="flex justify-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => AudioEngine.speak(currentQuestion.item.term, false, settings.speechRate)}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    {t.practice.listen}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => AudioEngine.speak(currentQuestion.item.term, true, settings.speechRate)}
                  >
                    {t.practice.listenSlow}
                  </Button>
                </div>
              ) : null}

              {useTiles ? (
                <LetterTileInput
                  target={
                    currentQuestion.mode === 'context'
                      ? currentQuestion.accepted?.[0] || currentQuestion.item.term
                      : currentQuestion.item.term
                  }
                  mode={currentQuestion.mode}
                  seedKey={`${session.id}::${session.index}::${currentQuestion.item.id}::${currentQuestion.mode}`}
                  disabled={phase === 'feedback'}
                  feedbackStatus={
                    phase === 'feedback' && lastResult
                      ? lastResult.isCorrect
                        ? 'correct'
                        : 'wrong'
                      : null
                  }
                  onChangeAnswer={(assembled, complete) => {
                    setTextInput(assembled);
                    setTilesComplete(complete);
                  }}
                />
              ) : (
                <Input
                  ref={inputRef}
                  value={phase === 'feedback' && lastResult ? lastResult.userAnswer : textInput}
                  disabled={phase === 'feedback'}
                  onChange={(e) => setTextInput(e.target.value)}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder={t.practice.inputPlaceholder}
                  className={`h-12 text-center text-lg font-semibold ${
                    phase === 'feedback' && lastResult
                      ? lastResult.isCorrect
                        ? 'border-success bg-success-soft'
                        : 'border-danger bg-danger-soft'
                      : ''
                  }`}
                />
              )}

              {phase === 'answering' ? (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between gap-3">
                    <Button size="md" variant="ghost" className="h-11 sm:h-9" onClick={giveUp}>
                      {t.practice.giveUp}
                    </Button>
                    <Button
                      variant="primary"
                      disabled={useTiles ? !tilesComplete : !textInput.trim()}
                      className="h-11 sm:h-9 px-6 flex-1 sm:flex-initial"
                      onClick={() => submitTextInput(textInput)}
                    >
                      {t.practice.check}
                    </Button>
                  </div>
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setInputMethodPref(useTiles ? 'keyboard' : 'tiles')}
                      className="inline-flex items-center gap-1.5 text-[11px] font-medium text-text-secondary hover:text-text-primary transition-ui py-1 px-2 rounded"
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      <span>{useTiles ? t.practice.switchToKeyboard : t.practice.switchToTiles}</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* Inline Feedback Card */}
          {phase === 'feedback' && lastResult ? (
            <div
              className={`rounded-card p-5 border space-y-3 animate-fade-in ${
                lastResult.isCorrect
                  ? 'bg-success-soft border-success/40'
                  : 'bg-danger-soft border-danger/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div
                  className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
                    lastResult.isCorrect ? 'text-success' : 'text-danger'
                  }`}
                >
                  {lastResult.isCorrect ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <XCircle className="w-4 h-4" />
                  )}
                  <span>
                    {lastResult.isCorrect
                      ? t.practice.correctFeedback
                      : lastResult.isTimeout
                        ? t.practice.timeoutFeedback
                        : t.practice.wrongFeedback}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  {!lastResult.isCorrect && !lastResult.isTimeout ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-10 sm:h-8 flex-1 sm:flex-initial"
                      disabled={explainingMistake}
                      onClick={() => void handleExplainMistake()}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-primary" />
                      {explainingMistake ? t.practice.explaining : t.practice.explainMistake}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="primary"
                    className="h-11 sm:h-8 px-5 w-full sm:w-auto"
                    onClick={nextQuestion}
                  >
                    <span>{t.practice.next}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              <div className="text-sm space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <strong className="text-text-primary">{currentQuestion.item.term}</strong>
                  {currentQuestion.item.ipa ? (
                    <span className="font-mono text-xs text-text-secondary">
                      {currentQuestion.item.ipa}
                    </span>
                  ) : null}
                  <span className="text-text-secondary">·</span>
                  <span className="text-text-primary">
                    {currentQuestion.item.meanings_vi.join(', ')}
                  </span>
                </div>
                {currentQuestion.item.examples[0]?.en ? (
                  <div className="space-y-0.5 pt-0.5">
                    <p className="text-xs italic text-text-secondary">
                      &ldquo;{currentQuestion.item.examples[0].en}&rdquo;
                    </p>
                    {currentQuestion.item.examples[0].vi ? (
                      <p className="text-xs text-text-secondary/90">
                        → {currentQuestion.item.examples[0].vi}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {currentQuestion.item.usage_note ? (
                  <p className="text-[11px] text-primary/90 pt-0.5">
                    {currentQuestion.item.usage_note}
                  </p>
                ) : null}
              </div>

              {mistakeExplanation ? (
                <div className="p-3 rounded-[9px] bg-surface border border-border text-xs text-text-primary whitespace-pre-line leading-relaxed">
                  {mistakeExplanation}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Footer shortcut hint (desktop only) */}
        <div className="hidden sm:block pb-5 text-center text-[11px] text-text-secondary">
          {isChoice ? 'Phím 1–4 chọn đáp án · ' : ''}Enter submit / tiếp tục · Space phát âm · Shift+Space chậm
        </div>

        <ConfirmDialog
          open={confirmDeleteWord}
          onOpenChange={setConfirmDeleteWord}
          title={`${t.practice.deleteWordTitle} (${currentQuestion.item.term})`}
          description={t.practice.deleteWordDesc}
          confirmLabel={t.practice.deleteWordBtn}
          destructive
          onConfirm={async () => {
            const removed = await deleteCurrentWord();
            setConfirmDeleteWord(false);
            if (removed) {
              pushToast(`${t.practice.deleteWordToast}: "${removed.term}".`, 'info');
            }
          }}
        />
      </div>
    );
  }

  // ==================== PRACTICE HUB ====================
  const changeTab = (next: HubTab) => {
    setTab(next);
    setSearchParams({ tab: next });
  };

  const handleLaunch = (modeOverride: string | null) => {
    const ok = startNew({ modeOverride });
    if (!ok) {
      pushToast(
        modeOverride === 'weak'
          ? 'Tuyệt vời! Chưa có từ yếu nào cần ôn.'
          : modeOverride === 'due'
            ? 'Không có từ đến hạn ngay lúc này.'
            : 'Chưa có từ phù hợp cho chế độ này.',
        'info'
      );
    }
  };

  const handleLaunchCustom = () => {
    const setIds = customSetId ? getItemIdsForSet(customSetId, setLinks) : undefined;
    const ok = startNew({
      customConfig: {
        limit: customLimit,
        modes: customModes,
        statuses: customStatuses,
        collectionId: customSetId || null,
        difficultyMin: customDiffMin,
      },
      collectionItemIds: setIds,
    });
    if (!ok) pushToast('Không tìm thấy từ vựng khớp với bộ lọc đã chọn.', 'warning');
  };

  const hubTabs: { id: HubTab; label: string; count?: number }[] = [
    { id: 'adaptive', label: t.practice.tabs.adaptive },
    { id: 'due', label: t.practice.tabs.due, count: dueItems.length },
    { id: 'weak', label: t.practice.tabs.weak, count: weakWords.length },
    { id: 'custom', label: t.practice.tabs.custom },
    { id: 'history', label: t.practice.tabs.history, count: sessions.length },
  ];

  return (
    <PageContainer className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex items-center gap-1 border-b border-border overflow-x-auto no-scrollbar pb-px -mx-3.5 px-3.5 sm:mx-0 sm:px-0">
        {hubTabs.map((t) => (
          <button
            key={t.id}
            onClick={() => changeTab(t.id)}
            className={`px-3.5 py-2.5 text-sm font-medium border-b-2 transition-ui whitespace-nowrap flex items-center gap-1.5 ${
              tab === t.id
                ? 'border-primary text-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            <span>{t.label}</span>
            {t.count !== undefined ? (
              <span className="px-1.5 py-0.5 rounded bg-surface-secondary text-[11px] font-mono text-text-secondary">
                {t.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {/* Resume banner if active session */}
      {activeSaved ? (
        <div className="bg-primary-soft border border-primary/25 rounded-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            <strong className="text-text-primary">{t.practice.unfinishedTitle}</strong>
            <span className="text-text-secondary ml-2 text-xs">
              {t.practice.questionLabel} {activeSaved.index}/{activeSaved.queue.length} · {t.practice.correctLabel} {activeSaved.correct}
            </span>
          </div>
          <Button variant="primary" size="sm" onClick={() => resumeSaved(activeSaved)}>
            <RotateCcw className="w-3.5 h-3.5" />
            {t.practice.continueBtn}
          </Button>
        </div>
      ) : null}

      {tab === 'adaptive' ? (
        <div className="space-y-6">
          <div className="bg-surface border border-border rounded-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 max-w-xl">
                <h2 className="text-lg font-semibold tracking-tight">{t.practice.adaptiveTitle}</h2>
                <p className="text-sm text-text-secondary leading-relaxed">{t.practice.adaptiveDesc}</p>
              </div>
              <Button size="lg" variant="primary" onClick={() => handleLaunch(null)}>
                <Play className="w-4 h-4" />
                {t.practice.startBtn} ({settings.questionsPerSession} {t.common.questions})
              </Button>
            </div>

            {/* Active Learning Window status & quick pace control */}
            <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="font-medium text-text-primary">{t.practice.activePoolTitle}:</span>
                  <span>
                    {t.practice.activePoolLearning}:{' '}
                    <strong className="font-mono text-primary">
                      {poolStats.activeLearningCount}/{poolStats.cap}
                    </strong>
                  </span>
                  <span>
                    {t.practice.activePoolDueReviews}:{' '}
                    <strong className="font-mono text-warning">{poolStats.dueReviewCount}</strong>
                  </span>
                  <span>
                    {t.practice.activePoolBacklog}:{' '}
                    <strong className="font-mono text-text-primary">{poolStats.newBacklogCount}</strong>
                  </span>
                  <span>
                    {t.practice.activePoolKnown}:{' '}
                    <strong className="font-mono text-success">{poolStats.knownCount}</strong>
                  </span>
                </div>
                <p className="text-[11px] text-text-secondary">
                  {poolStats.openNewSlots === 0
                    ? t.practice.activePoolFullHint.replace('{cap}', String(poolStats.cap))
                    : t.practice.activePoolDesc}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => updateSetting('choiceOnlyMode', !(settings.choiceOnlyMode !== false))}
                  title={t.practice.choiceOnlyHint}
                  className={`px-2.5 py-1 rounded-[8px] text-xs font-medium border transition-ui ${
                    settings.choiceOnlyMode !== false
                      ? 'bg-primary-soft border-primary/40 text-primary'
                      : 'bg-surface-secondary/60 border-border text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {t.practice.choiceOnlyToggle}
                </button>
                <div className="flex items-center gap-1">
                  {[15, 25, 40, 60].map((capOpt) => {
                    const active = (settings.activeLearningCap || 25) === capOpt;
                    return (
                      <button
                        key={capOpt}
                        type="button"
                        onClick={() => updateSetting('activeLearningCap', capOpt)}
                        className={`px-2.5 py-1 rounded-[8px] text-xs font-mono font-medium border transition-ui ${
                          active
                            ? 'bg-primary-soft border-primary/40 text-primary'
                            : 'bg-surface-secondary/60 border-border text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {capOpt}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {PRACTICE_MODES.map((m) => {
              const modeT = t.modes[m];
              const mLogs = logs.filter((l) => l.mode === m);
              const acc = mLogs.length
                ? Math.round((mLogs.filter((l) => l.is_correct).length / mLogs.length) * 100)
                : null;
              return (
                <div
                  key={m}
                  className="bg-surface border border-border rounded-card p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{modeT.label}</span>
                      <Badge tone="neutral">{modeT.short}</Badge>
                    </div>
                    <p className="text-xs text-text-secondary leading-relaxed">{modeT.desc}</p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-border">
                    <span className="text-[11px] text-text-secondary font-mono">
                      {acc !== null ? `${acc}% · ${mLogs.length} ${t.common.turns}` : t.practice.notPracticed}
                    </span>
                    <Button size="sm" variant="secondary" onClick={() => handleLaunch(m)}>
                      {t.practice.trainBtn}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {tab === 'due' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-base font-semibold">{t.practice.dueTitle} ({dueItems.length})</h2>
              <p className="text-xs text-text-secondary">{t.practice.dueDesc}</p>
            </div>
            <Button variant="primary" disabled={dueItems.length === 0} onClick={() => handleLaunch('due')}>
              <Play className="w-4 h-4" />
              {t.practice.reviewDueBtn}
            </Button>
          </div>
          {dueItems.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-5 h-5" />}
              title={t.practice.noDueTitle}
              description={t.practice.noDueDesc}
            />
          ) : (
            <div className="bg-surface border border-border rounded-card divide-y divide-border">
              {dueItems.slice(0, 50).map((it) => {
                const p = progressMap[it.id];
                return (
                  <button
                    key={it.id}
                    onClick={() => openWordDetail(it.id)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-surface-secondary/70 transition-ui"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">{it.term}</span>
                        {it.ipa ? <span className="text-xs font-mono text-text-secondary">{it.ipa}</span> : null}
                      </div>
                      <div className="text-xs text-text-secondary truncate">
                        {it.meanings_vi.join(', ')}
                      </div>
                    </div>
                    <Badge tone={p?.needs_review ? 'warning' : 'primary'}>
                      {t.common.status[p?.status || 'new']}
                    </Badge>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {tab === 'weak' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-base font-semibold">{t.practice.weakTitle} ({weakWords.length})</h2>
              <p className="text-xs text-text-secondary">{t.practice.weakDesc}</p>
            </div>
            <Button variant="primary" disabled={weakWords.length === 0} onClick={() => handleLaunch('weak')}>
              <AlertTriangle className="w-4 h-4" />
              {t.practice.practiceMistakesBtn}
            </Button>
          </div>
          {weakWords.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-5 h-5" />}
              title={t.practice.noWeakTitle}
              description={t.practice.noWeakDesc}
            />
          ) : (
            <div className="bg-surface border border-border rounded-card divide-y divide-border">
              {weakWords.map((w) => (
                <button
                  key={w.item_id}
                  onClick={() => openWordDetail(w.item_id)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-surface-secondary/70 transition-ui"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold">{w.item.term}</span>
                      {w.isLapsed ? <Badge tone="danger">Quên lại</Badge> : null}
                      {w.timeoutCount >= 2 ? <Badge tone="warning">Hết giờ ×{w.timeoutCount}</Badge> : null}
                    </div>
                    <div className="text-xs text-text-secondary truncate">
                      {w.item.meanings_vi.join(', ')} · {w.reason}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <Badge tone={w.accuracy < 50 ? 'danger' : 'warning'}>{w.accuracy}%</Badge>
                    <span className="text-xs font-mono text-text-secondary">
                      {w.wrongCount}/{w.totalAttempts} sai
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {tab === 'custom' ? (
        <div className="max-w-2xl bg-surface border border-border rounded-card p-6 space-y-5">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-primary" />
            <h2 className="text-base font-semibold">{t.practice.customTitle}</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-text-secondary">{t.practice.customCount}</label>
              <Select
                value={String(customLimit)}
                onChange={(e) => setCustomLimit(Number(e.target.value))}
              >
                {[5, 10, 15, 20, 30, 50].map((n) => (
                  <option key={n} value={n}>
                    {n} {t.common.questions}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-text-secondary">{t.practice.customCollection}</label>
              <Select value={customSetId} onChange={(e) => setCustomSetId(e.target.value)}>
                <option value="">{t.practice.allVocab}</option>
                {sets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-text-secondary">
              {t.practice.customModes} <span className="font-normal opacity-75">({t.practice.customModesHint})</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {PRACTICE_MODES.map((m) => {
                const active = customModes.includes(m);
                return (
                  <button
                    key={m}
                    onClick={() =>
                      setCustomModes((prev) =>
                        prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]
                      )
                    }
                    className={`px-3 py-1.5 rounded-[8px] border text-xs font-medium transition-ui ${
                      active
                        ? 'bg-primary-soft border-primary text-primary'
                        : 'bg-surface border-border text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {t.modes[m].label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="text-xs font-medium text-text-secondary">{t.practice.customStatuses}</div>
              <div className="flex gap-2">
                {(['new', 'learning', 'known'] as LearningStatus[]).map((st) => {
                  const active = customStatuses.includes(st);
                  return (
                    <button
                      key={st}
                      onClick={() =>
                        setCustomStatuses((prev) =>
                          prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st]
                        )
                      }
                      className={`px-3 py-1.5 rounded-[8px] border text-xs font-medium transition-ui ${
                        active
                          ? 'bg-primary-soft border-primary text-primary'
                          : 'bg-surface border-border text-text-secondary'
                      }`}
                    >
                      {t.common.status[st]}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-medium text-text-secondary">{t.practice.customMinDiff} ({customDiffMin}/5)</div>
              <input
                type="range"
                min={1}
                max={5}
                value={customDiffMin}
                onChange={(e) => setCustomDiffMin(Number(e.target.value))}
                className="w-full accent-primary"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-border flex justify-end">
            <Button size="lg" variant="primary" onClick={handleLaunchCustom}>
              <Play className="w-4 h-4" />
              {t.practice.startCustomBtn}
            </Button>
          </div>
        </div>
      ) : null}

      {tab === 'history' ? (
        <div className="space-y-4">
          <h2 className="text-base font-semibold">{t.practice.historyTitle}</h2>
          {sessions.length === 0 ? (
            <EmptyState
              icon={<History className="w-5 h-5" />}
              title={t.practice.noHistoryTitle}
              description={t.practice.noHistoryDesc}
            />
          ) : (
            <div className="bg-surface border border-border rounded-card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs text-text-secondary bg-surface-secondary/50">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">{t.practice.colTime}</th>
                    <th className="py-2.5 px-4 font-medium">{t.practice.colMode}</th>
                    <th className="py-2.5 px-4 font-medium">{t.practice.colResult}</th>
                    <th className="py-2.5 px-4 font-medium">{t.practice.colAcc}</th>
                    <th className="py-2.5 px-4 font-medium">{t.practice.colStatus}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {sessions.slice(0, 40).map((s) => {
                    const answered = s.correct + s.wrong;
                    const acc = answered ? Math.round((s.correct / answered) * 100) : null;
                    return (
                      <tr key={s.id} className="hover:bg-surface-secondary/40">
                        <td className="py-3 px-4 font-mono text-text-secondary whitespace-nowrap">
                          {formatDateTime(s.started_at)}
                        </td>
                        <td className="py-3 px-4 font-medium">
                          {s.mode_override && s.mode_override in t.modes
                            ? t.modes[s.mode_override as PracticeMode].label
                            : s.mode_override || t.practice.tabs.adaptive}
                        </td>
                        <td className="py-3 px-4 font-mono">
                          {s.correct}/{s.total_questions}
                        </td>
                        <td className="py-3 px-4 font-mono">
                          {acc !== null ? `${acc}%` : '—'}
                        </td>
                        <td className="py-3 px-4">
                          <Badge tone={s.completed ? 'success' : 'warning'}>
                            {s.completed ? t.practice.statusCompleted : t.practice.statusInProgress}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </PageContainer>
  );
}
