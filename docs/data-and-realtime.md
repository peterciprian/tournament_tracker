# Data model, transactions, timer, and realtime correctness

This document combines the **implemented tournament workspace, pool setup/scheduling/results, qualifier selection, bracket-draft, and shared-match slices** with a broader proposed data model and consistency contract. There is no executable elimination bracket/progression, standings/ranking, CSV export, or Realtime. Sections beyond those explicitly identified as implemented remain future design.

## Implemented shared-match slice

Apply the following six migrations in filename order, applying only the unapplied suffix and never rerunning an applied migration:

1. [`20261216150000_shared_match_operations.sql`](../supabase/migrations/20261216150000_shared_match_operations.sql)
2. [`20261216170000_tournament_workspace.sql`](../supabase/migrations/20261216170000_tournament_workspace.sql)
3. [`20261216190000_category_pools.sql`](../supabase/migrations/20261216190000_category_pools.sql)
4. [`20261216210000_pool_match_scheduling.sql`](../supabase/migrations/20261216210000_pool_match_scheduling.sql)
5. [`20261216230000_category_advancement.sql`](../supabase/migrations/20261216230000_category_advancement.sql)
6. [`20261217010000_pool_match_controls_after_completion.sql`](../supabase/migrations/20261217010000_pool_match_controls_after_completion.sql)

If migrations 1–2 are already applied, apply 3–6; if 1–3 are applied, apply 4–6; if 1–4 are applied, apply 5–6; if 1–5 are applied, apply only 6. If none are applied, apply all six. Never skip an earlier unapplied migration. Migration 1 creates shared tournament/match operations; 2 adds workspace records; 3 adds versioned category pool revisions; 4 adds pool schedules, scheduled matches, completion and append-only result corrections; 5 adds versioned qualifier selections and separate bracket-draft revisions; 6 permits timer, score and card commands after scheduled pool-match completion. Application API routes validate requests and call these RPCs using server-side Supabase configuration.

The migrations grant anonymous execution on the public functions while revoking direct access to private schema/tables. There is no sign-in or authorization; anonymous tournament and match RPC calls are intentionally allowed.

The UI supports start, pause, reset, score +/- and yellow/red/black card additions for fencers A/B. It polls a match snapshot every 3 seconds, uses a local display tick, and sends versioned/idempotent commands. The database uses a server timestamp anchor rather than per-second writes; timer expiry does not end a match and the display can go negative. Cards have no automatic effects. General matches have no adjudication lifecycle; scheduled pool matches additionally have the result workflow below.

No Supabase Realtime subscription is implemented; polling/request reads are the current synchronization mechanisms. Duplicate category and participant names are allowed; duplicate registration is rejected. No deletion or withdrawal command exists.

**Implemented pools and results:** pool revisions persist sizing mode/value, rematch choice, participant-ID groups, finalized state and history. Saving validates exact current roster coverage, unique membership, nonempty groups, and maximum-size or requested-count constraints. Scheduling requires a current finalized revision and a duration in whole seconds; it creates distinct match records for every pair, with a second reversed-side meeting when rematches are enabled. Schedules and generated matches are immutable history. A judge completes each scheduled match by confirming the current scoreboard values and explicitly selecting an A/B/no-winner outcome; the result is recorded separately from live match state. Completion does not pause the timer or lock timer, score or card controls. Later edits to the live scoreboard do not alter the recorded result. Only an explicit correction appends a new versioned result with an optional reason.

**Implemented advancement draft:** selection is blocked until every match in the valid current schedule is completed and has a result. Organizers explicitly select individual entrants per pool; the selection records source pool, result fingerprint, result versions, and revision history. The subsequent bracket draft is a distinct revision. Every selected entrant must appear once; additional unresolved and explicitly byed slots are permitted. A third-place checkbox persists intent only. These rows do not create elimination matches, winner references, standings, or progression.

**Stale behavior and non-implementation:** pool setup/schedule/registration divergence can trigger a schedule review signal; schedules/matches are not rewritten. If pool results change after qualifier selection, the saved selection and dependent draft are stale/need review; no automatic recalculation or reconciliation is performed. Live timer, score and card state remains editable after pool-match completion, but those edits do not rewrite the recorded result; explicit result correction appends a result version. There are no executable elimination bouts, so downstream elimination-result correction and review flags do not exist. If implemented later, an upstream correction must not automatically rewrite an already completed downstream bout; it should flag that bout/path for review. Standings/ranking, CSV export, hosted/real Supabase browser testing, and concurrent multi-session verification are not confirmed as implemented.

## 1. Identity and relational model

