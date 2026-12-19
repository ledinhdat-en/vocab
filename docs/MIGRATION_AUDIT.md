# LexiFlow v1 → v2 Migration Audit & Architecture Mapping

> Generated during **Milestone 0** from a full read of `legacy/index.v1.html` (3,331 lines; `scripts.js` and `styles.css` were 0-byte empty files).

## 1. Module Mapping (v1 → v2)

| v1 Location (`legacy/index.v1.html`) | v2 Target Path | Disposition |
| --- | --- | --- |
| `CONFIG` & `DEFAULT_SETTINGS` | `src/app/app-config.ts`, `src/core/domain/settings.ts` | Ported; secrets moved out of localStorage; Vite env used for Supabase URL/publishable key |
| `MODES_META` (6 modes) | `src/core/domain/practice.ts` | Preserved verbatim (`multiple_choice`, `active_recall`, `listening`, `missing_letters`, `context`, `collocation`) |
| `Utils` (`escapeHtml`, `slugify`, `uid`, `normalizeAnswer`, `formatTime`, `todayKey`, `usernameToEmail`) | `src/core/utils/normalize.ts`, `src/core/utils/date.ts`, `src/core/utils/id.ts` | Ported with strict TypeScript + unit tests; `escapeHtml` no longer needed in React JSX text nodes |
| `AudioEngine` (Web Speech TTS + Web Audio feedback) | `src/features/practice/AudioEngine.ts` | Preserved verbatim |
| `IDB` (`LexiFlowDB_v2`: `sets`, `items`, `progress`, `logs`) | `src/infrastructure/database/local/db.ts` (Dexie `lexiflow_v2`) + `src/infrastructure/database/local/migration.ts` | Upgraded to indexed Dexie schema with persistent mutation queue; reads & migrates legacy `LexiFlowDB_v2` non-destructively |
| `STARTER_SET` / `STARTER_ITEMS` (10 IELTS entries) | `src/core/data/starter-pack.ts` | Preserved verbatim for first-launch offline experience |
| `Store` (local state + Supabase CRUD/sync + Community) | `src/infrastructure/database/local/*`, `src/infrastructure/database/remote/*`, `src/core/services/SyncService.ts`, `src/core/services/VocabularyService.ts` | Split into Domain, Service, Local Repo, Remote Repo, Sync Service |
| `GeminiPool` (Edge Function proxy client) | `src/infrastructure/ai/EdgeFunctionPoolAdapter.ts` | Preserved behind `AIProvider` interface; community key donation paused in UI pending server security audit |
| `AIService` (`generateFromWordList`, `extractFromPassage`, `normalizeItem`) | `src/infrastructure/ai/AIService.ts`, `src/infrastructure/ai/GeminiAdapter.ts`, `src/infrastructure/ai/DeepInfraAdapter.ts`, `src/infrastructure/ai/AIRequestCache.ts`, `src/core/schemas/ai-output.schema.ts` | Task-based architecture with Zod + semantic validation, user-scoped cache, session-only BYOK option |
| `LearningEngine` | `src/features/practice/LearningEngine.ts` | **Exact P0 preservation** of formulas, SRS intervals, mastery calculation, weak-word detection, adaptive scoring |
| `QuestionGenerator` | `src/features/practice/QuestionGenerator.ts` | **Exact P0 preservation** of all 6 question formats |
| `Timer` | `src/features/practice/Timer.ts` | Preserved verbatim |
| `KeyboardController` | `src/features/practice/KeyboardController.ts` | Preserved + hardened against modal open, input typing, `e.repeat`, and Vietnamese IME (`isComposing` / `keyCode === 229`) |
| `PracticeEngine` | `src/features/practice/PracticeEngine.ts` | Preserved session lifecycle + IndexedDB persistence + resume support + focused/custom session builders |
| `App.renderHome` | `src/features/dashboard/OverviewPage.tsx` | Redesigned per PRD §7 |
| `App.renderPractice` | `src/features/practice/PracticePage.tsx` | Zen distraction-free Practice UI + hub for Adaptive / Focused / Custom / Mistake Notebook / History |
| `App.renderVocab` (`mine`, `community`) | `src/features/vocabulary/VocabularyPage.tsx`, `CollectionsTab.tsx`, `CommunityPage.tsx`, `WordDetailDrawer.tsx` | Desktop table + mobile cards, M:N collections, duplicate detection, search everywhere, Import/Export |
| `App.renderVocab` (`ai`) | `src/features/ai-studio/AIStudioPage.tsx` | Promoted to top-level area with Quick Enrichment, Word List Generator, Passage Extractor, Transcript Import (`.txt`/`.srt`/`.vtt`), Preview Editor, and Generation History |
| `App.renderSettings` | `src/features/settings/SettingsPage.tsx` | Sections for Account, Sync, Appearance, Practice, Audio, AI Providers, Privacy & Data, About |

