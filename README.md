# LexiFlow 2.0

Personal Vocabulary Learning Workspace — modular monolith frontend (React + TypeScript + Vite), offline-first data layer (Dexie / IndexedDB), Supabase backend (Auth, PostgreSQL, RLS, Edge Functions), and task-based AI Studio with Zod validation.

## Quick Start

```bash
npm install
npm run dev
```

## Scripts

- `npm run dev` — Start Vite dev server
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `npm test` — Run Vitest unit tests
- `npm run build` — Typecheck + production build to `dist/`
- `npm run preview` — Preview built bundle

## Architecture

- `src/app/` — App bootstrap, HashRouter (GitHub Pages compatible), theme & Query providers
- `src/components/` — UI design system (`tokens.css` Light/Dark tokens), AppShell, Sidebar, Header, MobileNav, CommandPalette (`Ctrl+K`), QuickAddModal
- `src/core/domain/` — Pure TypeScript domain models (`vocabulary`, `collection`, `progress`, `practice`, `settings`, `sync`, `ai`)
- `src/core/schemas/` — Zod validation & AI semantic validation
- `src/core/services/` — `VocabularyService` (duplicate detection, bidirectional search), `ExportService` (JSON/CSV/TSV), `SyncService` (mutation queue, conflict resolution)
- `src/features/` — `dashboard`, `practice` (exact P0 port of `LearningEngine` & `QuestionGenerator`), `vocabulary` (table, Collections M:N, Community snapshots, Word Detail drawer), `ai-studio` (Quick Enrichment, Word List, Passage Extractor, Transcript `.txt`/`.srt`/`.vtt` import, Preview Editor, Generation History), `settings`
- `src/infrastructure/` — Dexie v2 DB, non-destructive v1 migration (`LexiFlowDB_v2` → `lexiflow_v2`), Supabase remote repositories, AI adapters (`EdgeFunctionPoolAdapter`, `GeminiAdapter`, `DeepInfraAdapter`)
- `supabase/` — v2 PostgreSQL migration with strict RLS & grants + hardened `ai-proxy` Edge Function template
- `legacy/index.v1.html` — Unmodified backup of the original LexiFlow v1 single-file application

## Important Migration & Security Notes

See [`docs/MIGRATION_AUDIT.md`](./docs/MIGRATION_AUDIT.md) for the complete v1 → v2 audit:

1. **Legacy API Keys**: v1 plaintext keys in `localStorage` are **never** uploaded or migrated. Settings → AI Providers detects them and provides one-click removal. BYOK keys in v2 are kept in memory for the current session only.
2. **Community Key Donation**: Enabled via the existing `gemini-pool` Edge Function (`action: 'donate'`); keys are sent directly to the server and never stored in browser storage. Ensure server-side quota, encryption, and revocation rules are verified.
3. **Live Supabase Audit**: Before applying `supabase/migrations/202612190001_lexiflow_v2_schema.sql` to a live project, back up the database and verify existing table columns, foreign keys, and RLS policies.
4. **Hosting**: Production build uses `base: '/vocab/'` (configurable via `VITE_BASE_PATH`) and `HashRouter` for GitHub Pages compatibility.