Use stable database-generated UUID primary keys for entities and expose a separate human-readable tournament code/short match label for staff. IDs are unique, immutable, never reused, and do not encode mutable names, ring assignments, or bracket positions. Every externally addressed object is scoped by tournament ID and the configured access boundary; IDs and URLs are identifiers, not authorization.

| Entity | Important fields / relationships | Invariants |
|---|---|---|
| `tournaments` | `id`, display name, status, owner/organizing scope, created/updated timestamps | Stable ID; status transitions controlled |
| `tournament_access` (future only) | tournament, future access subject/grant, active state | No access table or authorization exists for the MVP; future roles require an explicit decision |
| `categories` | tournament, name, category rules reference | Category belongs to one tournament |
| `participants` | tournament, name, club text or `clubs` reference, status | Stable identity; duplicate names allowed; participants may enter multiple categories |
| `category_entries` | category, participant, registration status | Unique participant/category entry; category and participant share tournament |
| `stage_revisions` | category, stage type/order, status, rules JSON/version, duration, optional score-difference threshold, draw revision | Preserve prior finalized revisions; all edits remain allowed and JSON is validated server-side |
| `pools` | stage revision, label/order | Unique label/order per revision |
| `pool_assignments` | pool, category entry, draw revision | Unique entry once per stage revision; membership scope consistent |
| `matches` | tournament, category, stage revision, human label, state, sides/slots, ring, `match_version`, timer state/deadline | Correct category/stage scope; one active result; version increases on accepted mutation |
| `match_events` | match, sequence/version, event type, available session/event attribution, server timestamp, idempotency key, payload | Append-only for consequential actions; key unique within command scope; do not assume individually known identities |
| `card_events` | match, participant, card type (`yellow`,`red`,`black`), available event/session attribution, timestamp, reversal reference/status | Valid type; participant is a match side; effects not inferred |
| `match_results` | match, final scores, outcome, available adjudication attribution, submitted time, rules revision, correction status | At most one current result per match; history retained as versions/events; judge workflow is not role authorization |
| `bracket_slots` | stage revision, slot, source match or participant entry, resolution/bye state | Unique slot; no duplicate entrant unless explicitly allowed |
| `qualifier_selection_revisions` | category, completed pool-stage revision, selection revision/version, status, available session/event attribution, timestamp | Persisted/auditable selections; revision checked on update; source stage/category validated |
| `qualifier_selections` | selection revision, category entry, source pool | Unique selected entry per revision; entry belongs to the source pool and category |
| `advancements` | source match/result revision, destination slot, entrant, status | Unique advancement per source result revision |
| `competition_calculations` | category/tournament scope as approved, calculation kind (`pool_standings`,`elimination_places`,`high_score`), policy revision, source result revisions, status, values, created/approved timestamps | Reproducible revision; provisional and final states explicit; scope/policy validated |
| `idempotency_records` | available caller/session or event scope, request key, command type, request fingerprint, outcome/response reference | Unique key; same key/different payload rejected; does not require individually known identity |
| `audit_events` | tournament, available session/event attribution, action, subject, server time, before/after references, reason as approved | Append-only for consequential changes; does not assume individually known identity |

A clubs table is optional until the organizer confirms that club identity must be normalized (for example to handle spelling variations). If club remains free text, normalization and duplicate clubs need a documented workflow.

### Pool meeting schedule and qualifier timing

Organizers explicitly choose whether pool rematches are enabled. When enabled, generate exactly two distinct scheduled matches for every unordered pair in a pool; each valid meeting contributes once. This does not define elimination rematches or dispute replays. Participants-per-pool is a maximum, pools are balanced as evenly as possible, and club separation is best-effort. Initial elimination is single elimination with organizer-confirmed byes and an optional third-place match.

Do not select/finalize elimination entrants before all pool rounds are complete. Then organizers explicitly select individual fencers from each pool; counts may differ by pool (for example 6/6/5). Do not silently advance based on rank. Persist the selected entry and source-pool relationship in a versioned selection revision, separately from the later bracket-draft positions. Do not invent rank-based eligibility restrictions. Validate that each selection belongs to the correct completed pool-stage revision and category, appears only once, and is included exactly once in the bracket draft; reject unrelated entrants and any missing selected entrant at finalization.

### Constraints and indexes

