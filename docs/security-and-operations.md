# Security, privacy, and operations

Security and operational controls are part of the design, not post-launch tasks. MVP permissions are universal among users who have access: everyone can edit, with no roles and no judge-only authorization. Whether users authenticate or access is public, anonymous, or link-based remains open. Do not equate an access URL/ID with protection; use trusted access until an unauthenticated internet deployment has been secured.

## 1. Identity, authentication, and authorization

**Open:** how users obtain access (authentication, public, anonymous, or link-based), what privacy and publication boundaries apply, and whether individual identities are established. The MVP has no role distinctions: every user who has access may perform the same edits, including the judge result workflow.

The same permission baseline applies to all users with access. A judge’s score decision is a workflow, not a privileged role. Authentication and public/anonymous deployment are not yet specified; until access is secured, recommend trusted access only. Where authentication is later selected, preserve future authorization/RLS boundaries without adding role restrictions by assumption. Audit and command handling may retain available session/event attribution, but must not assume individually known identities. Ring assignment or a tournament/match URL is not itself proof of authorization.

Enforce authorization at both layers:

- Next.js trusted command handlers validate input, access boundary, state, and return safe errors. Do not require a role check for MVP edits.
- Postgres grants and RLS protect exposed tables even if a browser bypasses the intended UI. Enable RLS on every exposed table; grants and policies are both required. [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security).
- Narrow privileged database functions to specific actions and validate caller context. If a service-role key is used server-side, treat it as RLS-bypassing: never accept client-supplied user/tournament identity as proof, validate authorization before every call, keep key server-only, and log its use. Prefer user-context/RLS-compatible operations where practical.
- Realtime subscriptions must follow the configured access boundary and be filtered to data the subscriber may read. Test relevant anonymous/authenticated contexts and multiple tournaments once the access model is decided; RLS must not silently impose different edit permissions on users.

No tournament result, card, timer, or draw mutation should be possible through a general table write available to an untrusted browser. Avoid exposing service-role secrets, database credentials, signing secrets, or auth tokens in source control, logs, URLs, browser bundles, or error responses.

## 2. Abuse resistance and integrity

- Validate all input server-side with strict schemas, bounds, allowlisted state transitions, and relationship checks.
- Use row locks/version checks/idempotency keys and database constraints to resist concurrent commands and retries.
- Rate-limit authentication, tournament discovery, public reads, and writes as appropriate; establish actual thresholds after load testing and provider capability review.
- Make consequential changes auditable: server timestamp, action, subject, version, result reference, and correction reason where approved; retain available session/event attribution without requiring individual identity. Protect logs from alteration.
- Do not accept client clock timestamps or client-asserted judge identity. Server assigns authoritative time; the judge decision is a workflow field/event, not a privileged account.
- Prevent enumeration: random unguessable IDs are not authorization. Public/link/anonymous access policy remains open; error responses should not disclose existence of private tournaments if such access boundaries are configured.
- Add CSRF protections as appropriate for the chosen session/cookie pattern; review CORS, content security, secure headers, dependency updates, and secret rotation before launch.
- Threat model result tampering, shared-device exposure, malicious input, duplicate command retries, concurrent edits, insecure access URLs, and compromised deployment credentials. Do not invent role escalation protections for roles that do not exist in the MVP.

## 3. Privacy and data minimization

Participant name, club, category, and competition record are personal data in context. Collect only data necessary for event operation; do not add birth date, contact details, medical information, or identity documents without a new requirement and privacy review.

**Open:** applicable jurisdiction and controller/processor roles, lawful basis/notice/consent needs, public publication of names/clubs/results/cards, retention duration, deletion/correction requests, minors’ participation requirements, and cross-border hosting constraints. Obtain appropriate event-owner/legal guidance before production.

Proposed controls: apply event-approved privacy boundaries to draft and contact-like information without assuming role-specific audiences; make public score views opt-in/configurable only after policy approval; avoid logging participant names unnecessarily; define retention/archive and tournament deletion behavior; provide a correction contact path. CSV download of a current tournament snapshot is confirmed for all users with tournament access, but fields, records, redaction, privacy boundaries, and any file-retention policy must be approved explicitly. Do not imply that public result publication or export is automatically lawful because the tournament is public.

Treat every downloaded CSV as a disclosure/copy of personal and event data. CSV download is accessible on the same basis as tournament editing for users who have access; do not create a role-only export restriction. Apply the still-open access and privacy/field boundaries at the trusted server boundary. Prefer streaming without retaining a generated copy unless retention is approved, prevent unintended caching/sharing, use secure transport, and audit the export event without logging file contents. Include incomplete/provisional/final status accurately and exclude unapproved fields. See [Open question Q23](open-questions.md) for decisions.

