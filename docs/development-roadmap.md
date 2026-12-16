# Proposed development roadmap

This is a future plan, not an implementation request or statement that any code exists. Work starts only after the product owner approves blocking decisions in [Open questions](open-questions.md). Each phase has a gate; avoid building a broad UI atop undefined competition rules.

## Phase 0 — Product and rules decisions

**Work**

- Resolve whether pool rematches are enabled for the event (if enabled, every pool pair meets twice and each valid result counts once), pool-size semantics, tie handling, rank-based qualifier eligibility restrictions, seeding, bracket/bye policy, zero-qualifier and post-finalization correction policy, elimination-place/bracket relationship and clear-rank meaning, non-qualifier ordering, high-score edge-case aggregation/exception handling/eligibility/scope/finalization, card attribution/effects/reversal, result correction and downstream invalidation, access/privacy boundaries (all users with access share editing permissions; authentication/public access remains open), CSV fields/record types/layout/versioning, supported spreadsheet targets, volume/retention limits, and timer expiry expectations. Explicit per-pool individual qualifier selection after all pools, with potentially different pool counts and no automatic rank-based advancement, is confirmed. Ranking directions are confirmed: wins higher, points given higher, points received lower. The high-score precedence and qualifier-before-nonqualifier order are confirmed.
- Select jurisdiction/privacy requirements, online-only continuity policy, supported devices/browsers, event owner, operational latency targets, and recovery objectives.
- Convert rules into versioned examples, including small/odd participant counts, same-club edge cases, ranking direction/precedence examples, enabled pool rematches, 6/6/5 individual selection across three pools, manual choices independent of automatic rank advancement, blocked selection before completion, duplicate/cross-pool/category/omitted-entrant validation, accessible controls, persisted-selection audit/revision conflicts, byes, threshold/time race, same-access concurrent edits, and corrections after downstream bouts.

**Gate:** approved rule decision record and acceptance examples; no unresolved ambiguity on any feature needed for the first tournament.

## Phase 1 — Architecture and interaction prototypes

**Work**

- Validate current Next.js, Supabase, and Vercel official documentation and selected project capabilities.
- Prototype organizer setup, accessible pool/bracket editing, ring operator screen, scoreboard view, conflict/stale-state affordances, and screen-reader/keyboard flows.
- Define threat model, common edit-permission baseline, unresolved authentication/public-access boundary, entity model, command API contracts, state machine, and privacy/data retention plan. Do not define MVP roles or judge-only authorization.
- Define the CSV snapshot contract: authorized field/record policy, consistent snapshot boundary, schema/version and timestamp/time-zone semantics, formula-injection/fidelity tradeoff, size limits, failure behavior, and whether files are retained.
- Decide region, environments, migration process, monitoring, and event-day runbook.

**Gate:** stakeholders approve workflows, interaction prototype, technical decisions, testable API contract, and security model. Prototype is not used as a live scoring system.

## Phase 2 — Foundations and identity

**Future implementation scope**

- Create separated development/staging environments, versioned migrations, tournament/category/participant structures, access-boundary integration if approved, grants/RLS policies, and audit conventions that do not assume individually known identities.
- Add deterministic tests that confirm all users with access receive the same edit permissions, alongside access-boundary/RLS tests for the selected deployment model; do not add role-based authorization.
- Implement server command validation, consistent error format, idempotency storage, and version checking.
- Implement the server-side CSV snapshot route over one transactionally consistent committed snapshot, with status/type/version/timestamp semantics, complete-transfer failure handling, and privacy-safe response behavior. Do not select unapproved fields/record types or introduce role restrictions.

**Gate:** automated tests demonstrate cross-tournament isolation, denied unauthorized writes, safe secret boundaries, unique IDs, retry semantics, and migration reproducibility.

## Phase 3 — Registration, rules, draw and finalization

**Future implementation scope**

- Participant registration and duplicate review; stage/rules revision configuration; deterministic pool generation; club concentration objective and explanatory report; accessible manual pool edits.
- Explicit qualifier selection/persistence after pool completion; accessible bracket drafting positions selected fencers separately. Validate exact selected-entrant coverage, source pool/category, uniqueness, and revision concurrency. Generate/edit bracket according to approved seeding/bye rules; bracket finalization freezes a complete versioned draw, distinct from pool-draw finalization.
- Add change review for draft vs finalized setup.

**Gate:** property and acceptance tests prove exact participant coverage, legal pool sizes, deterministic reproducibility, edit accessibility, valid bracket structure, and blocked finalization for missing rules or invalid assignments. Stakeholders verify real event examples.

## Phase 4 — Match operations and realtime

**Future implementation scope**

- Match state machine, server-authoritative timer, score controls, card events, threshold/time expiry to adjudication, judge result confirmation/edit, shared multi-device scoreboard, RLS-scoped Realtime, snapshot/reconnect behavior, and conflict UX.
- Add event history and idempotent result + advancement transaction.

**Gate:** adversarial concurrency tests, clock-boundary tests, no-client expiry/reconnect tests, duplicate request tests, multi-device convergence tests, and judge walkthrough pass. No automatic card effects or undefined ranking rules are enabled.

## Phase 5 — Standings, progression and corrections

**Future implementation scope**