- Foreign keys enforce tournament/category/stage/match consistency; prefer composite scope constraints or trusted write functions where simple foreign keys cannot express same-tournament rules.
- Unique constraints prevent duplicate category entries, pool assignments per entry/revision, qualifier selections per entry/revision, current result per match, bracket slot allocation, idempotency key reuse, and advancement duplication.
- Schedule-generation validation checks exactly two distinct pool meetings per unordered in-pool pair when rematches are enabled, and rejects accidental duplicate match IDs/results. With rematches disabled, do not add a second meeting by inference.
- Check constraints reject invalid card kinds, negative values where prohibited by approved rules, invalid version values, impossible timer combinations, and malformed state representation.
- Index common access paths: tournament status/list, category/stage order, stage/pool assignments, match by tournament + stage + state/ring, match events by match + sequence, and idempotency scope.
- Preserve public read/write behavior for the MVP. Database constraints and trusted command validation enforce integrity; authentication, RLS and role-specific grants are future access-control work and must not be described as currently active or as a judge-only privilege.

## 2. Event history and editable projections

For consequential match actions, retain an append-only event/audit history and maintain a current match/result projection for efficient reads. The event is the record of what an actor asked and what the server accepted; the projection is updated in the same transaction. Event version/sequence is monotonic per match. Never accept event sequence or actor identity as client-authoritative.

Result editing after completion is a new correction event/result revision with available session/event attribution, timestamp, previous result reference, and reason according to an approved policy. Qualifier selection saves/corrections likewise retain the prior selection revision and available attribution; updates require the expected current selection revision and stale concurrent edits must conflict rather than overwrite. Do not hard-delete or overwrite the only evidence of a prior official result or selection. Card reversals should likewise reference the original event if the proposed event-based model is approved.

## 3. Exact transaction boundaries

Postgres is authoritative. Each transaction commits all affected rows or none. Implement the mutation as a narrow database function or transaction-safe server operation; do not split logically atomic changes into sequential client requests.

### Match score / timer / card command

One transaction:

1. Apply the configured access boundary at the trusted layer and verify tournament scope; do not require a judge role.
2. Claim or look up idempotency key; if previously committed with identical payload, return its stored outcome; if payload differs, reject.
3. Lock the target match row (`SELECT … FOR UPDATE` or equivalent) and verify expected version and permitted state.
4. Derive time and score recommendations from authoritative data as needed; neither changes match state or blocks an edit.
5. Validate and apply the requested score/timer/card change. Cards have no automatic effects.
6. Append event, update match projection/version and timestamps, create idempotency outcome, and commit.

A version mismatch returns conflict/current version and commits no requested mutation; the user may reapply the edit.

### Timer start/pause/resume and expiry

Store `running_since` and authoritative `ends_at` or equivalent remaining-duration representation; use a single well-defined source of server time. Do not store timer ticks. On start/resume, calculate deadline once in the transaction. On pause, calculate remaining duration once and clear running deadline. Idempotency + match lock prevents a retry from restarting or extending the timer twice.

At or after `ends_at`, expiry is a recommendation, not a match-state transition. The running timer continues negative until explicitly controlled. Display negative time with a distinct highlight and a non-color indication (for example a minus sign or “Negative time” label). Score thresholds likewise do not transition state. No scheduled notification or scheduler is required; no automatic match end or adjudication occurs.

### Future: elimination result and bracket progression

The transaction below is a target design, **not implemented**. Current result completion/correction applies only to scheduled pool matches; current bracket rows are manual drafts and no elimination match can be completed or advanced.

One atomic transaction:

1. Lock match and verify version and valid result payload. The judge explicitly ends the match and may adjudicate early or after a recommendation; no judge-only role is assumed.
2. Claim idempotency key; validate final scores/outcome against approved rules and stage policy.
3. Append result-adjudication event; insert current result revision / update projection.
4. Resolve winner/advancement according to approved rule and allocate downstream slot. Use unique constraints so a repeated submission cannot advance twice.
5. Update relevant downstream match versions when required sides are resolved. An edit that affects an already completed downstream match leaves that match unchanged and flags it for review; reconciliation of downstream matches that are not completed remains open.
6. Commit all changes and return the committed result plus affected match versions.

Any failure rolls back result and advancement together. Never display a “finalized” success until commit is confirmed.

### Future: executable draw finalization and correction

Current pool revisions, qualifier selections and bracket drafts are persisted, versioned and stale-checked, but the bracket is not finalized into an executable match tree. The following validation/progression contract remains future work.

Pool play must be complete before elimination qualifiers are selected. Organizers save explicit individual selections per pool in a versioned selection revision; counts may differ and no rank-based automatic advancement occurs. Bracket drafting is a separate step that positions only those selected entrants. Finalizing the elimination draw atomically verifies pool completion, source-pool/category consistency, unique selections, exact inclusion of every selected entrant and no others, bracket structure, required approved policies, and the current selection/draft revisions, then freezes the revision and creates its match/slot structure. A concurrent edit against a stale selection or bracket-draft revision is rejected with a conflict; the user must inspect the current revision before reapplying or abandoning the change. Selection changes and corrections are audited. For large operations, assess transaction size before implementation; do not publish partial finalization. Correction policy after bracket finalization remains open and must not be inferred.

