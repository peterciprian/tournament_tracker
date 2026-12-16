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
