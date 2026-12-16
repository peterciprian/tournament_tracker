# Tournament Manager

This repository is an early public tournament workspace and shared-match prototype. Supabase Postgres stores tournament, category, participant, registration, match, timer, score, card, workspace-history, and idempotency records. Next.js exposes workspace and match screens for browsers. This is not a complete tournament-management system or an event-ready scoring service.

## Run locally

Requirements: Node.js 20.9 or later and npm.

1. Create a **separate development Supabase project** with no real participant data. Do not use a production/event project for setup or experimentation.
2. Apply the SQL migrations to that project **in filename order**:

   - If neither migration has been applied, open **SQL Editor** and run the complete contents of [`20261216150000_shared_match_operations.sql`](supabase/migrations/20261216150000_shared_match_operations.sql), then run the complete contents of [`20261216170000_tournament_workspace.sql`](supabase/migrations/20261216170000_tournament_workspace.sql).
   - If the first migration is already applied, do **not** rerun it; run only the second migration once.

   The first migration creates the private data schema and public RPCs used by tournaments and matches. The second migration extends those tables and adds categories, participants, category registrations, workspace versions/history, and workspace RPCs. Both migrations grant anonymous execution intentionally. Keep the migration files as the schema source of truth and review/test migrations against a disposable project first. Do not apply either migration to a live event database.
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

5. Open [http://localhost:3000](http://localhost:3000). Use the setup page to create a tournament and its first match, or enter an existing tournament UUID to add a match. After creation, open the tournament workspace through the setup page link or at `/tournaments/<tournament-uuid>`.

   Within a workspace you can:

   - create and edit category names;
   - create and edit participant names and clubs;
   - optionally register a newly created participant in one category;
   - register an existing participant in additional categories;
   - create a match for that tournament; and
   - open an existing listed match.

   Duplicate category names and duplicate participant names are allowed. A person may be registered in multiple categories, but only once in a given category. Category and participant names/clubs are limited to 1–200 characters. Matches are associated with a tournament only; the implementation has no category, participant, pool, seed, bracket-slot, or result association for a match.

`npm run build` checks a production build; `npm start` serves that build locally. The repository has no Supabase CLI dependency or migration script. For a repeatable/local CLI workflow, follow the current [Supabase migration documentation](https://supabase.com/docs/guides/local-development/database-migrations), and test migrations before applying to any shared project.

## What works today

- Navigate with the setup page and tournament UUID, create a named tournament and a match, or add a match to an existing tournament.
- Open `/tournaments/<tournament-uuid>` to edit categories and participants, review registrations and the current workspace version, and create/open tournament matches.
- Duplicate tournament/category/participant names are not prohibited where the implementation lacks a uniqueness constraint. Duplicate names can describe different records.
- Category and participant edits, registrations, and match creation use expected workspace or match versions and idempotency IDs. Stale workspace edits receive conflict information and a latest snapshot for explicit reapplication or revision.
- Read the persisted match snapshot; start, pause, and reset its timer; increment/decrement either A/B score; and record yellow, red, or black cards for either fencer. Score cannot go below zero; cards have no automatic effect. Reset pauses the timer and preserves scores/cards.
- Timer state is server-anchored and shared, without per-second database writes. The display ticks locally, continues below zero while running, and marks negative time with a minus/time label and visual emphasis. Reaching zero does not end a match or determine a result.
- Enter a focused timer/score view. It requests browser fullscreen when available and falls back to a page-viewport view if fullscreen is unavailable or denied; Escape/Exit returns.
- UI snapshots are polled every 3 seconds. A stale/offline view disables controls; commands use expected versions and idempotency IDs, and conflicting edits are rejected rather than silently overwritten.

## Access and data warning

There is **no sign-in, authentication, authorization, or roles**. Anyone who can reach the app can create tournaments and matches. Anyone with a tournament workspace link can read and edit categories, participants, and registrations; anyone with a match link can read and edit that match's timer, score, and cards. IDs/URLs are not access control. The migrations grant `anon` execution on exposed tournament and match RPC functions; they do not add direct table access to the private data schema. Do not expose real participant or other personal data. Public access is not privacy, legal, or security approval, and this prototype must not be used to run a real event.

Use only a disposable development project, HTTPS for remote projects, and a publishable/legacy anon key. Never put a secret/service-role key in `.env.local`, browser code, source control, or a public environment variable. Do not assume the project is protected merely because the data tables are in a non-exposed schema: the public RPC operations are deliberately open.

## Not implemented

The implemented slice includes tournament/match creation, the tournament workspace, registration, and shared match operations. It does **not** implement deletion or withdrawal of tournaments, categories, participants, registrations, or matches. It has no pool generation or assignment, bracket creation/progression, result submission or adjudication, result review/correction, standings/ranking, or tournament CSV export. Matches have no category/participant/pool/round association beyond belonging to a tournament. It does not implement Supabase Realtime subscriptions; workspace snapshots and match snapshots use request/polling reads instead. There is no authenticated access, offline-authoritative mode, event runbook, privacy review, or deployment/event readiness. Existing broader tournament requirements and design documents describe intended or unresolved future work, not implemented features.

Database assertion scripts exist at [`supabase/tests/database/shared_match_operations.test.sql`](supabase/tests/database/shared_match_operations.test.sql) and [`supabase/tests/database/tournament_workspace.test.sql`](supabase/tests/database/tournament_workspace.test.sql). Their presence is not evidence that they have passed against a hosted/real Supabase project.

Real Supabase, browser end-to-end, and concurrent multi-session behavior have not been verified unless each is personally verified in the environment used to assess this repository. The local build or source review alone does not establish real-service correctness or concurrent-user readiness.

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