Edits to finalized setup remain allowed and create a new revision while preserving history. Identify affected downstream matches. If an affected downstream match is already completed, leave it unchanged and flag it for review; do not silently cascade or rewrite its result. For downstream matches that are not completed, reconciliation remains open and must not be assumed. Do not invent an edit restriction.

## 4. Version conflicts and idempotency

- Each match mutation includes `expected_match_version`; successful change increments version once.
- If two operators submit against version 14, only the first valid transaction can commit version 15; the second receives conflict and must inspect version 15 before any new action.
- Everyone with tournament access has the same editing permissions. A version conflict is resolved by showing the committed state and requiring the user to reapply or abandon the edit; neither a role hierarchy nor last-write-wins selects the outcome.
- Every retriable command has a client-generated random idempotency key stable across network retries. Store its request fingerprint and outcome under a unique scope. Same key + same request returns prior outcome; same key + changed request is an error.
- Set a retention policy for idempotency rows only after deciding how long delayed retries are possible; match event history remains the audit source.
- Do not use last-write-wins for score, timer, adjudication, draw, or card commands.

## 5. Snapshot, subscription, and reconnect protocol

**Current implementation:** the match screen polls `GET /api/matches/{id}` every three seconds and ticks the displayed clock locally every 250 ms. It shows connecting/stale/unavailable states and disables controls when the snapshot is stale. Commands are posted to an API route, validated, and submitted with expected version and operation ID; version conflicts require the user to review refreshed state. This is polling, not Supabase Realtime.

Everything below in this section about Realtime subscriptions, subscription bootstrap, buffering, and recovery is a future design, not current behavior.

Supabase Realtime Postgres Changes is a delivery mechanism, not a durable replay log. Configure scoped channels and test public subscription behavior. Authentication/RLS is not currently assumed; if private or role-specific access is introduced later, reconfigure publication and subscriber read rules and test them explicitly: [Realtime Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes).

**Proposed race-safe bootstrap:**

1. Fetch an authoritative snapshot with current aggregate version(s) and `as_of` server time.
2. Subscribe to the relevant match/tournament rows; buffer notifications while subscription initializes.
3. After subscription confirmation, fetch a second snapshot or request a compact state refresh to close the snapshot-to-subscribe gap.
4. Apply only notifications/events newer than the local version. Ignore duplicate/out-of-order versions; on a gap or unknown payload, reload snapshot.
5. On channel error, timeout, token refresh, tab resume, or network reconnect, mark stale and repeat bootstrap. Remove obsolete channels on navigation.

An alternative subscribe-then-snapshot sequence is acceptable only if it has equivalent buffering and version reconciliation. UI should not assume every committed database change will be received exactly once or in order. Render the committed server version and show connection freshness. Poll a bounded snapshot endpoint as a degraded fallback if required, never per second for the timer.

Do not subscribe to a broad schema-wide feed for every spectator. Scope channels by tournament/match. Authentication/RLS and role-specific receive filtering are not current behavior; if introduced later, test filtered publication explicitly. Avoid using deletes as public state transitions.

## 6. Future: derived standings, elimination places, high-score, and reproducibility

No standings, elimination-place or high-score calculation is implemented. Pool result records and qualifier selection do not imply any ranking output.

These are distinct calculation types and must not be conflated:

- **Pool standings:** calculate from valid current adjudicated pool-match result revisions, ordering wins higher, points given higher, points received lower; equal standings remain tied.
- **Elimination resulting places:** calculate from applicable elimination results using the same confirmed order and directions: wins higher, points given higher, points received lower. This does not decide how those places interact with championship bracket positions or compare participants eliminated in different rounds.
- **High-score:** combine pool and elimination results. Fencers who reached elimination come before those who did not; clear elimination ranks take precedence; elimination participants without clear ranks are ordered by wins higher, points given higher, then points received lower; non-qualifiers follow. Clear rank, non-qualifier ordering, scope and edge-case aggregation remain open. Obtain competition-authority examples first; implement no final calculation or invented elimination-place mapping.

The pool-ranking sequence and directions are confirmed. Derive wins/points from the authoritative current valid result set and approved versioned policy, never client-entered totals. If pool rematches are enabled, every pair in each pool has two distinct matches; each valid result contributes exactly once to applicable calculations. Do not assume corrected or voided results count.

