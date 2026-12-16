# Tournament Manager

This is an early public tournament workspace and shared-match prototype. It now supports persistent category pool setup, pool match scheduling and results, individual qualifier selection, and a separate bracket **draft**. It does not execute elimination bouts or advance their winners. This is not a complete tournament-management system or an event-ready scoring service.

## Run locally

Requirements: Node.js 24.15.0 and npm (the versions used for release tests).

1. Create a **separate development Supabase project** with no real participant data. Do not use a production/event project for setup or experimentation.
2. Apply these six SQL migrations, in this exact filename order:

   1. [`20261216150000_shared_match_operations.sql`](supabase/migrations/20261216150000_shared_match_operations.sql)
   2. [`20261216170000_tournament_workspace.sql`](supabase/migrations/20261216170000_tournament_workspace.sql)
   3. [`20261216190000_category_pools.sql`](supabase/migrations/20261216190000_category_pools.sql)
   4. [`20261216210000_pool_match_scheduling.sql`](supabase/migrations/20261216210000_pool_match_scheduling.sql)
   5. [`20261216230000_category_advancement.sql`](supabase/migrations/20261216230000_category_advancement.sql)
   6. [`20261217010000_pool_match_controls_after_completion.sql`](supabase/migrations/20261217010000_pool_match_controls_after_completion.sql)

   Apply each migration only if it has not already been applied: if none are applied, run all six in order; if the first two are already applied, run migrations 3–6; if the first three are applied, run 4–6; if the first four are applied, run 5–6; if the first five are applied, run only migration 6. More generally, apply the unapplied suffix in order; do not rerun an applied migration or skip an earlier unapplied one. With the repository’s manual SQL Editor workflow, check the project’s migration history first. The first migration creates shared tournament/match operations; migration 2 adds workspace records; migration 3 adds versioned category pool revisions; migration 4 adds schedules, scheduled pool matches and append-only pool results/corrections; migration 5 adds versioned qualifier selections and bracket drafts; migration 6 keeps timer, score and card controls available after pool-match completion. Review and test migrations against a disposable project first. Do not apply them to a live event database.