CSV consumers may interpret untrusted cells as formulas. Follow [OWASP CSV Injection guidance](https://owasp.org/www-community/attacks/CSV_Injection), including its warning that Excel can strip protective quoting/escaping after save and reopen and that tab-prefix protection changes underlying data. There is no universal safe CSV transformation for all spreadsheets and machine consumers; approve supported spreadsheet targets and document the security/fidelity tradeoff. Preserve Unicode and use correct CSV quoting, but do not claim that syntax escaping alone prevents formula injection.

## 4. Deployment and release operations

- Isolate development, staging, and production Supabase projects and Vercel environments. Use least-privilege per-environment credentials.
- Keep secrets in provider-managed environment variables; separate preview and production scope. Verify production builds never expose server-only values.
- Apply reviewed, versioned database migrations in a controlled release, with backup and rollback plan. Test RLS, triggers/functions, and Realtime publication configuration in staging.
- Pin server functions near the database region to reduce round-trip latency; verify cold-start/connection behavior and connection pooling configuration under representative load.
- Before tournament day: freeze nonessential changes; deploy/test using a staging rehearsal; confirm HTTPS/domain and chosen access model, RLS visibility, all ring devices, clock accuracy assumptions, timer boundary tests, concurrent-edit conflict handling, result commit and correction workflow, backup status, and staff runbook.
- Monitor server errors, database availability/latency, command failures/conflicts, realtime subscription failures, and event latency without logging secrets or unnecessary participant data. Define who receives alerts and a severity/escalation path.

Vercel Functions documentation describes request-driven functions and regional control; do not rely on them as a continuous background timer process: [Vercel Functions](https://vercel.com/docs/functions).

## 5. Backup, recovery, and continuity

Choose and document recovery-point objective (acceptable data loss) and recovery-time objective (acceptable outage) with the event owner. Do not imply these are guaranteed by a hosting plan.

Supabase documents backup availability and restore behavior by project/plan, and notes database backups do not include Storage API objects. Confirm the selected project’s current backup configuration and retention in official docs and dashboard: [Database Backups](https://supabase.com/docs/guides/platform/backups). If required, maintain tested off-site logical exports and/or evaluate point-in-time recovery. Never assume a backup is restorable until a restore rehearsal succeeds.

Run a restore drill into a separate project before a consequential event. Verify migrations, access configuration, RLS and Realtime setup, tournament IDs, results, cards, and audit records. Define a responsible person and procedure; restoring a project may entail downtime and changing environment endpoints.

If venue internet, Vercel, or Supabase is unavailable, the online-first system cannot guarantee new authoritative updates. Operators should see a prominent unavailable/stale status and stop recording unacknowledged changes as official. A manual backup procedure and later reconciliation require event-owner approval. Do not promise seamless offline mode.

## 6. Capacity and reliability validation

The product scale is 1–20 rings and roughly 2–3 viewers per ring plus operators. Load tests must simulate all rings active at once, timer commands, score/card changes, multiple viewers per ring, subscriptions, reconnections after an outage, and result-finalization bursts.

Measure:

- authoritative command success/error/conflict rate and p50/p95/p99 latency;
- snapshot-to-visible update latency and reconnect convergence;
- database connection/CPU/IO headroom and Realtime delivery behavior;
- duplicate/retried commands and exact-once logical outcomes;
- expiry handling when no clients are connected and when a client reconnects after deadline.
- CSV snapshot completion/error rate, latency and resource use under concurrent scoring, end-of-event bursts, maximum configured volume, and proof that no limit or serialization failure yields a silently partial “successful” download.

Agree numeric service/latency and export-volume targets before sign-off. “Internet available” does not guarantee venue Wi-Fi quality, provider availability, or low latency. Provide a smoke-test checklist and escalation contact for event day.

## 7. Accessibility, device safety, and operational UX

Follow the accessibility target in [Requirements and workflows](requirements-and-workflows.md). Edit mode should visibly distinguish “saved,” “pending,” “stale,” and “failed”; protect against accidental double taps and wrong-match operation; display tournament/match/ring identity persistently; and make destructive/corrective actions deliberate. Shared devices should support appropriate session/device safety once authentication is specified and avoid leaving sensitive tournament views unattended.

## 8. Incident response and audit

Maintain a runbook for suspected wrong result, unauthorized change, leaked session/key, provider outage, and incorrect draw. First preserve evidence and stop unsafe progression; do not delete records to hide an error. Revoke compromised sessions/secrets, restrict access, notify the accountable tournament owner, and use approved correction/restoration process. Legal notification duties depend on jurisdiction and need review.