Persist calculation kind/scope, policy version, source result revisions, status, and approval where applicable. A calculation cannot be labeled final while required matches are loading, incomplete, unadjudicated, or under review. Expose a clear provisional/incomplete state; high-score completion boundary and correction behavior remain open.

A correction or void affecting an output requires review and, once policy is defined, deterministic recomputation from the current valid result set. Preserve prior revisions and mark affected outputs provisional; do not silently rewrite bracket history. Editing is public for now; privacy boundaries remain open.

## 7. Tournament CSV snapshot

Downloading a CSV snapshot of the current tournament state at any time, especially at the end, is confirmed product scope. This is a user-facing, on-demand data snapshot; it is not a database restore backup, a complete disaster-recovery plan, or a promise that the CSV can recreate application state.

### Snapshot consistency and boundary

- Generate the export on a trusted server path under the public editing baseline and an approved privacy/field policy. No role-specific export permission is assumed. Do not deploy live personal data before applicable obligations are approved.
- Read all included tournament categories, records, and approved calculation states from one server-side transactionally consistent committed snapshot. Use a read-only repeatable-read transaction (or equivalent single database snapshot) rather than multiple read-committed statements that can see different commits; see the [PostgreSQL transaction isolation documentation](https://www.postgresql.org/docs/current/transaction-iso.html). Serialization must consume that captured view, not live queries or browser/realtime caches.
- A snapshot names its as-of time. A later request may return a newer committed snapshot; neither result should be mistaken for a backup or for an atomic snapshot of concurrent future writes.
- `ends_at` may be in the past while the match remains running and the timer is negative. The export must not invent an expiry-driven match-state transition. Export itself should not silently mutate tournament state.
- If an authorized, complete consistent snapshot cannot be read or serialized, return an explicit failure. Do not serve a partial file, cached prior snapshot, or truncated result as a successful current export.

### CSV semantics and safety

The user recommended a snapshot of approved tournament, participant, match, card and result records, with status and version. The export must distinguish heterogeneous record lifecycles; include rankings only when available and approved with their actual status. Never synthesize results or upgrade provisional calculations to official.

Require unambiguous snapshot timestamp and time-zone convention, a stable format/schema version, record-type and status semantics, and Unicode fidelity. A practical proposal is UTF-8 CSV with a UTC ISO-8601 snapshot instant and an explicitly identified tournament time zone where relevant; that proposal does not settle exact columns, row layout, or the fields/records exposed to each role. Escape CSV delimiters, double quotes, and embedded line breaks according to common CSV conventions; see [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180). Set the response media type and download filename appropriately.

Treat all user-controlled text as untrusted spreadsheet input. Apply a documented formula-injection mitigation to exported cells and test it with dangerous prefixes, delimiters, quotes, control characters, and full-width formula characters. OWASP warns that Excel may strip quoting/escaping after save and reopen; the tab-prefix mitigation observed in Excel can prevent formula execution there but changes underlying cell data, and there is no universal safe transformation for all spreadsheets and machine consumers. Decide and document the intended consumer/fidelity tradeoff rather than claiming perfect universal protection: [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection).

### Scale, limits, and lifecycle

Design and load-test exports alongside normal operations at the stated event scale of 1–20 active rings, approximately 2–3 viewers per ring plus operators, including concurrent score/timer writes and an end-of-event download burst. Keep generation off the interactive scoring critical path, bound memory and response duration, and avoid holding long-lived database snapshots unnecessarily. Define explicit maximum rows/bytes, timeouts, rate/concurrency limits, and behavior when a limit is exceeded before release. Never silently omit categories/records or truncate; show an actionable error. If volume requires asynchronous generation, preserve a single consistent snapshot/revision through generation and ensure access is rechecked at delivery; an export job must not stitch together inconsistent pages.

No retention was proposed; whether generated files are retained, retention duration, deletion and logging remain open. An export is a copy of personal/event data; privacy notice, secure transport and protection from unintended caching or sharing require review. Exact fields/layout, spreadsheet applications/fidelity, privacy, limits and retention are tracked in [Open questions](open-questions.md).

## 8. Data migration, retention, and backup

Use versioned migrations for schema, constraints, policies, and functions; review rollback implications before production. Preserve completed tournament history according to an organizer-approved retention policy. A CSV snapshot is not the database backup/restore path. Supabase database backups do not automatically include unrelated object-storage files; this design currently has no required file storage. Confirm backup scope and rehearse restore separately as described in [Security and operations](security-and-operations.md).
