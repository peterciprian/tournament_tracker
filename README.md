# Tournament Manager

This repository contains an early **shared match slice**, not just the former local timer prototype. Tournament and match records, timer state, scores, and cards persist in Supabase Postgres and are shared through the application. This is not a complete tournament-management system or an event-ready scoring service.

## Run locally

Requirements: Node.js 20.9 or later and npm.

1. Create a **separate development Supabase project** with no real participant data. Do not use a production/event project for setup or experimentation.
2. In that project's Dashboard, open **SQL Editor**, paste the complete contents of [`supabase/migrations/20261216150000_shared_match_operations.sql`](supabase/migrations/20261216150000_shared_match_operations.sql), and run it once. It creates a private data schema and public RPC functions; the migration explicitly grants the `anon` role access to those functions. Do not apply it to a live event database. Keep the migration file as the schema source of truth; review and test future migrations against a disposable project first.
3. Copy `.env.example` to `.env.local` in the repository root. From the same development project's **Project Settings → API** (or Connect dialog), set:

   ```dotenv
   SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

   The code also accepts the legacy `anon` JWT key. Do not use a `sb_secret_...` or `service_role` key. The server validates the project URL and accepted low-privilege key format. These variables are server-side (not `NEXT_PUBLIC_*`); `.env.local` is ignored by git.
4. Run:

   ```sh
   npm install
   npm run dev
   ```

5. Open [http://localhost:3000](http://localhost:3000), create a tournament and match, then open/share the match URL on another device or browser to see the shared state. Keep the tournament UUID to add another match.

`npm run build` checks a production build; `npm start` serves that build locally. The repository has no Supabase CLI dependency or migration script. For a repeatable/local CLI workflow, follow the current [Supabase migration documentation](https://supabase.com/docs/guides/local-development/database-migrations), and test migrations before applying to any shared project.

## What works today

- Create a named tournament and a match with a positive whole-number duration, or create a match in an existing tournament using its UUID.
- Read the persisted match snapshot; start, pause, and reset its timer; increment/decrement either A/B score; and record yellow, red, or black cards for either fencer. Score cannot go below zero; cards have no automatic effect. Reset pauses the timer and preserves scores/cards.
- Timer state is server-anchored and shared, without per-second database writes. The display ticks locally, continues below zero while running, and marks negative time with a minus/time label and visual emphasis. Reaching zero does not end a match or determine a result.
- Enter a focused timer/score view. It requests browser fullscreen when available and falls back to a page-viewport view if fullscreen is unavailable or denied; Escape/Exit returns.
- UI snapshots are polled every 3 seconds. A stale/offline view disables controls; commands use expected versions and idempotency IDs, and conflicting edits are rejected rather than silently overwritten.

## Access and data warning

There is **no sign-in, authentication, authorization, or roles**. Anyone who can reach the app can create tournaments and matches, and anyone with a match link can read and edit that match's timer, score, and cards. IDs/URLs are not access control. The migration grants `anon` execution on exposed RPC functions; it does not add table access to the private data schema. Do not expose real participant or other personal data. Public access is not privacy, legal, or security approval, and this prototype must not be used to run a real event.

Use only a disposable development project, HTTPS for remote projects, and a publishable/legacy anon key. Never put a secret/service-role key in `.env.local`, browser code, source control, or a public environment variable. Do not assume the project is protected merely because the data tables are in a non-exposed schema: the public RPC operations are deliberately open.

## Not implemented

This slice is limited to tournament/match creation and a shared match operations screen. It does **not** implement participant registration, categories, pools, bracket creation/progression, result submission or adjudication, result review/correction, tournament standings/rankings, a tournament CSV export, or Supabase Realtime subscriptions. It has polling instead. There is no authenticated access, offline-authoritative mode, event runbook, privacy review, or deployment/event readiness. Existing broader tournament requirements and design documents describe intended or unresolved future work, not implemented features.

No hosted or real Supabase end-to-end testing has been confirmed. A database test script exists at [`supabase/tests/database/shared_match_operations.test.sql`](supabase/tests/database/shared_match_operations.test.sql), but its presence is not evidence that it has been run against a hosted/real Supabase project. Do not infer production readiness from a local build or source review.

## Design and planning documents

- [Requirements and workflows](docs/requirements-and-workflows.md)
- [Tournament rules](docs/tournament-rules.md)
- [Architecture](docs/architecture.md)
- [Data and realtime](docs/data-and-realtime.md)
- [Security and operations](docs/security-and-operations.md)
- [Development roadmap](docs/development-roadmap.md)
- [Open questions and decision log](docs/open-questions.md)

The planning documents include ambitions and decisions that exceed the current implementation. Their status notes distinguish implemented behavior from proposed or unresolved scope. Product decisions are not competition-authority or legal approval.

## Platform references

- [Next.js App Router](https://nextjs.org/docs/app)
- [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
- [Supabase database migrations](https://supabase.com/docs/guides/local-development/database-migrations)
- [Supabase Realtime Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes) (not implemented)