3. Copy `.env.example` to `.env.local` in the repository root. From the same development project's **Project Settings → API** (or Connect dialog), set:

   ```dotenv
   SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

   The code also accepts the legacy `anon` JWT key. Do not use a `sb_secret_...` or `service_role` key. The server validates the project URL and accepted low-privilege key format. These variables are server-side (not `NEXT_PUBLIC_*`); `.env.local` is ignored by git.
4. Run:

   ```sh
   npm ci
   npm run dev
   ```

5. Open [http://localhost:3000](http://localhost:3000). Create a tournament, then open its workspace through the setup link or at `/tournaments/<tournament-uuid>`.

The workspace lets you create/edit categories and participants, register participants in categories, and create/open matches. Names may be duplicated; one participant can enter multiple categories but only once per category.

`npm run build` checks a production build; `npm start` serves that build locally. `npm test` runs the application tests. For the existing local database assertions, run `npm ci --prefix supabase/tests/database` followed by `npm run test:database`; this uses an in-memory PGlite database, not a hosted project.

## Release pipeline

Pushes to `main` run the application tests, database assertions, a Next.js build and a Vercel production build before pending Supabase migrations and deployment. Releases are serialized and require explicit reconciliation of the target's migration history, credentials, and Vercel configuration. **Do not enable it against an existing database until following the complete [release setup and reconciliation instructions](docs/security-and-operations.md#4-deployment-and-release-operations)**; a manually applied migration may not be recorded in Supabase's history. Disconnect Vercel's Git integration to prevent automatic deployments bypassing these gates. A pipeline is not event-readiness or a no-data-loss guarantee.

## What works today

- **Persistent pool setup, one category at a time.** Choose rematches explicitly (yes or no), then choose either a maximum number of entrants per pool or an exact number of pools. The browser generates a deterministic, evenly balanced draft from the current registered roster, with best-effort club spreading; it is not guaranteed to be an optimal draw. You can move or swap entrants manually, save a draft, or finalize a version. Each pool must be nonempty, every registered entrant must appear exactly once, and the maximum-size/count choice is validated. Pool revisions and their history persist in Supabase. Registration changes do not silently rebuild saved pools.
- **Pool scheduling.** Scheduling is available only for a finalized pool revision that still matches the category roster. Enter one whole-number duration in seconds (1–2,147,483,647); the same duration is assigned to each match in that schedule. Each in-pool pair receives one distinct match, or two if rematches were selected; the second meeting reverses the A/B sides. Each schedule and its matches are persisted and linked to the pool revision. A later finalized pool revision can have a separate schedule; older schedules/matches remain in history.
- **Pool match operation and judge completion.** Open a scheduled match to operate its shared timer, score and cards. The judge workflow requires an explicit outcome selection (A wins, B wins, or no winner) and confirms the current displayed score before completing the match. The score does not infer the winner, and timer expiry does not complete the match. Completion is available early or after time expires; it records a separate result and does not pause the timer or lock timer, score or card controls. Later live scoreboard edits do not change the recorded result. No judge account or privileged role exists.
- **Pool result correction.** A completed scheduled pool match can receive a new versioned result with an optional reason; prior result versions remain visible in history. Only an explicit result correction changes the recorded result; it does not change the live timer, score or cards, or edit/progress an elimination bout.
- **Individual qualifier selection, separately persisted.** Selection is gated until the current finalized pool revision has a valid schedule and every scheduled pool match has both a completed match and a recorded result. The organizer chooses individual entrants from each pool; counts may differ and are not inferred from standings or rank. Duplicate selection and wrong-pool/category entrants are rejected. Zero qualifiers is not a settled competition rule, though the current interface allows an empty selection. Selections are versioned and tied to the pool/schedule/result snapshot.
- **Separate bracket draft.** After saving a qualifier selection, manually add/reorder slots and assign the selected entrants. Every selected entrant must appear exactly once; unselected entrants cannot be added. Unresolved slots are allowed and leave the draft incomplete. A slot can be explicitly marked as a bye; the optional third-place checkbox records intent only. Draft revisions persist separately from qualifier selections. This is a working editable draft, **not** an executable elimination bracket: it creates no elimination matches, does not resolve winner references, and does not advance participants.
- Workspace edits, pool revisions, schedule creation, pool result submission/correction, qualifier selection and bracket-draft saves use expected versions and idempotency IDs. Stale operations are rejected for review rather than silently overwritten.
- A pool schedule can be flagged for review when its source pool revision or registrations have changed. Existing scheduled matches are not rewritten. If a pool result changes after qualifier selection, the selection and dependent bracket draft are marked stale/need review; refresh and review before using the saved advancement data. There is no automatic result reconciliation or elimination-bout review path.
- Read persisted match snapshots; start, pause and reset timers; increment/decrement either A/B score; and record yellow, red or black cards. Score cannot go below zero; cards have no automatic effect. Reset pauses the timer and preserves scores/cards.
- Timer state is server-anchored and shared, without per-second database writes. The display ticks locally, continues below zero while running, and marks negative time. Reaching zero does not end a match or determine a result. UI snapshots are polled every 3 seconds. A stale/offline view disables controls; conflicting edits are rejected rather than silently overwritten.

## What is not implemented

There are no pool standings, ranking/high-score calculation, CSV export, or executable elimination bouts/progression. The saved qualifier list and bracket layout are organizer-authored setup data only. There are no elimination result records, winner-to-next-slot links, automatic byes/progression, or mechanism to flag a completed downstream **elimination** bout for review, because those bouts do not exist yet. If upstream corrections affect completed downstream elimination bouts in a future implementation, those completed bouts must not be rewritten automatically and should be flagged for review. The bracket draft's optional third-place setting is not a created bout. Competition-authority decisions still needed for ranking and elimination places are not implemented or inferred.

The current review flags are limited to stale pool setup/schedule/registration context and qualifier/bracket-draft data whose pool, schedule, or result snapshot no longer matches. Timer, score and card controls remain available after pool-match completion; changes to those live values do not change the separately recorded result. Only explicit result correction appends a result revision. A pool schedule remains historical if pools or registrations later change; no automatic rescheduling or downstream reconciliation occurs. Handling of changes affecting not-completed downstream elimination bouts is also not implemented.

Deletion/withdrawal, match-to-category/participant associations outside scheduled pool matches, Realtime subscriptions, authenticated access, offline-authoritative mode, event runbook, privacy review, and deployment/event readiness are not implemented.

## Access and data warning

There is **no sign-in, authentication, authorization, or roles**. Anyone who can reach the app can create tournaments and matches. Anyone with a tournament workspace link can read and edit categories, participants, registrations, pool setup, schedules, pool results, qualifier selections and bracket drafts; anyone with a match link can operate its timer, score and cards and complete/correct a scheduled pool result. IDs/URLs are not access control. The migrations grant anonymous execution intentionally to public RPC functions; direct access to private tables is revoked, but that does not make the public RPC data private. Public access is not privacy, legal, or security approval.

Do not expose real participant or other personal data and do not use this prototype to run a real event. Use only a disposable development project, HTTPS for remote projects, and a publishable/legacy anon key. Never put a secret/service-role key in `.env.local`, browser code, source control, or a public environment variable. Do not assume the project is protected merely because the data tables are in a non-exposed schema: the public RPC operations are deliberately open.

## Validation status

The locked PGlite harness applies all migrations and runs five SQL assertion scripts in [`supabase/tests/database`](supabase/tests/database). Its results are not evidence of hosted Supabase or browser end-to-end correctness.

Real Supabase migration/RPC behavior, browser end-to-end behavior, and concurrent multi-session behavior have not been verified unless each is personally verified in the environment used to assess this repository. A local build or source review alone does not establish real-service correctness, browser behavior, or concurrency readiness.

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