## 2. Preserved Legacy Data Locations

### IndexedDB (`LexiFlowDB_v2`, version 1)
- `sets` (keyPath: `id`): `{ id, title, source, is_public, created_at }`
- `items` (keyPath: `id`): `{ id, set_id, term, type, pos, ipa, meanings_vi, definition_en, accepted_answers, synonyms, antonyms, collocations, examples, tags, difficulty, created_at }`
- `progress` (keyPath: `item_id`): `{ item_id, status, correct, wrong, streak, mastery, needs_review, next_review, mode_stats }`
- `logs` (keyPath: `id`): `{ id, item_id, mode, is_correct, is_timeout, response_time, answered_at }`

> Migration never deletes `LexiFlowDB_v2`. It copies records into `lexiflow_v2`, writes a JSON backup snapshot metadata record, preserves original `id` and `created_at`, and records `migration_version = 1` so reruns are idempotent.

### localStorage Keys
- `lexiflow_settings_v2` → migrated to v2 settings (`theme`, `timerPreset`, `questionsPerSession`, `practiceMode`, `soundEffects`, `autoPlayAudio`)
- `lexiflow_active_session_v2` → migrated to `practice_sessions` in Dexie if still active/incomplete
- `lexiflow_sync_queue_v2` → triggers initial sync queue review when signed in
- `lexiflow_ai_provider_v2`, `lexiflow_gemini_model_v2`, `lexiflow_deepinfra_model_v2` → migrated (non-sensitive preferences)
- `lexiflow_gemini_private_key_v2`, `lexiflow_deepinfra_key_v2` → **NOT migrated to cloud or new persistent storage**. Detected on startup; user is notified in Settings to re-enter for session-only use and can purge legacy plaintext keys with one click.

### Legacy Supabase Tables Referenced by v1 Frontend
- `vocabulary_items`
- `vocabulary_sets` (`id`, `user_id`, `title`, `source`, `is_public`, `created_at`)
- `vocabulary_set_items` (`set_id`, `item_id`)
- `user_progress` (`user_id`, `item_id`, `status`, `correct`, `wrong`, `streak`, `mastery`, `needs_review`, `next_review`, `mode_stats`, `updated_at`)
- `practice_logs` (`id`, `user_id`, `item_id`, `mode`, `is_correct`, `response_time`, `answered_at`)
- Edge Function: `POST /functions/v1/gemini-pool`

## 3. Critical Issues Audited & Addressed in v2

1. **Item ownership ambiguity (`toSupabaseItem`)**: v1 upserts `vocabulary_items` by `id` without `user_id`/`owner_id`. In v2 SQL migrations (`supabase/migrations/`), `owner_id` is explicit and strictly enforced with RLS (`owner_id = (SELECT auth.uid())`). **Live DB schema/RLS has NOT yet been directly inspected from this workspace** because no Supabase CLI/DB credentials are configured here; apply and audit migrations directly against the target Supabase project before production cutover.
2. **Practice log truncation**: v1 keeps at most 2,000 logs locally and uploads only the latest 200 on full sync. v2 keeps full append-only `practice_logs` in IndexedDB and syncs all pending events idempotently via `pending_mutations` keyed by unique event `id`.
3. **Flawed progress merge**: v1 picks progress by `(correct + wrong)` total score. v2 tracks `revision`, `updated_at`, `device_id`, and append-only `practice_logs`, merging via `updated_at`/`revision` and event deduplication.
4. **Plaintext API keys in `localStorage`**: v1 persists Gemini & DeepInfra keys in `localStorage`. v2 holds BYOK keys in memory only (cleared on reload/sign-out/delete), never logs them, and never copies legacy keys to the cloud.
5. **Community data isolation**: v1 reads `vocabulary_sets` with `is_public = true` joining `vocabulary_items`. v2 introduces `community_packs` and `community_pack_items` containing immutable public JSON snapshots so personal edits never mutate published packs and private items are never exposed.
6. **Community Gemini key donation**: Restored in Settings → AI Providers calling the existing `gemini-pool` Edge Function (`action: 'donate'`) without persisting keys in the browser. Verify server-side quota, encryption, and revocation controls in Supabase.
7. **Sync state honesty**: v1 sets `syncStatus = 'synced'` immediately on session restore before verifying sync. v2 separates auth state from sync state (`local`, `pending`, `syncing`, `synced`, `error`) and only displays `Synced` after a verified sync completion with zero pending mutations.
8. **Silent `deleteItem` cloud errors & `memoryFallback` data loss**: v1 swallows errors in `catch {}` and falls back to RAM without warning. v2 surfaces explicit error states, keeps tombstones (`deleted_at`), and warns if IndexedDB is unavailable.
