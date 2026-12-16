# Security, privacy, and operations

Security and operational controls are part of the design, not post-launch tasks. The product user decided on 2026-12-16: all data is publicly readable/editable for now, with no authentication or authorization, no roles and all edits allowed at any time. Public access means public personal data and is not privacy compliance. Do not use or deploy live personal data before applicable obligations are approved; these product decisions are not legal approval.

**Current implementation warning:** this repository contains a public tournament workspace, pool setup/scheduling/result workflow, qualifier selection and bracket-draft workflow, and shared-match slice—not the complete controls described below. Six ordered SQL migrations put data in a non-exposed schema and permit anonymous execution of public RPC functions; API routes validate requests and use only a publishable/legacy anon key. Apply only the unapplied migrations, in filename order; see the [README](../README.md#run-locally). There is no sign-in, authorization, roles, privacy approval, operational event process, or confirmed hosted/real Supabase browser or concurrent-session test. Anyone able to reach the app can create and edit tournaments, pool setup, pool results and advancement drafts through their links. Do not deploy with real personal data or use for a live event.

## 1. Identity, authentication, and authorization

**Product decision:** tournament data is publicly readable and editable, with no authentication or authorization, no privileged judge role, and no roles. This is not a privacy or deployment approval.

**Implemented slice:** public RPC functions make tournament/match creation, workspace reads/commands, pool revision and schedule operations, scheduled pool-result completion/correction, qualifier selection, bracket-draft operations, match reads, and timer/score/card commands available to the anonymous Supabase role. These operations can be called without identifying a user; tournament and match links are not secrets. Private tables and helper functions have direct grants revoked. The workspace is publicly readable/editable. There is no deletion/withdrawal or role control. A saved bracket draft is not executable elimination or authorization protection.

A judge’s score decision is a workflow only. A tournament/match URL or random identifier is not protection. Public access makes participant names, clubs, categories, results, cards and other stored records public personal data when real people are involved. It does not establish privacy compliance: applicable privacy approval is required before using real participant data.

Security and integrity controls are still appropriate even without auth or roles:

- Next.js trusted command handlers validate schemas, tournament/category scope, state, payload bounds, idempotency and match/stage versions, and return safe errors.
- Postgres constraints and narrow transaction-safe functions protect referential integrity and prevent generic browser writes from corrupting state.
- Use version checks, idempotency and audit history to resist stale overwrites and duplicate/retried actions.
- Keep database credentials and any future service credentials server-only; never expose secrets in URLs, browser bundles, source control or logs.
- Authentication, RLS and role-based authorization are future access-control work, not current requirements. The current migration does use grants: it revokes direct table/schema access and grants anonymous execution on the specific public RPC functions. If roles or private/public boundaries are approved later, document and test them explicitly rather than implying that they exist now.

## 2. Abuse resistance and integrity

- Validate all input server-side with strict schemas, bounds, allowlisted state transitions, and relationship checks.
- Use row locks/version checks/idempotency keys and database constraints to resist concurrent commands and retries.
- Apply rate or abuse limits to public reads and writes as appropriate; establish thresholds after load testing and provider capability review. Do not describe these limits as authentication or role authorization.
- Make consequential changes auditable: server timestamp, action, subject, version, result reference, and correction reason where approved; retain available session/event attribution without requiring individual identity. Protect logs from alteration.
- Do not accept client clock timestamps or client-asserted judge identity. Server assigns authoritative time; the judge decision is a workflow field/event, not a privileged account.
- Random unguessable IDs are not authorization. If a future approved privacy boundary includes private tournaments, prevent their enumeration.
- Add CSRF protections as appropriate for the chosen session/cookie pattern; review CORS, content security, secure headers, dependency updates, and secret rotation before launch.
- Threat model result tampering, shared-device exposure, malicious input, duplicate command retries, concurrent edits, insecure access URLs, and compromised deployment credentials. Do not invent role escalation protections for roles that do not exist in the MVP.

## 3. Privacy and data minimization

Participant name, club, category, and competition record are personal data in context. Collect only data necessary for event operation; do not add birth date, contact details, medical information, or identity documents without a new requirement and privacy review.

**Open:** applicable jurisdiction and controller/processor roles, lawful basis/notice/consent needs, public publication of names/clubs/results/cards, retention duration, deletion/correction requests, minors’ participation requirements, and cross-border hosting constraints. Obtain appropriate event-owner/legal guidance before production.

Prior guidance recommends data minimization and legal/privacy review. That remains separate from the current public-read/public-edit baseline and does not imply that private-by-default access exists. Avoid unnecessary personal data and logs; obtain legal/privacy guidance on publication, notices and retention. CSV follows the same public access baseline; fields, redaction, privacy and retention require approval. Public access does not make publication or export lawful.

Treat every downloaded CSV as a disclosure/copy of personal and event data. It shares the public editing baseline; do not create a role-only export restriction. The user recommended approved tournament, participant, match, card and result records, status and version, and proposed no retention; exact fields, privacy, spreadsheet fidelity, limits and retention remain open. Prevent unintended caching/sharing, use secure transport, and avoid logging file contents. See [Q23](open-questions.md).

CSV consumers may interpret untrusted cells as formulas. Follow [OWASP CSV Injection guidance](https://owasp.org/www-community/attacks/CSV_Injection), including its warning that Excel can strip protective quoting/escaping after save and reopen and that tab-prefix protection changes underlying data. There is no universal safe CSV transformation for all spreadsheets and machine consumers; approve supported spreadsheet targets and document the security/fidelity tradeoff. Preserve Unicode and use correct CSV quoting, but do not claim that syntax escaping alone prevents formula injection.

## 4. Deployment and release operations

### Main-branch release setup

The GitHub Actions workflow `.github/workflows/release.yml` runs only on pushes to `main`. With Node 24.15.0 it installs both lockfiles using `npm ci`, runs the existing Node tests and all five SQL assertion files through the in-memory PGlite harness, and builds Next.js without deployment credentials. It then builds a Vercel production artifact, applies pending Supabase migrations, and deploys that exact prebuilt artifact. It fails closed if release credentials or the project-specific reconciliation acknowledgement are missing. PGlite is not hosted Supabase: test on a separate disposable Supabase project as well.

Before enabling releases, an authorized operator must:

1. Use **only a disposable prototype project with synthetic data**. This application must not be used with real personal data or live events. Protect `main`, limit who can edit workflows, secrets and the `production` GitHub environment, and restrict deployment tokens to the intended projects. Optionally require reviewers for that environment. Environment approval occurs before the job, including tests.
2. In Vercel, create/select the intended project and **disconnect its Git repository in Project Settings → Git**. Confirm that a Git push no longer creates a Vercel deployment; otherwise it can bypass the workflow gates. Remove or restrict any other independent deploy hooks, manual deploys or automation that could target the same production domains/database. Configure the Vercel project to use the repository root, Next.js and Node 24, and configure its production server-side environment variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for the *same* target Supabase project. Use a publishable/legacy anon key, never a service-role key. Check these values and settings after changes. `vercel pull` caches available production configuration on the ephemeral runner; never print or upload `.vercel`. Prebuilt deployments do not have Vercel system environment variables at build time; verify any future use of them separately.
3. Configure the GitHub repository's **production environment secrets**: `VERCEL_TOKEN` (a Vercel token authorized for the project), `VERCEL_ORG_ID` (team/account ID), `VERCEL_PROJECT_ID`, `SUPABASE_ACCESS_TOKEN` (a Supabase CLI personal access token with required project permissions), `SUPABASE_PROJECT_REF` (target project ref), and `SUPABASE_DB_PASSWORD` (that project's database password). Use provider dashboards/project settings to obtain IDs, and rotate credentials if exposed. These credentials are for deployment, not tests. Do not put credentials in the repository or logs.
4. **Reconcile migration history before creating the acknowledgement**, even for a newly created database. Freeze other schema changes and releases. Confirm the exact project ref and take and verify an appropriate backup/restore point. Using the checked-out intended `main` commit and its pinned CLI (`npm ci`), authenticate locally via `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` in the shell or the CLI's secure login, then run:

   ```sh
   npm exec -- supabase link --project-ref YOUR_PROJECT_REF
   npm exec -- supabase migration list --remote
   npm exec -- supabase db push --remote --skip-vault --dry-run
   ```

   Compare the list, actual schema/functions/grants, provider logs and deployment records with **every** SQL file under `supabase/migrations`, in filename order. Manually applied SQL may be absent from `supabase_migrations.schema_migrations`; the CLI cannot infer that it ran. Verify the actual effects of each migration, not merely the presence of some objects. The expected state is an exact applied prefix followed by an unapplied suffix, with no unknown remote versions or drift. A fresh, genuinely empty project has an empty prefix. If anything is uncertain, partially applied, modified, out of order or differs from the intended SQL, **stop**; investigate and make a separately reviewed reconciliation plan. Do not reset a shared database, blindly repair history, use `--include-all`, or rerun SQL to find out.

   Only for each migration independently proven to have been fully applied but missing from history, record its exact timestamp without executing the SQL (replace the example with the verified timestamp; repeat only as appropriate):

   ```sh
   npm exec -- supabase migration repair --remote --status applied 20261216150000
   ```

   `repair` changes history only; it neither runs nor reverses migration SQL. Re-run `migration list --remote` and the dry run above. Confirm the listed pending migrations are *exactly* the known unapplied suffix, reviewed and tested on a disposable project. Never mark an unapplied migration as applied. See [Supabase migration history and repair](https://supabase.com/docs/guides/deployment/database-migrations#diagnosing-and-fixing-sync-errors).
5. Only after that verification, set the GitHub `production` environment **variable** `SUPABASE_HISTORY_RECONCILED_REF` to the exact target project ref. It must equal the `SUPABASE_PROJECT_REF` secret; the workflow deliberately refuses to deploy if either is missing or they differ. If the target changes, clear the acknowledgement, repeat reconciliation for the new target and update Vercel configuration. This acknowledgement is an operator attestation, not automatic drift detection. Trigger a push to `main` and observe all steps and the resulting deployment; no live service deployment has been verified by this repository.

The workflow serializes runs with a bounded GitHub concurrency queue, without cancelling a running migration; queued runs can be cancelled if the queue is full, and queue order is not guaranteed. It checks that the tested SHA is still the tip of `main` before migrating and again before deploying, so obsolete runs fail rather than intentionally deploy old code. A push can still race a check; monitor releases and do not treat these checks as an atomic branch/deployment lock. An already-running release is not cancelled when another push arrives. Keep all other database/deployment actors coordinated outside this workflow.

The pinned Vercel CLI dependency tree has npm audit advisories, including [a critical `tar` decompression denial-of-service advisory](https://github.com/advisories/GHSA-23hp-3jrh-7fpw). Vercel's dependencies pin `tar` versions, and the current non-forced `npm audit fix` does not update them. Although `tar` 7.5.19 fixes that critical advisory, 7.x still has other high-severity advisories; forcing a different version outside the CLI's pinned dependencies has not been validated as compatible. Review upstream CLI updates and the complete audit before releases; keep runners ephemeral and inputs trusted. A production-only audit is not a substitute for reviewing deployment tooling.

Supabase `db push --remote --skip-vault --yes` compares local migrations to its remote history and runs pending migrations in order; it does not reconcile manually applied SQL. Do not edit previously applied migration files, bypass history checks or make untracked remote schema changes. Review every future migration for data retention, lock duration, compatibility with both old and new app versions, and safe retry; test against a representative disposable copy. The old application can serve traffic while migrations run, and a migration or deploy may fail after some database changes have succeeded. Neither Vercel rollback nor rerunning a job reverses database changes. On any failure or unexpected history, stop releases, inspect both actual state and migration history, and use a reviewed forward fix or tested restore before retrying. Restores can lose writes since the recovery point and require downtime; zero data loss is not guaranteed.

- Isolate development, staging, and production Supabase projects and Vercel environments. Use least-privilege per-environment credentials.
- Keep secrets in provider-managed environment variables; separate preview and production scope. Verify production builds never expose server-only values.
- Apply reviewed, versioned database migrations in a controlled release, with backup and rollback plan. Test the current database constraints/functions and, if introduced, Realtime publication. The existing anonymous RPC grants are intentional; RLS and role-based access behavior are future-only unless later approved.
- Pin server functions near the database region to reduce round-trip latency; verify cold-start/connection behavior and connection pooling configuration under representative load.
- Before tournament day: freeze nonessential deployment changes, not tournament edits; deploy/test using a staging rehearsal; confirm HTTPS/domain, public editing and approved privacy handling, RLS visibility, ring devices, timer tests, conflicts, correction workflow, backups and staff runbook.
- Monitor server errors, database availability/latency, command failures/conflicts, realtime subscription failures, and event latency without logging secrets or unnecessary participant data. Define who receives alerts and a severity/escalation path.

Vercel Functions documentation describes request-driven functions and regional control; do not rely on them as a continuous background timer process: [Vercel Functions](https://vercel.com/docs/functions).

## 5. Backup, recovery, and continuity

Choose and document recovery-point objective (acceptable data loss) and recovery-time objective (acceptable outage) with the event owner. Do not imply these are guaranteed by a hosting plan.

Supabase documents backup availability and restore behavior by project/plan, and notes database backups do not include Storage API objects. Confirm the selected project’s current backup configuration and retention in official docs and dashboard: [Database Backups](https://supabase.com/docs/guides/platform/backups). If required, maintain tested off-site logical exports and/or evaluate point-in-time recovery. Never assume a backup is restorable until a restore rehearsal succeeds.

Run a restore drill into a separate project before a consequential event. Verify migrations, access configuration, RLS and Realtime setup, tournament IDs, results, cards, and audit records. Define a responsible person and procedure; restoring a project may entail downtime and changing environment endpoints.

If venue internet, Vercel, or Supabase is unavailable, the online-first system cannot guarantee new authoritative updates. Show unavailable/stale status and do not claim unacknowledged changes are saved. Use paper fallback followed by reviewed reconciliation; event-specific procedure and reviewers still need agreement. Do not promise seamless offline mode.

## 6. Capacity and reliability validation

The product scale is 1–20 rings and roughly 2–3 viewers per ring plus operators. Load tests must simulate all rings active at once, timer commands, score/card changes, multiple viewers per ring, subscriptions, reconnections after an outage, and result-finalization bursts.

Measure:

- authoritative command success/error/conflict rate and p50/p95/p99 latency;
- snapshot-to-visible update latency and reconnect convergence;
- database connection/CPU/IO headroom and Realtime delivery behavior;
- duplicate/retried commands and exact-once logical outcomes;
- negative timer and recommendation behavior when unattended and after reconnect, without automatic match-state changes.
- CSV snapshot completion/error rate, latency and resource use under concurrent scoring, end-of-event bursts, maximum configured volume, and proof that no limit or serialization failure yields a silently partial “successful” download.

Agree numeric service/latency and export-volume targets before sign-off. “Internet available” does not guarantee venue Wi-Fi quality, provider availability, or low latency. Provide a smoke-test checklist and escalation contact for event day.

## 7. Accessibility, device safety, and operational UX

Target current major mobile/tablet browsers, keyboard operation and WCAG 2.2 AA at release, subject to testing. Edit mode should distinguish “saved,” “pending,” “stale,” and “failed”; protect against accidental double taps and wrong-match operation and display match identity. Avoid leaving sensitive views unattended.

## 8. Incident response and audit

Maintain a runbook for suspected wrong result, tampering, leaked session/key, provider outage, and incorrect draw. Since the MVP has no authenticated identities or roles, attribution may be limited to available event/session context. First preserve evidence and stop unsafe progression; do not delete records to hide an error. Revoke compromised secrets, notify the accountable tournament owner, and use an approved correction/restoration process. Legal notification duties depend on jurisdiction and need review.
