# System architecture

## 1. Goals and constraints

**Confirmed:** Next.js, managed Supabase, Vercel; internet expected at venue; target event scale 1–20 rings, 2–3 viewers per ring plus operators. Requirements include shared multi-device scoreboards/timers, durable IDs, configurable stages, pools, elimination, judge result workflow, and card recording. All users with tournament access have the same editing permissions; no roles are defined.

**Architectural goals:** one authoritative committed state; simple recovery from missed realtime updates; no long-running timer process; auditability of outcomes; low operational burden; retain an explicit future access-control boundary without assuming roles or individually known users.

**Not a goal for initial release:** offline-authoritative score entry, real-time guarantees during loss of venue internet, or automatic interpretation of unspecified HEMA rules.

## 2. Proposed logical shape

```text
Browser (Next.js UI)
  ├─ read initial snapshot via server-rendered page / authorized query
  ├─ subscribe to scoped Supabase Realtime changes
  └─ send commands to Next.js Route Handler / Server Action
          ├─ validate request, current access boundary, idempotency key, expected version
          └─ Supabase Postgres transaction / narrowly scoped DB function
                 ├─ authoritative match and competition state
                 ├─ immutable/audited events and result projections
                 └─ committed changes observed by Realtime
```

This is a logical design, not an instruction to expose privileged Supabase credentials to the browser. For the MVP, everyone who has access to a tournament has the same editing permissions; there are no roles and judges are not privileged users. How access is established (authentication, public, anonymous, or link-based) is open. Until secured, recommend trusted access only: a URL or ID does not protect an internet deployment. Keep future authorization/RLS boundaries, input validation, concurrency control, and auditability; do not assume actor identities are individually known.

### Responsibilities

- **Next.js App Router UI:** organizer setup, operator controls, scoreboard view, form validation, accessible drag/drop alternatives, connection state, and rendering. Use Server Components for initial read-heavy shells where useful and Client Components only for interactive controls/subscriptions. Keep scoring commands explicit and server validated.
- **Next.js Route Handlers / Server Actions:** request/response command boundary, schema validation, access-boundary checks as configured, idempotency handling, safe error responses, and region placement near the Supabase database. They are request-driven; not timer workers.
- **Supabase Postgres:** source of truth for tournaments, rules revisions, participants, pool assignments, persisted qualifier selections, matches, timers, cards, results, advancement, and audit history. Constraints and transactions enforce invariants.
- **Supabase Realtime:** low-latency notification channel for committed changes. Notifications are hints to refresh/apply a versioned update, not a durable event log or sole source of truth.
- **Supabase Auth:** an optional future identity/session service; whether authentication is required remains open. If used, keep the same MVP permissions for all users with access and enforce access boundaries at both server and database layers.
- **Vercel:** deploy Next.js UI and request-driven handlers; configure function region near the Supabase project and verify latency. Do not depend on a request function staying alive to run a bout timer.

## 3. Technology rationale and official references

