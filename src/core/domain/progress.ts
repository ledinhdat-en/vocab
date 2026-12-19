import type { PracticeMode } from './practice';

export type LearningStatus = 'new' | 'learning' | 'known';

export interface ModeStat {
  correct: number;
  wrong: number;
  avg_time_ms: number;
}

export interface UserProgress {
  item_id: string;
  user_id?: string | null;
  status: LearningStatus;
  correct: number;
  wrong: number;
  streak: number;
  mastery: number;
  needs_review: boolean;
  next_review: string;
  mode_stats: Partial<Record<PracticeMode, ModeStat>>;
  had_known?: boolean; // tracks lapsed words that were once known
  timeout_count?: number;
  revision: number;
  updated_at: string;
}

export interface PracticeLog {
  id: string;
  user_id?: string | null;
  session_id?: string | null;
  item_id: string;
  mode: PracticeMode;
  is_correct: boolean;
  is_timeout: boolean;
  response_time_ms: number;
  response_time: number; // seconds, kept for v1 compatibility
  answered_at: string;
  device_id: string;
}

export interface PracticeSessionQueueEntry {
  itemId: string;
  mode: PracticeMode;
}

export type PracticeSessionStatus = 'active' | 'completed' | 'abandoned';

export interface PracticeSession {
  id: string;
  user_id?: string | null;
  mode_override: string | null;
  queue: PracticeSessionQueueEntry[];
  index: number;
  correct: number;
  wrong: number;
  total_time_ms: number;
  total_questions: number;
  completed: boolean;
  status: PracticeSessionStatus;
  started_at: string;
  completed_at?: string | null;
  updated_at: string;
}

export interface WeakWordEntry {
  item_id: string;
  accuracy: number;
  totalAttempts: number;
  wrongCount: number;
  timeoutCount: number;
  weakestMode: PracticeMode | null;
  lowestModeAccuracy: number | null;
  isLapsed: boolean;
  reason: string;
}
