-- Mirror of applied Supabase migration `upgrade_lexiflow_v1_to_v2` on project `valrbxleolpewwaepsde`
-- Non-destructive additive upgrade: preserves all existing rows and legacy columns.
-- Verified data integrity post-migration: 45/45 vocabulary_items owned, 2/2 vocabulary_sets owned,
-- 22 vocabulary_set_items, 16 user_progress, 3 shared_gemini_keys.

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  language TEXT NOT NULL DEFAULT 'vi',
  daily_goal INTEGER NOT NULL DEFAULT 20 CHECK (daily_goal BETWEEN 1 AND 500),
  timer_preset TEXT NOT NULL DEFAULT 'normal' CHECK (timer_preset IN ('relaxed', 'normal', 'fast')),
  auto_play_audio BOOLEAN NOT NULL DEFAULT true,
  sound_effects BOOLEAN NOT NULL DEFAULT true,
  default_practice_mode TEXT NOT NULL DEFAULT 'adaptive',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vocabulary_sources (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('passage', 'video', 'book', 'article', 'transcript', 'manual', 'community', 'starter')),
  title TEXT NOT NULL,
  source_url TEXT,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.practice_sessions (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  mode_override TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  total_questions INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  duration_ms BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned'))
);

CREATE TABLE IF NOT EXISTS public.community_packs (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  author_label TEXT NOT NULL DEFAULT 'member' CHECK (char_length(author_label) <= 60),
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'unpublished')),
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.community_pack_items (
  pack_id TEXT NOT NULL REFERENCES public.community_packs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  item_data JSONB NOT NULL,
  PRIMARY KEY (pack_id, position)
);

CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  task_type TEXT NOT NULL,
  prompt_version TEXT NOT NULL DEFAULT '2.0.0',
  input_tokens INTEGER,
  output_tokens INTEGER,
  estimated_cost NUMERIC(12, 6),
  status TEXT NOT NULL CHECK (status IN ('success', 'error', 'rate_limited')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- See applied migration `upgrade_lexiflow_v1_to_v2` in Supabase for full ALTER/INDEX/GRANT/RLS history.
