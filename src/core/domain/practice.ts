import type { VocabularyItem } from './vocabulary';
import type { LearningStatus, UserProgress } from './progress';

export type PracticeMode =
  | 'multiple_choice'
  | 'active_recall'
  | 'listening'
  | 'missing_letters'
  | 'context'
  | 'collocation';

export type PracticeModeType = 'choice' | 'input';

export interface ModeMeta {
  label: string;
  short: string;
  skill: string;
  type: PracticeModeType;
  defaultSec: number;
  description: string;
}

/**
 * Preserved verbatim from LexiFlow v1 MODES_META (P0 requirement).
 */
export const MODES_META: Record<PracticeMode, ModeMeta> = {
  multiple_choice: {
    label: 'Multiple Choice',
    short: 'EN → VI',
    skill: 'recognition',
    type: 'choice',
    defaultSec: 30,
    description: 'Nhận diện nghĩa tiếng Việt của từ tiếng Anh',
  },
  active_recall: {
    label: 'Active Recall',
    short: 'VI → EN',
    skill: 'recall',
    type: 'input',
    defaultSec: 45,
    description: 'Gợi nhớ chủ động từ tiếng Anh từ nghĩa tiếng Việt',
  },
  listening: {
    label: 'Listening',
    short: 'Audio → EN',
    skill: 'listening',
    type: 'input',
    defaultSec: 45,
    description: 'Nghe phát âm và gõ chính xác từ tiếng Anh',
  },
  missing_letters: {
    label: 'Missing Letters',
    short: 'Spelling',
    skill: 'spelling',
    type: 'input',
    defaultSec: 35,
    description: 'Hoàn thiện chính tả dựa trên gợi ý chữ cái',
  },
  context: {
    label: 'Context Fill',
    short: 'Ngữ cảnh',
    skill: 'context',
    type: 'input',
    defaultSec: 45,
    description: 'Điền từ phù hợp vào câu ví dụ ngữ cảnh',
  },
  collocation: {
    label: 'Collocation',
    short: 'Kết hợp từ',
    skill: 'collocation',
    type: 'choice',
    defaultSec: 30,
    description: 'Chọn cụm kết hợp từ tự nhiên',
  },
};

export const PRACTICE_MODES: PracticeMode[] = [
  'multiple_choice',
  'active_recall',
  'listening',
  'missing_letters',
  'context',
  'collocation',
];

export interface QuestionOption {
  text: string;
  isCorrect: boolean;
}

export interface PracticeQuestion {
  mode: PracticeMode;
  item: VocabularyItem;
  promptTitle: string;
  promptSub: string;
  /** Optional pill label for varied 4-choice drills (e.g. EN → EN, VI → EN, Context). */
  variantLabel?: string;
  options?: QuestionOption[];
  accepted?: string[];
}

export interface AnswerResult {
  isCorrect: boolean;
  isTimeout: boolean;
  userAnswer: string;
  selectedIdx: number;
  elapsedMs: number;
  progress: UserProgress;
}

export type FocusedGroup = 'adaptive' | 'due' | 'weak' | 'new' | 'recent' | 'collection';

export interface CustomPracticeConfig {
  limit: number;
  modes: PracticeMode[]; // empty means adaptive
  statuses: LearningStatus[]; // empty means all
  collectionId?: string | null;
  difficultyMin?: number;
  difficultyMax?: number;
  focusedGroup?: FocusedGroup;
}
