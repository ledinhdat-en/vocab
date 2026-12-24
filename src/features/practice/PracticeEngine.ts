import type { CustomPracticeConfig, PracticeQuestion } from '@/core/domain/practice';
import type { PracticeSession, UserProgress } from '@/core/domain/progress';
import type { VocabularyItem } from '@/core/domain/vocabulary';
import { uid } from '@/core/utils/id';
import { normalizeAnswer } from '@/core/utils/normalize';
import { LearningEngine } from './LearningEngine';
import { QuestionGenerator } from './QuestionGenerator';

export function createPracticeSession(params: {
  items: VocabularyItem[];
  progressMap: Record<string, UserProgress>;
  limit: number;
  activeLearningCap?: number;
  modeOverride?: string | null;
  defaultPracticeMode?: 'adaptive' | CustomPracticeConfig['modes'][number];
  customConfig?: CustomPracticeConfig;
  collectionItemIds?: Set<string>;
}): PracticeSession | null {
  const queue = LearningEngine.buildSessionQueue({
    items: params.items,
    progressMap: params.progressMap,
    limit: params.limit,
    activeLearningCap: params.activeLearningCap,
    modeOverride: params.modeOverride,
    defaultPracticeMode: params.defaultPracticeMode,
    customConfig: params.customConfig,
    collectionItemIds: params.collectionItemIds,
  });

  if (!queue.length) return null;

  const now = new Date().toISOString();
  return {
    id: uid('sess'),
    mode_override: params.modeOverride ?? params.customConfig?.focusedGroup ?? null,
    queue,
    index: 0,
    correct: 0,
    wrong: 0,
    total_time_ms: 0,
    total_questions: queue.length,
    completed: false,
    status: 'active',
    started_at: now,
    completed_at: null,
    updated_at: now,
  };
}

export function evaluateTextAnswer(question: PracticeQuestion, rawInput: string): boolean {
  const norm = normalizeAnswer(rawInput);
  if (!norm) return false;
  const accepted = (question.accepted || [question.item.term]).map(normalizeAnswer);
  return accepted.includes(norm);
}

export function getQuestionForSession(
  session: PracticeSession,
  items: VocabularyItem[],
  opts?: { choiceOnly?: boolean }
): PracticeQuestion | null {
  if (session.completed || session.index >= session.queue.length) return null;
  const entry = session.queue[session.index];
  if (!entry) return null;
  return QuestionGenerator.generate(entry.itemId, entry.mode, items, Math.random, opts);
}
