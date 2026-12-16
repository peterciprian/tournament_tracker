# Proposed development roadmap

This is a roadmap for work beyond the current implementation. A small shared-match slice now exists; it does not make the broader phases complete. Work beyond that slice starts only after the product owner approves blocking decisions in [Open questions](open-questions.md). Each phase has a gate; avoid building a broad UI atop undefined competition rules.

## Current implementation checkpoint

The repository implements tournament and match creation, tournament categories and participants, single/multiple-category registrations, edit history, a shared persisted timer/score/card screen, anonymous RPC access, versioned/idempotent commands, and polling. It does **not** implement deletion or withdrawal, pool/bracket workflows, match-category/participant associations, adjudication or result review, standings, CSV export, or Supabase Realtime subscriptions. No hosted/real Supabase browser or concurrent-session testing is confirmed. This checkpoint is partial work overlapping foundations and match operations, not a phase gate or event-readiness approval.

## Phase 0 — Product and rules decisions

**Work**

- Record product-user decisions of 2026-12-16: explicit rematch choice; maximum pool size, even balance and best-effort club separation; equal ties; explicit selection after all pools; initial single elimination with organizer-confirmed byes and optional third place; all edits at any time with history; cards without automatic effects; and time/score recommendations only, with judge-decided match end and a timer continuing negative. Multiple categories and duplicate names are allowed.
- Clarify downstream remediation for matches that are not completed, seeding, rank eligibility, zero qualifiers, card details and privacy obligations. The current public-read/public-edit decision includes no authentication or authorization and no roles. Do not use or deploy live personal data before applicable obligations are approved.
- Obtain competition-authority examples first for elimination-place interpretation and final high-score; do not invent rules. Confirm CSV exact fields/layout, spreadsheet fidelity, privacy, limits and retention; the user recommended approved tournament/participant/match/card/result records, status and version, on demand, with no proposed retention.
- Target current major mobile/tablet browsers, keyboard and WCAG 2.2 AA subject to testing; plan paper fallback and reviewed reconciliation. Numeric latency, availability, region and recovery targets are not confirmed. “No additional scope for now” appears to concern Q20, not Q19, but the mapping remains open; CSV remains in scope.
- Convert rules into versioned examples, including uneven pools, explicit rematch choices, equal ties, 6/6/5 selection, byes, early and post-recommendation adjudication, negative timers, concurrent edits and corrections after downstream bouts.

**Gate:** approved rule decision record and acceptance examples; no unresolved ambiguity on any feature needed for the first tournament.

## Phase 1 — Architecture and interaction prototypes

**Work**

- Validate current Next.js, Supabase, and Vercel official documentation and selected project capabilities.
- Prototype organizer setup, accessible pool/bracket editing, ring operator screen, scoreboard view, conflict/stale-state affordances, and screen-reader/keyboard flows.
- Define threat model, public read/edit baseline with no authentication or authorization, entity model, command API contracts, state machine, integrity/abuse controls, and privacy/data retention plan. Do not define MVP roles or judge-only authorization.
- Define the CSV snapshot contract: authorized field/record policy, consistent snapshot boundary, schema/version and timestamp/time-zone semantics, formula-injection/fidelity tradeoff, size limits, failure behavior, and whether files are retained.
- Decide region, environments, migration process, monitoring, and event-day runbook.

**Gate:** stakeholders approve workflows, interaction prototype, technical decisions, testable API contract, and security model. Prototype is not used as a live scoring system.

## Phase 2 — Foundations and identity

**Future implementation scope**

- Complete separated development/staging environments, versioned migration workflow, participant/category structures, integrity constraints, and audit conventions that do not assume individually known identities. A first match-oriented migration exists; this broader phase is not complete. Authentication, roles, access-boundary integration and RLS/grants are not MVP scope.
- Add deterministic tests that confirm all users with access receive the same edit permissions, alongside access-boundary/RLS tests for the selected deployment model; do not add role-based authorization.
- Implement server command validation, consistent error format, idempotency storage, and version checking.
- Implement the server-side CSV snapshot route over one transactionally consistent committed snapshot, with status/type/version/timestamp semantics, complete-transfer failure handling, and privacy-safe response behavior. Do not select unapproved fields/record types or introduce role restrictions.

**Gate:** automated tests demonstrate the approved public editing and privacy boundaries, safe secret handling, unique IDs, retry semantics, and migration reproducibility.

## Phase 3 — Registration, rules, draw and finalization

**Future implementation scope**

- Participant registration and duplicate review; stage/rules revision configuration; deterministic pool generation; club concentration objective and explanatory report; accessible manual pool edits.
- Explicit qualifier selection/persistence after pool completion; accessible bracket drafting positions selected fencers separately. Validate coverage, source pool/category, uniqueness and revision concurrency. Generate a single-elimination bracket with organizer-confirmed byes and optional third place; preserve finalized revisions without restricting later edits.
- Add change review for draft vs finalized setup.

**Gate:** property and acceptance tests prove exact participant coverage, legal pool sizes, deterministic reproducibility, edit accessibility, valid bracket structure, and blocked finalization for missing rules or invalid assignments. Stakeholders verify real event examples.

## Phase 4 — Match operations and realtime

**Future implementation scope**

- Complete match operations: result/adjudication state machine, time/score recommendations, explicit judge ending, shared scoreboard, Realtime, reconnect and conflict UX. A limited timer/score/card screen, negative timer, polling, and version conflicts exist; adjudication/results and Realtime do not.
- Add event history and idempotent result + advancement transaction.

**Gate:** adversarial concurrency tests, clock-boundary tests, no-client expiry/reconnect tests, duplicate request tests, multi-device convergence tests, and judge walkthrough pass. No automatic card effects or undefined ranking rules are enabled.

