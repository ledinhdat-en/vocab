import type { PracticeMode } from './practice';

export type ThemePreference = 'light' | 'dark' | 'system';
export type TimerPreset = 'relaxed' | 'normal' | 'fast';
export type AIProviderType = 'pool_gemini' | 'private_gemini' | 'private_deepinfra';

export interface UserSettings {
  theme: ThemePreference;
  timerPreset: TimerPreset;
  questionsPerSession: number;
  dailyGoal: number;
  /** Max concurrent words in `learning` status before new words are admitted. */
  activeLearningCap: number;
  practiceMode: 'adaptive' | PracticeMode;
  soundEffects: boolean;
  autoPlayAudio: boolean;
  speechRate: number;
  language: 'vi' | 'en';
}

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'system',
  timerPreset: 'normal',
  questionsPerSession: 15,
  dailyGoal: 20,
  activeLearningCap: 25,
  practiceMode: 'adaptive',
  soundEffects: true,
  autoPlayAudio: true,
  speechRate: 0.95,
  language: 'vi',
};
