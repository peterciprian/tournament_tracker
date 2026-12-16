# System architecture

## 1. Goals and constraints

**Product direction:** Next.js, managed Supabase, and Vercel; internet is expected at a venue; the intended event scale is 1–20 rings, 2–3 viewers per ring plus operators. The full tournament requirements remain future scope.

**Implemented now:** a Next.js UI and API routes, six ordered Supabase Postgres migrations, tournament/category/participant/registration state, persistent pool revisions and schedules, pool match completion/correction, persisted individual qualifier selections, separate bracket drafts, and shared match timer/score/card operations. The workspace and these screens use polling/request reads, not Realtime. There is no authentication or authorization; anonymous RPC use is explicitly granted. See [Data and realtime](data-and-realtime.md) and the [README setup](../README.md#run-locally). No hosted/real Supabase browser or concurrent-session testing is confirmed.

**Not implemented:** deletion or withdrawal, executable elimination bouts/progression, standings/rankings, CSV export, or Realtime subscriptions. The current bracket workflow saves only manual draft slots, explicit byes and third-place intent. Pool match result handling exists, but elimination result/adjudication handling and review flags for completed downstream elimination bouts do not. Remaining architecture in this document is a proposal unless stated otherwise.

**Architectural goals:** one authoritative committed state; simple recovery from missed realtime updates; no long-running timer process; auditability of outcomes; low operational burden; retain an explicit future access-control boundary without assuming roles or individually known users.

**Not a goal for initial release:** offline-authoritative score entry, real-time guarantees during loss of venue internet, or automatic interpretation of unspecified HEMA rules.

## 2. Proposed logical shape

```text
Browser (Next.js UI)
  ├─ poll Next.js match snapshot API (every 3 seconds)
  └─ send commands to Next.js Route Handler
          ├─ validate request and expected version
          └─ Supabase Postgres RPC
                 └─ authoritative tournament/match/timer/score/card state
```

The diagram above is the implemented request/polling slice. Realtime subscriptions, elimination result projections/progression, calculations, and a complete tournament data model remain planned.

This is a logical design, not an instruction to expose privileged Supabase credentials to the browser. The product user decided on 2026-12-16 that all data is publicly readable/editable for now, with no authentication or authorization, no roles and all edits allowed at any time. A URL or ID is not protection. Public access means public personal data and does not establish privacy compliance. Do not use or deploy live personal data before applicable obligations are approved. Preserve validation, concurrency control and history without assuming individually known identities.

### Responsibilities

- **Next.js App Router UI:** organizer setup, operator controls, scoreboard view, form validation, accessible drag/drop alternatives, connection state, and rendering. Use Server Components for initial read-heavy shells where useful and Client Components only for interactive controls/subscriptions. Keep scoring commands explicit and server validated.
- **Next.js Route Handlers / Server Actions:** request/response command boundary, schema validation, access-boundary checks as configured, idempotency handling, safe error responses, and region placement near the Supabase database. They are request-driven; not timer workers.
- **Supabase Postgres:** source of truth for implemented tournaments, participants, pool revisions/schedules, scheduled pool matches/results, qualifier selections, bracket drafts, timers, scores, cards and relevant revision history. Constraints and transactions enforce implemented invariants. Executable elimination matches/progression, standings and calculations are future scope.
- **Supabase Realtime:** low-latency notification channel for committed changes. Notifications are hints to refresh/apply a versioned update, not a durable event log or sole source of truth.
- **Supabase Auth:** an optional future identity/session service; the current decision is no authentication or authorization at all. Any future identity or role design must be presented as a new decision and must not be described as present MVP behavior.
- **Vercel:** deploy Next.js UI and request-driven handlers; configure function region near the Supabase project and verify latency. Do not depend on a request function staying alive to run a bout timer.

## 3. Technology rationale and official references

- Next.js App Router provides file-system routing and composition with Server and Client Components; it is a suitable framework for organizer pages plus interactive ring screens. Use documented primitives rather than treating server-rendering as authorization. [App Router](https://nextjs.org/docs/app), [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components).
- Supabase provides managed Postgres, Auth, and Realtime. Postgres supports transactions/constraints for atomic result handling; Realtime Postgres Changes can deliver database changes to subscribed clients when publication and read permissions are configured. [Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes), [database functions](https://supabase.com/docs/guides/database/functions).
- Supabase grant/RLS controls are documented for any future authenticated or role-based boundary. They are not current MVP authorization; integrity currently comes from server validation, constraints and transactions. [RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security).
- Vercel Functions are request-driven server functions and support regional configuration; that model is compatible with transactional commands, not a continuously running match clock. [Vercel Functions](https://vercel.com/docs/functions).

These are platform capability references, not a guarantee of current limits, availability, pricing, or suitability under a particular plan. Recheck docs and test the selected configuration before launch.

## 4. Command and query boundary

**Proposed command path:** client sends a typed action with tournament ID, match ID, expected match version, unique idempotency key, and action payload. Where identity/session is configured, carry it through the access boundary; do not require a judge role or individually known identity for the score workflow. Server validates access, scope, payload, and state, then calls one transaction-safe Postgres operation. A successful response contains authoritative current state and version. Do not expose a generic “update any match column” endpoint.

Implemented commands include timer transitions, score/card changes, scheduled pool-result completion/correction, pool revision saves, pool schedule creation, qualifier-selection saves and bracket-draft saves. Version/idempotency checks reject stale or duplicate requests. Pool completion is a judge action that records an explicit separate result; it does not pause the timer or lock timer/score/card controls. Later live scoreboard edits do not change the recorded result; only an explicit result correction changes it. A pool schedule uses an explicitly saved rematch choice and a duration entered for that schedule; each pair gets one match or two reversed-side meetings. After every scheduled pool match is completed, users explicitly select individual qualifiers and separately save a bracket draft. No elimination match creation, draw execution, winner advancement, standing calculation or completed-downstream-elimination review is implemented. Multiple categories and duplicate names are valid.

**Current query path:** read versioned snapshots through request/polling routes. The UI can report stale pool schedule context and stale qualifier/draft snapshots when their source pool/schedule/results no longer match. **Proposed future query path:** subscribe to relevant tournament/match changes rather than broad tables. Pool standings, elimination resulting places, and high-score remain distinct calculation work; none is currently computed. Pool standings and elimination resulting places use wins higher, points given higher, then points received lower; equal standings remain tied. High-score precedence and unresolved rules are described in [Tournament rules](tournament-rules.md).

### Tournament CSV snapshot

**Confirmed user capability:** any user can request a downloadable CSV snapshot at any time, especially at event completion, under the public editing baseline. Privacy boundaries remain open. The user recommended approved tournament, participant, match, card and result records, status and version, and no proposed retention. This is not a backup or restore mechanism.

**Proposed design:** expose a dedicated server-side export handler/action; do not build the file by combining browser caches, Realtime messages, or separately paginated reads that can observe different commits. The trusted server checks the configured tournament access boundary and approved privacy policy, then obtains the complete approved record set and its related calculations from one read-only database transactionally consistent snapshot (for example, a PostgreSQL repeatable-read transaction; see [transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html)). CSV serialization and response construction use that captured snapshot. If large data requires asynchronous generation, the job must retain the same snapshot/revision semantics, recheck authorization before delivery, and never silently truncate or label a partial file successful.

The file must unambiguously identify snapshot time and time-zone convention, CSV format/schema version, record type, and record status. It preserves heterogeneous category, match, card, participant, and calculation lifecycles rather than flattening them into an apparently uniform row type. It may include approved rankings only when available, retaining provisional/incomplete/review/final status and scope; it must not convert provisional values to official results or infer missing results. Exact included record types, columns/layout, fields, access and redaction policy, spreadsheet targets, volume limits, and retention are explicit open decisions in [Open questions](open-questions.md).

Use standards-conformant CSV quoting/escaping and preserve Unicode. Mitigate spreadsheet formula injection for untrusted text, but document that spreadsheet-safe prefixes can alter the underlying text and that there is no universal safe transformation for every spreadsheet and downstream consumer; follow the tradeoffs in [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection). See [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180) for common CSV structure and MIME type, and [Next.js Route Handlers](https://nextjs.org/docs/app/api-reference/file-conventions/route) for the request/response boundary. Do not expose private fields or privileged database credentials through the client.

The export reflects committed state at its snapshot point. A timer deadline may have passed while the match remains running and the timer is negative; do not invent an expiry-driven match-state transition. Database, consistency, serialization, or limit failures are explicit; no partial or stale file is presented as current.

The high-score combines pool and elimination with the confirmed order above. Equal standings remain tied. Obtain competition-authority examples before implementing a final high-score or inventing elimination-place interpretation. Represent provisional and final status explicitly; preserve prior calculations and source revisions and flag corrections for review. All users should converge on the same committed revision.

## 5. Match state machine (proposed)

For the implemented pool workflow, the judge records completion/result separately from timer state: a match can be completed while its timer is still running, and the timer/score/card controls remain operable. The following is a proposed bout lifecycle, not a timer transition: `scheduled → ready → running ↔ paused`, with a separate judge-recorded completion/result marker.

Additional controlled states: `cancelled`/`voided` and `requires_review` for explicit corrections. The rules owner must approve exact names and allowed transitions.

- A match can only start from a permitted ready state.
- Pause/resume applies only when running/paused respectively.
- Time expiry and score threshold are recommendations only; neither changes match state or automatically starts adjudication. A running timer continues negative.
- Adjudication may occur early or after a recommendation. For scheduled pool matches, completion records an explicit result; timer, score and card edits remain available afterward and do not change that result. Changing the result requires an explicit correction. Preserve history.
- A future upstream correction must not automatically rewrite an already completed downstream elimination bout; flag the affected bout/path for review when that workflow is implemented. There are no executable elimination bouts or such review flags now.
- Completion means a user with tournament access has completed the judge workflow and the result/advancement transaction has committed; no judge-only authorization is assumed.
- An invalid transition is rejected with a conflict response and the latest version, not coerced.

Timer race resolution, no-client expiry, and atomic result progression are specified in [Data and realtime](data-and-realtime.md).

## 6. Deployment topology and environment separation

**Proposed:** separate development, staging/test event, and production Supabase projects and Vercel environments. Apply versioned SQL migrations to each; never test schema-changing migrations against a live event project. Pin Vercel server functions close to the database region. Use separate keys/secrets per environment. A production event should have a named owner, deployment change freeze, documented rollback/restore process, and a pre-event smoke test. Tournament edits remain allowed.

Do not assume preview deployment secrets or production database access are safe by default; explicitly configure environment scopes. Keep service-role credentials only in trusted server environment and never in public `NEXT_PUBLIC_*` variables or client bundles.

## 7. Capacity and performance approach

The stated event size is modest in users but may produce simultaneous score events on many rings. The design should isolate contention by match row, index tournament/stage/match foreign keys and subscription filters, avoid polling each second, and send compact versioned updates. Estimate realistic peak write frequency with event organizers, then load-test 20 concurrently active rings with viewers and reconnect bursts. Record target latency/availability budgets as open operational decisions, not assumed provider guarantees.

## 8. Failure model

- **Realtime unavailable:** show stale/connecting indicator, fetch authoritative snapshot with bounded retry/backoff, keep command submission explicit. Realtime failure is not proof that a write failed; inspect idempotency record/result before retry.
- **Request timeout after commit:** retry same idempotency key; server returns the original outcome.
- **Concurrent update by equally permitted users:** reject stale expected version and show latest committed state; edits are not prioritized by role.
- **No connected client at timer expiry:** the deadline can be derived later without changing match state. No scheduled notification or scheduler is required; no automatic match end or adjudication occurs.
- **Database/hosting outage or venue internet loss:** display unavailable state and stop claiming that edits are saved. Use paper fallback followed by reviewed reconciliation; initial release has no authoritative offline mode.
- **Pool result correction (implemented):** append a result revision; this changes the recorded result, not live timer/score/card state. Those controls remain available after completion, and later scoreboard edits do not change the recorded result. If a qualifier selection exists, a changed result fingerprint marks it and its bracket draft stale/needs review. No standings recalculation or elimination progression occurs.
- **Completed downstream elimination review (future):** preserve completed bouts and flag affected paths rather than silently rewriting them after an upstream correction. This is not implemented because executable elimination bouts do not exist.

## 9. Architecture decision boundaries

Open boundaries include the future role/access decision and the privacy approval required for real participant data, CSV fields/fidelity/limits/retention, authority examples for high-score and elimination places, reconciliation for downstream matches that are not completed, exact browser matrix, latency/region/recovery targets, seeding and zero qualifiers. Public read/edit access, no authentication or authorization, all edits at any time, completed downstream matches remaining unchanged and flagged for review, explicit rematch choice, single elimination with confirmed byes/optional third place, equal ties and post-pool qualifier selection are product decisions. Target current major mobile/tablet browsers, keyboard and WCAG 2.2 AA subject to testing. Track clarification in [Open questions](open-questions.md).
