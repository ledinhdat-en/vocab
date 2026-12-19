import { create } from 'zustand';
import type { AnswerResult, CustomPracticeConfig, PracticeQuestion } from '@/core/domain/practice';
import type { PracticeSession } from '@/core/domain/progress';
import { LearningEngine } from '@/features/practice/LearningEngine';
import {
  createPracticeSession,
  evaluateTextAnswer,
  getQuestionForSession,
} from '@/features/practice/PracticeEngine';
import { AudioEngine } from '@/features/practice/AudioEngine';
import { practiceTimer } from '@/features/practice/Timer';
import { useAppStore } from './app.store';

interface PracticeState {
  session: PracticeSession | null;
  currentQuestion: PracticeQuestion | null;
  phase: 'idle' | 'answering' | 'feedback';
  lastResult: AnswerResult | null;
  remainingSec: number | null;
  timerPercent: number;
  answeredLock: boolean;
  advancingLock: boolean;

  startNew: (opts?: { modeOverride?: string | null; customConfig?: CustomPracticeConfig; collectionItemIds?: Set<string> }) => boolean;
  resumeSaved: (session?: PracticeSession) => boolean;
  loadCurrentQuestion: () => void;
  submitChoice: (idx: number) => void;
  submitTextInput: (raw: string) => void;
  giveUp: () => void;
  handleTimeout: () => void;
  nextQuestion: () => void;
  exitSession: () => void;
}

function finalize(
  set: (partial: Partial<PracticeState>) => void,
  get: () => PracticeState,
  isCorrect: boolean,
  isTimeout: boolean,
  userAnswer: string,
  selectedIdx: number
) {
  const { session, currentQuestion, answeredLock, phase } = get();
  if (phase !== 'answering' || answeredLock || !session || !currentQuestion) return;

  set({ answeredLock: true });
  const elapsedMs = practiceTimer.stop();
  const app = useAppStore.getState();

  const { progress, log } = LearningEngine.applyAnswer({
    previousProgress: app.progressMap[currentQuestion.item.id],
    itemId: currentQuestion.item.id,
    mode: currentQuestion.mode,
    isCorrect,
    isTimeout,
    elapsedMs,
    sessionId: session.id,
    deviceId: app.deviceId,
  });

  void app.recordPracticeAnswer(progress, log);

  AudioEngine.playFeedback(isCorrect ? 'correct' : 'wrong', app.settings.soundEffects);
  if (app.settings.autoPlayAudio && currentQuestion.mode !== 'multiple_choice') {
    AudioEngine.speak(currentQuestion.item.term, false, app.settings.speechRate);
  }

  const updatedSession: PracticeSession = {
    ...session,
    index: session.index + 1,
    correct: session.correct + (isCorrect ? 1 : 0),
    wrong: session.wrong + (isCorrect ? 0 : 1),
    total_time_ms: session.total_time_ms + elapsedMs,
    updated_at: new Date().toISOString(),
  };

  void app.savePracticeSession(updatedSession);

  set({
    session: updatedSession,
    phase: 'feedback',
    lastResult: {
      isCorrect,
      isTimeout,
      userAnswer,
      selectedIdx,
      elapsedMs,
      progress,
    },
  });
}

export const usePracticeStore = create<PracticeState>((set, get) => ({
  session: null,
  currentQuestion: null,
  phase: 'idle',
  lastResult: null,
  remainingSec: null,
  timerPercent: 100,
  answeredLock: false,
  advancingLock: false,

  startNew: (opts) => {
    const app = useAppStore.getState();
    const session = createPracticeSession({
      items: app.items,
      progressMap: app.progressMap,
      limit: opts?.customConfig?.limit ?? app.settings.questionsPerSession,
      modeOverride: opts?.modeOverride,
      defaultPracticeMode: app.settings.practiceMode,
      customConfig: opts?.customConfig,
      collectionItemIds: opts?.collectionItemIds,
    });
    if (!session) return false;
    void app.savePracticeSession(session);
    set({
      session,
      currentQuestion: null,
      phase: 'idle',
      lastResult: null,
      answeredLock: false,
      advancingLock: false,
    });
    get().loadCurrentQuestion();
    return true;
  },

  resumeSaved: (explicitSession) => {
    const app = useAppStore.getState();
    const saved =
      explicitSession ||
      app.sessions.find((s) => s.status === 'active' && !s.completed && s.index < s.queue.length);
    if (!saved) return false;
    set({
      session: saved,
      currentQuestion: null,
      phase: 'idle',
      lastResult: null,
      answeredLock: false,
      advancingLock: false,
    });
    get().loadCurrentQuestion();
    return true;
  },

  loadCurrentQuestion: () => {
    practiceTimer.stop();
    const app = useAppStore.getState();
    const { session } = get();
    if (!session) return;

    if (session.index >= session.queue.length) {
      const finished: PracticeSession = {
        ...session,
        completed: true,
        status: 'completed',
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      void app.savePracticeSession(finished);
      set({
        session: finished,
        currentQuestion: null,
        phase: 'idle',
        advancingLock: false,
        remainingSec: null,
      });
      return;
    }

    const q = getQuestionForSession(session, app.items);
    if (!q) {
      const skipped: PracticeSession = { ...session, index: session.index + 1 };
      set({ session: skipped });
      get().loadCurrentQuestion();
      return;
    }

    set({
      currentQuestion: q,
      phase: 'answering',
      lastResult: null,
      answeredLock: false,
      advancingLock: false,
    });

    if (q.mode === 'listening' || (app.settings.autoPlayAudio && q.mode === 'multiple_choice')) {
      setTimeout(() => AudioEngine.speak(q.item.term, false, app.settings.speechRate), 120);
    }

    const duration = practiceTimer.getDurationForMode(q.mode, app.settings.timerPreset);
    practiceTimer.start(
      duration,
      (rem, pct) => set({ remainingSec: rem, timerPercent: pct }),
      () => get().handleTimeout()
    );
  },

  submitChoice: (idx) => {
    const q = get().currentQuestion;
    if (!q || !q.options) return;
    const opt = q.options[idx];
    if (!opt) return;
    finalize(set, get, opt.isCorrect, false, opt.text, idx);
  },

  submitTextInput: (raw) => {
    const q = get().currentQuestion;
    const trimmed = raw.trim();
    if (!q || !trimmed) return;
    const isCorrect = evaluateTextAnswer(q, trimmed);
    finalize(set, get, isCorrect, false, trimmed, -1);
  },

  giveUp: () => finalize(set, get, false, false, '(Bỏ qua)', -1),
  handleTimeout: () => finalize(set, get, false, true, '(Hết giờ)', -1),

  nextQuestion: () => {
    if (get().phase !== 'feedback' || get().advancingLock) return;
    set({ advancingLock: true });
    get().loadCurrentQuestion();
  },

  exitSession: () => {
    practiceTimer.stop();
    const { session } = get();
    if (session && !session.completed) {
      void useAppStore.getState().savePracticeSession(session);
    }
    set({
      currentQuestion: null,
      phase: 'idle',
      lastResult: null,
      answeredLock: false,
      advancingLock: false,
    });
  },
}));
