-- =============================================================================
-- LexiFlow 2.0 Database Migration (PostgreSQL / Supabase)
--
-- IMPORTANT:
-- Review and compare against your LIVE Supabase schema before running!
-- If upgrading an existing LexiFlow v1 database, take a full pg_dump / backup
-- and migrate existing v1 rows (especially user_id -> owner_id on vocabulary_items
-- and vocabulary_sets.is_public -> community_packs snapshots) before enabling
-- strict policies.
-- =============================================================================

-- 1. profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. user_settings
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

-- 3. vocabulary_sources
CREATE TABLE IF NOT EXISTS public.vocabulary_sources (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('passage', 'video', 'book', 'article', 'transcript', 'manual', 'community', 'starter')),
  title TEXT NOT NULL,
  source_url TEXT,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- 4. vocabulary_sets
CREATE TABLE IF NOT EXISTS public.vocabulary_sets (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public', 'unlisted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

-- 5. vocabulary_items
CREATE TABLE IF NOT EXISTS public.vocabulary_items (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  term TEXT NOT NULL,
  normalized_term TEXT NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'word' CHECK (item_type IN ('word', 'phrase', 'structure')),
  pos TEXT NOT NULL DEFAULT '',
  ipa TEXT NOT NULL DEFAULT '',
  meanings_vi JSONB NOT NULL DEFAULT '[]'::jsonb,
  definition_en TEXT NOT NULL DEFAULT '',
  accepted_answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  synonyms JSONB NOT NULL DEFAULT '[]'::jsonb,
  antonyms JSONB NOT NULL DEFAULT '[]'::jsonb,
  collocations JSONB NOT NULL DEFAULT '[]'::jsonb,
  examples JSONB NOT NULL DEFAULT '[]'::jsonb,
  tags TEXT[] NOT NULL DEFAULT '{}',
  difficulty SMALLINT NOT NULL DEFAULT 3 CHECK (difficulty BETWEEN 1 AND 5),
  source_id TEXT REFERENCES public.vocabulary_sources(id) ON DELETE SET NULL,
  ai_generated BOOLEAN NOT NULL DEFAULT false,
  revision BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

-- 6. vocabulary_set_items (M:N)
CREATE TABLE IF NOT EXISTS public.vocabulary_set_items (
  set_id TEXT NOT NULL REFERENCES public.vocabulary_sets(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES public.vocabulary_items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (set_id, item_id)
);

-- 7. user_progress
CREATE TABLE IF NOT EXISTS public.user_progress (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES public.vocabulary_items(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'learning', 'known')),
  correct INTEGER NOT NULL DEFAULT 0 CHECK (correct >= 0),
  wrong INTEGER NOT NULL DEFAULT 0 CHECK (wrong >= 0),
  streak INTEGER NOT NULL DEFAULT 0 CHECK (streak >= 0),
  mastery SMALLINT NOT NULL DEFAULT 0 CHECK (mastery BETWEEN 0 AND 100),
  needs_review BOOLEAN NOT NULL DEFAULT false,
  next_review TIMESTAMPTZ NOT NULL DEFAULT now(),
  mode_stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_id)
);

-- 8. practice_sessions
CREATE TABLE IF NOT EXISTS public.practice_sessions (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode_override TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  total_questions INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  duration_ms BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned'))
);

-- 9. practice_logs (append-only, idempotent by primary key `id`)
CREATE TABLE IF NOT EXISTS public.practice_logs (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES public.practice_sessions(id) ON DELETE SET NULL,
  item_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  is_correct BOOLEAN NOT NULL,
  is_timeout BOOLEAN NOT NULL DEFAULT false,
  response_time_ms INTEGER NOT NULL DEFAULT 0 CHECK (response_time_ms >= 0),
  answered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  device_id TEXT NOT NULL
);

-- 10. Community snapshots (decoupled from personal vocabulary edits)
CREATE TABLE IF NOT EXISTS public.community_packs (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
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

-- 11. ai_usage_logs (server-side written only via Edge Functions; no raw secrets)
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

-- =============================================================================
-- INDEXES (PRD §23)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_vocab_items_owner ON public.vocabulary_items(owner_id);
CREATE INDEX IF NOT EXISTS idx_vocab_items_owner_norm ON public.vocabulary_items(owner_id, normalized_term);
CREATE INDEX IF NOT EXISTS idx_vocab_set_items_set_item ON public.vocabulary_set_items(set_id, item_id);
CREATE INDEX IF NOT EXISTS idx_user_progress_due ON public.user_progress(user_id, next_review);
CREATE INDEX IF NOT EXISTS idx_user_progress_status ON public.user_progress(user_id, status);
CREATE INDEX IF NOT EXISTS idx_practice_logs_user_time ON public.practice_logs(user_id, answered_at DESC);
CREATE INDEX IF NOT EXISTS idx_practice_logs_user_item ON public.practice_logs(user_id, item_id);
CREATE INDEX IF NOT EXISTS idx_practice_sessions_user_time ON public.practice_sessions(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_packs_status_pub ON public.community_packs(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created ON public.ai_usage_logs(user_id, created_at DESC);

-- =============================================================================
-- PRIVILEGES & ROW LEVEL SECURITY (PRD §24 & §30.1)
-- =============================================================================
REVOKE ALL ON public.profiles, public.user_settings, public.vocabulary_sources,
  public.vocabulary_sets, public.vocabulary_items, public.vocabulary_set_items,
  public.user_progress, public.practice_sessions, public.practice_logs,
  public.community_packs, public.community_pack_items, public.ai_usage_logs
FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.profiles, public.user_settings, public.vocabulary_sources,
  public.vocabulary_sets, public.vocabulary_items, public.vocabulary_set_items,
  public.user_progress, public.practice_sessions, public.practice_logs,
  public.community_packs, public.community_pack_items
TO authenticated;

GRANT SELECT ON public.community_packs, public.community_pack_items TO anon;
GRANT SELECT ON public.ai_usage_logs TO authenticated;

-- Enable RLS on ALL tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vocabulary_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vocabulary_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vocabulary_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vocabulary_set_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practice_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_packs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_pack_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;

-- Personal tables: strict owner/user match
DROP POLICY IF EXISTS "profiles_own" ON public.profiles;
CREATE POLICY "profiles_own" ON public.profiles
  FOR ALL TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "user_settings_own" ON public.user_settings;
CREATE POLICY "user_settings_own" ON public.user_settings
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "vocabulary_sources_own" ON public.vocabulary_sources;
CREATE POLICY "vocabulary_sources_own" ON public.vocabulary_sources
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "vocabulary_sets_own" ON public.vocabulary_sets;
CREATE POLICY "vocabulary_sets_own" ON public.vocabulary_sets
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "vocabulary_items_own" ON public.vocabulary_items;
CREATE POLICY "vocabulary_items_own" ON public.vocabulary_items
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "vocabulary_set_items_own" ON public.vocabulary_set_items;
CREATE POLICY "vocabulary_set_items_own" ON public.vocabulary_set_items
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.vocabulary_sets s
      WHERE s.id = vocabulary_set_items.set_id AND s.owner_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.vocabulary_sets s
      WHERE s.id = vocabulary_set_items.set_id AND s.owner_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1 FROM public.vocabulary_items i
      WHERE i.id = vocabulary_set_items.item_id AND i.owner_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "user_progress_own" ON public.user_progress;
CREATE POLICY "user_progress_own" ON public.user_progress
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "practice_sessions_own" ON public.practice_sessions;
CREATE POLICY "practice_sessions_own" ON public.practice_sessions
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "practice_logs_own" ON public.practice_logs;
CREATE POLICY "practice_logs_own" ON public.practice_logs
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- Community policies: separate public read vs owner write
DROP POLICY IF EXISTS "community_packs_read_published" ON public.community_packs;
CREATE POLICY "community_packs_read_published" ON public.community_packs
  FOR SELECT TO anon, authenticated
  USING (status = 'published' OR owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "community_packs_owner_insert" ON public.community_packs;
CREATE POLICY "community_packs_owner_insert" ON public.community_packs
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "community_packs_owner_update" ON public.community_packs;
CREATE POLICY "community_packs_owner_update" ON public.community_packs
  FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "community_packs_owner_delete" ON public.community_packs;
CREATE POLICY "community_packs_owner_delete" ON public.community_packs
  FOR DELETE TO authenticated
  USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "community_pack_items_read_published" ON public.community_pack_items;
CREATE POLICY "community_pack_items_read_published" ON public.community_pack_items
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.community_packs p
      WHERE p.id = community_pack_items.pack_id
        AND (p.status = 'published' OR p.owner_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS "community_pack_items_owner_write" ON public.community_pack_items;
CREATE POLICY "community_pack_items_owner_write" ON public.community_pack_items
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.community_packs p
      WHERE p.id = community_pack_items.pack_id AND p.owner_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "community_pack_items_owner_delete" ON public.community_pack_items;
CREATE POLICY "community_pack_items_owner_delete" ON public.community_pack_items
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.community_packs p
      WHERE p.id = community_pack_items.pack_id AND p.owner_id = (SELECT auth.uid())
    )
  );

-- ai_usage_logs: users may read only their own usage records; only service_role inserts
DROP POLICY IF EXISTS "ai_usage_logs_read_own" ON public.ai_usage_logs;
CREATE POLICY "ai_usage_logs_read_own" ON public.ai_usage_logs
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