## Phase 5 — Standings, progression and corrections

**Future implementation scope**

- Compute pool standings and elimination resulting places from versioned policy using wins higher, points given higher, points received lower. Only after all pool rounds, allow organizers to explicitly select individual advancing fencers per pool; then position those selected fencers in the bracket and progress them through elimination under approved seeding rules. Support corrections and mark affected outputs/downstream matches for review.
- Obtain competition-authority examples first; implement no final high-score or invented elimination-place mapping until the outstanding rules are approved. Confirmed high-score precedence puts elimination participants before non-qualifiers, clear ranks first, and remaining elimination participants by wins higher, points given higher, points received lower. Preserve calculation history and status.
- If pool rematches are enabled, create two distinct matches for every pool pair and count each valid result exactly once. Do not assume this rule defines elimination rematches or dispute replays.

**Gate:** reference datasets, tie cases, bye tests, corrected results, already-started downstream bouts, duplicate advancement, and audit reviews produce expected outputs approved by competition authority.

## Phase 6 — Hardening and event rehearsal

**Work**

- Accessibility audit (keyboard, screen reader, contrast, zoom/touch); supported browser/device matrix.
- CSV acceptance tests: concurrent committed writes during snapshot, multi-category completeness, heterogeneous record/status handling, provisional versus approved ranking output, negative timer without an invented state transition, Unicode and CSV escaping, formula-injection inputs/fidelity, public access/privacy, limit failures/no truncation, accessible controls and feedback, and export error handling.
- Security review, dependency review, RLS/realtime/access-boundary and CSV permission/privacy tests, automated integration/end-to-end suite, load test at 20 rings and planned viewers/operators including end-of-event export bursts, failure injection, separate backup restore rehearsal, monitoring/alerts, and documented incident/continuity procedures.
- Stage a full tournament rehearsal with realistic devices and workflows; preserve rule/config revisions and obtain explicit go/no-go. Tournament edits remain allowed.

**Gate:** all severity-1 issues closed; capacity and recovery targets approved and demonstrated; event owner signs off on support, backup, access, and manual continuity plan.

## Phase 7 — Limited event, evaluation, and iteration

Start with a low-consequence pilot or limited category only if organizers approve and privacy obligations are approved. Have a paper fallback, reviewed reconciliation and a named support person. Compare observed operations with agreed targets. Do not add role-based access by assumption.

**Gate:** post-event review records incidents, metrics, and approved changes; roadmap is revised before broad rollout.

## Cross-phase quality strategy

- **Unit/policy tests:** pool balancing objective, ranking directions and precedence, elimination placement, blocked qualifier selection before pool completion, explicit per-pool selection including 6/6/5 with manually chosen fencers, no automatic rank advancement, duplicate/cross-pool/category/omitted-entrant rejection, accessible selection/bracket rearrangement, persisted-selection audit/revision and stale concurrent edit rejection, clear rank/non-qualifier open cases, combined-stage high-score input, pool rematch pair coverage and exactly-once counting, state transitions, timer calculations, threshold decisions, card validation, bracket/byes, and correction rules.
- **Database integration tests:** constraints and public write integrity, transaction rollback, row-lock/version conflicts among equally permitted public users, idempotency, exact atomic advancement, migrations. Access-control and RLS tests are future-scope unless authentication/roles are later approved.
- **Realtime tests:** initial snapshot/subscription race, duplicated/out-of-order changes, missed-event recovery, reconnect, selected access-boundary filtering, and channel cleanup.
- **End-to-end tests:** organizer setup, accessible edits, match operation from two devices, judge result, distinct valid rematch counted once, standings/elimination places/high-score status, incomplete/loading and corrected-result recalculation, progression, and correction.
- **Ranking acceptance:** pool standings and elimination places use wins descending, points given descending, points received ascending. High-score puts elimination participants ahead of non-qualifiers; a clear elimination rank takes precedence over subsequent stats; participants without clear ranks compare wins descending, points given descending, points received ascending; non-qualifiers follow with internal ordering open. Tests must not invent clear-rank semantics, non-qualifier order, or edge-case aggregation.
- **Qualifier acceptance:** selection is blocked until every pool round is complete. Organizers explicitly select individuals from each pool, with counts allowed to differ (including 6/6/5); the system never silently advances by rank. Selection is persisted/audited as a revision distinct from bracket positioning. Validate unique selections, correct source pool/category, and exact inclusion of every selected entrant and no others in the bracket draft. Stale concurrent edits cannot overwrite a newer revision. Keyboard/non-drag controls work alongside drag-and-drop. Rank-based eligibility limits, seeding, zero qualifiers, and post-finalization changes remain open.
- **Rematch acceptance:** with pool rematches enabled, every pair in each pool has exactly two distinct scheduled meetings, and each valid match result contributes once. Test retries and correction/void handling separately.
- **Permission/concurrency acceptance:** public users have identical edit capabilities at any time, including judge workflow and CSV download. Concurrent commands resolve through version conflicts and explicit reapplication, not privilege or last-write-wins; downstream remediation remains open.
- **CSV snapshot tests:** each download is one consistent committed snapshot across categories; schema/status/type metadata is explicit; approved available rankings retain their actual status; no missing results or expiry-driven match-state transitions are invented; CSV Unicode/quoting and documented spreadsheet formula mitigation are verified; explicit failures never produce a silently successful partial file; keyboard/screen-reader operation is covered.
- **Operational tests:** 20 active rings, viewer reconnect storm, end-of-event export bursts under concurrent writes, explicit size/time/rate limit behavior, host/database unavailability, separate backup restore, and event runbook execution.

Test what the user can observe and important invariant outcomes; keep test fixtures small and deterministic. Automated tests complement—not replace—rules authority sign-off, accessibility review, and a real-device rehearsal.
