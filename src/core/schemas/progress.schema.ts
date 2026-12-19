import { z } from 'zod';

export const PracticeModeSchema = z.enum([
  'multiple_choice',
  'active_recall',
  'listening',
  'missing_letters',
  'context',
  'collocation',
]);

export const UserProgressSchema = z.object({
  item_id: z.string().min(1),
  user_id: z.string().nullable().optional(),
  status: z.enum(['new', 'learning', 'known']).default('new'),
  correct: z.number().int().min(0).default(0),
  wrong: z.number().int().min(0).default(0),
  streak: z.number().int().min(0).default(0),
  mastery: z.number().min(0).max(100).default(0),
  needs_review: z.boolean().default(false),
  next_review: z.string(),
  mode_stats: z
    .record(
      z.object({
        correct: z.number().int().min(0).default(0),
        wrong: z.number().int().min(0).default(0),
        avg_time_ms: z.number().min(0).default(0),
      })
    )
    .default({}),
  had_known: z.boolean().optional(),
  timeout_count: z.number().int().min(0).optional(),
  revision: z.number().int().min(1).default(1),
  updated_at: z.string(),
});

export const PracticeLogSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().nullable().optional(),
  session_id: z.string().nullable().optional(),
  item_id: z.string().min(1),
  mode: PracticeModeSchema,
  is_correct: z.boolean(),
  is_timeout: z.boolean().default(false),
  response_time_ms: z.number().min(0).default(0),
  response_time: z.number().min(0).default(0),
  answered_at: z.string(),
  device_id: z.string().min(1),
});