- Compute pool standings and elimination resulting places from versioned policy using wins higher, points given higher, points received lower. Only after all pool rounds, allow organizers to explicitly select individual advancing fencers per pool; then position those selected fencers in the bracket and progress them through elimination under approved seeding rules. Support corrections and mark affected outputs/downstream matches for review.
- Compute the high-score from both pool and elimination stages using the confirmed order: elimination participants before non-qualifiers; clear elimination ranks first; elimination participants without clear ranks by wins higher, points given higher, points received lower; non-qualifiers follow. Implement only after clear-rank meaning, non-qualifier ordering, edge-case aggregation, exceptional-result treatment, eligibility/scope, completion, and correction rules are approved. Preserve calculation history and status.
- If pool rematches are enabled, create two distinct matches for every pool pair and count each valid result exactly once. Do not assume this rule defines elimination rematches or dispute replays.

**Gate:** reference datasets, tie cases, bye tests, corrected results, already-started downstream bouts, duplicate advancement, and audit reviews produce expected outputs approved by competition authority.

## Phase 6 — Hardening and event rehearsal

**Work**

- Accessibility audit (keyboard, screen reader, contrast, zoom/touch); supported browser/device matrix.
- CSV acceptance tests: concurrent committed writes during snapshot, multi-category completeness, heterogeneous record/status handling, provisional versus approved ranking output, pending logical timer expiry versus persisted transition, Unicode and CSV escaping, formula-injection inputs/fidelity, authorization/privacy, limit failures/no truncation, accessible controls and feedback, and export error handling.
- Security review, dependency review, RLS/realtime/access-boundary and CSV permission/privacy tests, automated integration/end-to-end suite, load test at 20 rings and planned viewers/operators including end-of-event export bursts, failure injection, separate backup restore rehearsal, monitoring/alerts, and documented incident/continuity procedures.
- Stage a full tournament rehearsal with realistic devices and workflows; freeze rule/config changes and obtain explicit go/no-go.

**Gate:** all severity-1 issues closed; capacity and recovery targets approved and demonstrated; event owner signs off on support, backup, access, and manual continuity plan.

## Phase 7 — Limited event, evaluation, and iteration

Start with a low-consequence pilot or limited category only if organizers approve. Have a manual fallback and a named support person. Compare actual latency, operator errors, corrections, connectivity, accessibility feedback, and rules friction with targets. Do not add role-based access or expand public access until review.

**Gate:** post-event review records incidents, metrics, and approved changes; roadmap is revised before broad rollout.

## Cross-phase quality strategy

- **Unit/policy tests:** pool balancing objective, ranking directions and precedence, elimination placement, blocked qualifier selection before pool completion, explicit per-pool selection including 6/6/5 with manually chosen fencers, no automatic rank advancement, duplicate/cross-pool/category/omitted-entrant rejection, accessible selection/bracket rearrangement, persisted-selection audit/revision and stale concurrent edit rejection, clear rank/non-qualifier open cases, combined-stage high-score input, pool rematch pair coverage and exactly-once counting, state transitions, timer calculations, threshold decisions, card validation, bracket/byes, and correction rules.
- **Database integration tests:** constraints, RLS/grants with universal edit permissions among users with access, transaction rollback, row-lock/version conflicts between equally permitted users, idempotency, exact atomic advancement, migrations.
- **Realtime tests:** initial snapshot/subscription race, duplicated/out-of-order changes, missed-event recovery, reconnect, selected access-boundary filtering, and channel cleanup.
- **End-to-end tests:** organizer setup, accessible edits, match operation from two devices, judge result, distinct valid rematch counted once, standings/elimination places/high-score status, incomplete/loading and corrected-result recalculation, progression, and correction.
- **Ranking acceptance:** pool standings and elimination places use wins descending, points given descending, points received ascending. High-score puts elimination participants ahead of non-qualifiers; a clear elimination rank takes precedence over subsequent stats; participants without clear ranks compare wins descending, points given descending, points received ascending; non-qualifiers follow with internal ordering open. Tests must not invent clear-rank semantics, non-qualifier order, or edge-case aggregation.
- **Qualifier acceptance:** selection is blocked until every pool round is complete. Organizers explicitly select individuals from each pool, with counts allowed to differ (including 6/6/5); the system never silently advances by rank. Selection is persisted/audited as a revision distinct from bracket positioning. Validate unique selections, correct source pool/category, and exact inclusion of every selected entrant and no others in the bracket draft. Stale concurrent edits cannot overwrite a newer revision. Keyboard/non-drag controls work alongside drag-and-drop. Rank-based eligibility limits, seeding, zero qualifiers, and post-finalization changes remain open.
- **Rematch acceptance:** with pool rematches enabled, every pair in each pool has exactly two distinct scheduled meetings, and each valid match result contributes once. Test retries and correction/void handling separately.
- **Permission/concurrency acceptance:** two users with access have identical edit capabilities, including judge workflow and CSV download; no role-specific permission is needed. Concurrent commands resolve through version conflicts and explicit reapplication, not privilege or last-write-wins. Authentication/public access remains a separate open boundary.
- **CSV snapshot tests:** each download is one authorized consistent committed snapshot across categories; schema/status/type metadata is explicit; approved available rankings retain their actual status; no missing results are invented; expired-but-unreconciled timers are not represented as committed transitions; CSV Unicode/quoting and documented spreadsheet formula mitigation are verified; explicit failures never produce a silently successful partial file; keyboard/screen-reader operation is covered.
- **Operational tests:** 20 active rings, viewer reconnect storm, end-of-event export bursts under concurrent writes, explicit size/time/rate limit behavior, host/database unavailability, separate backup restore, and event runbook execution.

Test what the user can observe and important invariant outcomes; keep test fixtures small and deterministic. Automated tests complement—not replace—rules authority sign-off, accessibility review, and a real-device rehearsal.