- Next.js App Router provides file-system routing and composition with Server and Client Components; it is a suitable framework for organizer pages plus interactive ring screens. Use documented primitives rather than treating server-rendering as authorization. [App Router](https://nextjs.org/docs/app), [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components).
- Supabase provides managed Postgres, Auth, and Realtime. Postgres supports transactions/constraints for atomic result handling; Realtime Postgres Changes can deliver database changes to subscribed clients when publication and read permissions are configured. [Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes), [database functions](https://supabase.com/docs/guides/database/functions).
- Supabase documentation explicitly requires consideration of grants and RLS together; enable RLS for exposed tables and grant only intended operations. [RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security).
- Vercel Functions are request-driven server functions and support regional configuration; that model is compatible with transactional commands, not a continuously running match clock. [Vercel Functions](https://vercel.com/docs/functions).

These are platform capability references, not a guarantee of current limits, availability, pricing, or suitability under a particular plan. Recheck docs and test the selected configuration before launch.

## 4. Command and query boundary

**Proposed command path:** client sends a typed action with tournament ID, match ID, expected match version, unique idempotency key, and action payload. Where identity/session is configured, carry it through the access boundary; do not require a judge role or individually known identity for the score workflow. Server validates access, scope, payload, and state, then calls one transaction-safe Postgres operation. A successful response contains authoritative current state and version. Do not expose a generic “update any match column” endpoint.

Commands include timer transitions, score change, card event, final result submission, result correction, pool assignment change, qualifier selection save/correction, draw finalization, and bracket advancement. Each has explicit allowed source states and revision checks. When pool rematches are enabled, schedule two distinct matches per in-pool pair and count each valid result once. Complete all pool rounds before organizers explicitly select individual advancing fencers from each pool; counts may differ and advancement is not inferred from rank. Persist selections separately from bracket-draft positioning, then finalize the bracket. For commands that affect multiple rows, use a single transaction with row locks/constraints or one database function called as a transaction boundary.

**Proposed query path:** load an initial versioned snapshot, then subscribe to authorized changes for only the relevant tournament/match. Avoid broad all-table subscriptions. Read models may be calculated in SQL or server code from valid result records, but pool standings, elimination resulting places, and high-score must remain distinct and reproducible from a versioned policy. Pool standings and elimination resulting places use wins higher, points given higher, then points received lower. The high-score combines pool and elimination: fencers who reached elimination come before non-qualifiers; clear elimination ranks take precedence; elimination participants without clear ranks compare wins higher, points given higher, then points received lower; non-qualifiers follow. The definition of a clear rank, order among non-qualifiers, ties, high-score scope, and exact edge-case aggregation remain open.

### Tournament CSV snapshot

**Confirmed user capability:** any user who has tournament access can request a downloadable CSV snapshot of the current tournament state at any time, especially at event completion. This follows the common edit/access baseline, not a role permission. Whether access is authenticated, public, anonymous, or link-based remains open, as do privacy boundaries. This is a read/export path, not a backup or restore mechanism.

**Proposed design:** expose a dedicated server-side export handler/action; do not build the file by combining browser caches, Realtime messages, or separately paginated reads that can observe different commits. The trusted server checks the configured tournament access boundary and approved privacy policy, then obtains the complete approved record set and its related calculations from one read-only database transactionally consistent snapshot (for example, a PostgreSQL repeatable-read transaction; see [transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html)). CSV serialization and response construction use that captured snapshot. If large data requires asynchronous generation, the job must retain the same snapshot/revision semantics, recheck authorization before delivery, and never silently truncate or label a partial file successful.

The file must unambiguously identify snapshot time and time-zone convention, CSV format/schema version, record type, and record status. It preserves heterogeneous category, match, card, participant, and calculation lifecycles rather than flattening them into an apparently uniform row type. It may include approved rankings only when available, retaining provisional/incomplete/review/final status and scope; it must not convert provisional values to official results or infer missing results. Exact included record types, columns/layout, fields, access and redaction policy, spreadsheet targets, volume limits, and retention are explicit open decisions in [Open questions](open-questions.md).

Use standards-conformant CSV quoting/escaping and preserve Unicode. Mitigate spreadsheet formula injection for untrusted text, but document that spreadsheet-safe prefixes can alter the underlying text and that there is no universal safe transformation for every spreadsheet and downstream consumer; follow the tradeoffs in [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection). See [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180) for common CSV structure and MIME type, and [Next.js Route Handlers](https://nextjs.org/docs/app/api-reference/file-conventions/route) for the request/response boundary. Do not expose private fields or privileged database credentials through the client.

The export reflects committed state at its snapshot point. A timer may be logically expired because its authoritative deadline passed while its persisted row still says `running`; unless an expiry transaction has committed, the export must not represent that transition as persisted. If an approved schema includes timer-expiry information, distinguish the due/pending condition from persisted state. Authorization denial, unavailable database, inconsistent/failed snapshot, serialization failure, or limit breach returns an explicit failure; no blank, partial, or stale cached file is silently presented as current.

The high-score combines pool and elimination results with the confirmed order described above. Do not have the UI or a read model infer the definition of a clear elimination rank, non-qualifier ordering, high-score scope, or exact aggregation in edge cases. Represent loading/incomplete/provisional versus approved final status explicitly, and publish an approved final calculation only when required inputs and approved scope are complete. A correction/void must mark affected calculations for recomputation/review, preserve the prior calculation and source revisions, and avoid silently rewriting bracket history. All users with tournament access should converge on the same committed calculation revision through the snapshot/subscription protocol.

## 5. Match state machine (proposed)

`scheduled → ready → running ↔ paused → awaiting_judgment → completed`

Additional controlled states: `cancelled`/`voided` and `requires_review` for explicit corrections. The rules owner must approve exact names and allowed transitions.

- A match can only start from a permitted ready state.
- Pause/resume applies only when running/paused respectively.
- A score update can be accepted while running, subject to approved policy; once awaiting judgment/completed, only an explicit adjudication/correction command is permitted.
- Deadline or threshold detection moves to awaiting judgment once, not directly to completed.
- Completion means a user with tournament access has completed the judge workflow and the result/advancement transaction has committed; no judge-only authorization is assumed.
- An invalid transition is rejected with a conflict response and the latest version, not coerced.

Timer race resolution, no-client expiry, and atomic result progression are specified in [Data and realtime](data-and-realtime.md).

## 6. Deployment topology and environment separation

**Proposed:** separate development, staging/test event, and production Supabase projects and Vercel environments. Apply versioned SQL migrations to each; never test schema-changing migrations against a live event project. Pin Vercel server functions close to the database region. Use separate keys/secrets per environment. A production event should have a named owner, change freeze, documented rollback/restore process, and a pre-event smoke test.

Do not assume preview deployment secrets or production database access are safe by default; explicitly configure environment scopes. Keep service-role credentials only in trusted server environment and never in public `NEXT_PUBLIC_*` variables or client bundles.

## 7. Capacity and performance approach

The stated event size is modest in users but may produce simultaneous score events on many rings. The design should isolate contention by match row, index tournament/stage/match foreign keys and subscription filters, avoid polling each second, and send compact versioned updates. Estimate realistic peak write frequency with event organizers, then load-test 20 concurrently active rings with viewers and reconnect bursts. Record target latency/availability budgets as open operational decisions, not assumed provider guarantees.

## 8. Failure model

- **Realtime unavailable:** show stale/connecting indicator, fetch authoritative snapshot with bounded retry/backoff, keep command submission explicit. Realtime failure is not proof that a write failed; inspect idempotency record/result before retry.
- **Request timeout after commit:** retry same idempotency key; server returns the original outcome.
- **Concurrent update by equally permitted users:** reject stale expected version and show latest committed state; edits are not prioritized by role.
- **No connected client at timer expiry:** logical expiry is based on server deadline; next server transaction reconciles and writes one expiry event. Immediate durable transition without clients requires an approved scheduled mechanism, not a hidden process.
- **Database/hosting outage or venue internet loss:** display unavailable state and stop claiming that edits are saved. Initial release does not support authoritative offline operation. Operators need a documented event-continuity procedure (e.g. local paper/manual backup) approved by the organizer.
- **Invalid/corrected result:** preserve history and mark downstream advancement for explicit review rather than silently rewriting bracket history.

## 9. Architecture decision boundaries

Decisions to freeze before implementation: authentication/public/anonymous access and privacy boundary (same edit and CSV capability for every user with access; no roles), visibility of provisional/final calculations, CSV record/field set and schema versioning, supported spreadsheet targets, volume/retention limits, exact high-score clear-rank meaning, non-qualifier ordering, edge-case aggregation/scope/completion boundary, correction policy, whether pool rematches are enabled (twice per pool pair when enabled), whether immediate no-client expiry persistence is required, supported browsers/devices, latency target, hosting region, backup/restore objectives, and acceptable online-only downtime. Pool-completion prerequisite and explicit individual per-pool qualifier selection are confirmed; rank eligibility restrictions, seeding, bracket format, zero qualifiers, and post-finalization selection changes are not decided. Ranking directions and high-score precedence are confirmed. Track remaining decisions in [Open questions](open-questions.md).
