# Tournament rules and competition design

This is a product/rules boundary document, not a governing HEMA ruleset. It identifies which competition behaviors the application must support and which rule decisions belong to the organizer or tournament authority. A UI control must not turn a proposed default into an undocumented rule.

Status labels: **Confirmed** = explicitly requested; **Proposed** = design suggestion for approval; **Open** = requires a decision before implementing dependent behavior.

## 1. Competition structure

**Confirmed:** participants have names, clubs, and categories; the system supports pools, ranking, and elimination progression.

**Proposed model:** a tournament contains categories; a category may contain ordered stages, normally a pool stage followed by an elimination stage. Each stage has its own configuration and immutable finalized draw revision. A match belongs to exactly one category and stage.

**Open:** multiple pool rounds, repechage/secondary brackets, placement bouts, team formats, categories with no pools, and cross-category participation are not specified.

## 2. Stage duration and match end

**Confirmed:** durations are configurable by stage, and a match can end on time or at a configurable score-difference threshold.

**Proposed configuration fields:** duration in integer seconds; optional threshold in integer points; stage/category scope; clear indication of which ending conditions are enabled. Store the configuration snapshot on the stage/match draw revision so later edits do not rewrite historical outcomes.

**Open decisions:** permitted duration and score ranges, whether threshold applies at all times or only during active periods, whether a threshold of zero disables it, pause rules, overtime/extension, and handling of simultaneous threshold/time conditions.

**Proposed deterministic boundary:** the server serializes score and timer commands for a match. If a valid score command commits before the server-side deadline, evaluate the threshold against the resulting score in that same transaction. If the time deadline is reached first, a later score command cannot retroactively count as pre-expiry. Store the server timestamp and resulting match version for the boundary decision. This resolves races technically but requires rules-owner approval.

**Proposed end-state flow:** when a condition is met, persist an end-condition event and move the bout to `awaiting_judgment`; do not automatically declare a winner or freeze a final score. A user with tournament access completes the judge workflow by confirming/editing the final score and selecting the outcome according to approved rules. This workflow does not confer a privileged judge role. If the timeout/threshold did not actually end the bout, a user with tournament access may resume it through a recorded action. Whether edits may reverse an already-final result is open; see correction policy below.

## 3. Shared timer behavior

Timer is a server-authoritative state machine, not a ticking database counter:

- A start/resume command commits `running_since` and a computed `ends_at` using server/database time. A pause commits the remaining time or paused-at state. A client renders a countdown from the last authoritative snapshot and its estimated server offset.
- Never persist per-second ticks. The displayed value is calculated locally; the server decides whether a command falls before or after a deadline.
- Expiry is logically determined by `ends_at`, even if no ring device remains connected. On any subsequent authoritative read/command, a database transaction locks the match, detects an unprocessed expired deadline, writes one timeout event, and moves to `awaiting_judgment`. If no clients reconnect, the deadline has passed logically, but the database row may remain in `running` until a later request reconciles it.
- If automatic durable state transition at the instant of expiry with no connected clients is a hard requirement, approve a managed scheduled trigger/queue and its delivery/idempotency behavior. No long-running app process or per-second tick worker is proposed.
- Timer operations require current `match_version`; duplicate/retried start, pause, or resume uses an idempotency key and cannot extend time twice.

## 4. Pools: generation, balancing, and manual editing

**Confirmed:** the organizer chooses participants per pool or, if that value is absent, number of pools; assignment should balance sizes and minimize same-club concentration; assignments can be rearranged before setup is finalized.

**Open interpretation:** whether “participants per pool” is an exact target or a maximum; how to choose the number of pools when neither option is provided; treatment of small leftover pools; whether club is normalized text or a stable club entity; and whether a club can be unknown.

**Proposed safe generation contract:** require one valid sizing input. For desired capacity `c`, propose `ceil(N/c)` pools and distribute all `N` participants so sizes differ by at most one, subject to any approved size limits. For desired pool count `k`, create `k` nonempty pools when feasible and distribute sizes differing by at most one. Reject impossible constraints with an explanation rather than dropping participants or creating empty groups. This recommendation assumes size is a target/capacity semantics that still needs approval.

**Measurable club objective (proposed):** minimize a transparent concentration penalty such as `sum over pools and clubs of choose(count(pool, club), 2)`, subject to pool-size constraints. This penalizes same-club pairs sharing a pool. Use a deterministic heuristic with a stable tie-break (e.g. participant ID), then report the achieved penalty and any avoidable/ unavoidable concentration. Do not claim a globally optimal draw unless the chosen solver proves optimality for that input. A reproducible seed/input version should make generation repeatable.

Manual edits must preserve exactly-once membership and legal pool sizes; if the user chooses to violate a soft club-separation goal, warn but allow only if policy approves. Before finalization, show participant counts, club concentration, and all validation results. After finalization, a draw correction creates a new revision and explicitly identifies affected matches.

## 5. Pool results and ranking

**Confirmed:** pool standings and elimination resulting places use wins higher first, then points given higher, then points received lower. The final high-score combines pool and elimination: fencers who reached elimination come before those who did not; clear elimination ranks take precedence; elimination participants without clear ranks are ordered by wins higher, points given higher, then points received lower; non-qualifiers follow. The definition of a clear rank and ordering among non-qualifiers are open. The high-score is distinct from pool standings and elimination places.

**Open and must not be guessed:** tie handling, whether head-to-head is used, how forfeits/withdrawals/voids affect statistics, minimum bouts, whether card totals influence standings, exact high-score aggregation in edge cases, and high-score scope/completion. Do not equate “points received” with a win or invent an aggregation formula.

**Proposed calculation inputs:** count only adjudicated, valid matches applicable to the calculation; represent corrected/voided outcomes explicitly; derive wins/points given/points received from the authoritative current result projection, not client-entered totals. Define whether points given/received use the perspective of each participant, and test that each bout contributes exactly once to each side. A valid pool rematch is a separate match and contributes once as its own result to applicable calculations. If pool rematches are enabled, every pair in each pool meets twice; the two meetings are not a replacement or replay of one another. Each has its own match ID and valid result. This rule does not establish elimination rematches or dispute replays.

Pool and elimination-place directions are fixed: wins higher, points given higher, points received lower. High-score directions for elimination participants without a clear elimination rank are the same. The remaining high-score details are the exact meaning of a clear elimination rank, how combined pool-and-elimination statistics are aggregated in edge cases, ordering among non-qualifiers, ties, exceptional match outcomes, and eligibility/scope/completion. The confirmed high-score sequence is: elimination participants before non-qualifiers; clear elimination ranks take precedence among elimination participants; otherwise compare wins, points given, points received in the specified directions; non-qualifiers follow. Do not invent how to determine a clear rank, order non-qualifiers, or aggregate edge cases. Pool and elimination inputs must both be represented; do not make high-score pool-only or elimination-only. Once remaining policy is approved, persist its version on the calculation and show the applicable ordered criteria and values. Label in-progress or unreviewed output provisional; only an approved, complete calculation is final.

**High-score open boundary:** qualifier precedence and comparison directions are confirmed. The definition of a clear elimination rank, ordering among non-qualifiers, edge-case aggregation of pool and elimination statistics, treatment of forfeits/byes/voids/withdrawals/corrections, tie handling, eligible competitors, exact scope, and “last match”/finalization boundary remain open. Do not infer a formula such as simply summing raw totals. Record and approve these details before calculation is implemented.

## 6. Elimination bracket and progression

**Confirmed:** elimination progression is required; organizer can revise layout before setup finalization.

All pool rounds must be complete before qualifier selection begins. Organizers explicitly select the individual fencers advancing from each pool; pool counts may differ (for example, six from pool 1, six from pool 2, and five from pool 3). The system must not silently advance fencers based on rank or standings. Pool standings may be shown as information for organizers, but do not determine the selected entrants automatically.

Qualifier selection is a persisted, versioned step distinct from the subsequent elimination-bracket draft. The organizer first records which individual fencers advance from each pool, then positions those selected fencers in the bracket draft (including accessible alternatives to drag-and-drop). Validate that selected entrants belong to the correct pool and category, are not selected more than once, and are neither omitted from nor replaced in the bracket draft. Do not mix participants across categories or pools during selection. Selection saves and edits must be audited and revision-checked; concurrent stale edits must be rejected with the current revision exposed so the user can review and reapply or abandon the change. These controls do not imply role-specific permissions.

Do not impose a common qualifier count across pools, infer a count from rank, or invent rank-based eligibility restrictions. The rules do not yet define whether any rank limits selection, seeding or cross-pool pairing, bracket sizes, byes, reseeding, third-place matches, finals format, or whether a loss always eliminates. Zero qualifiers and changes after bracket finalization are also undecided; do not silently allow or prohibit them.

Pool-draw finalization and elimination-bracket finalization are separate boundaries. Finalizing pool assignments freezes the pool-play draw. Only after all pool rounds are complete may organizers save qualifier selections and prepare the bracket draft. Finalizing the bracket freezes that selection/layout revision for scheduling and progression. Corrections to a saved selection or finalized bracket require an explicit audited, versioned correction workflow; the policy for changes after bracket finalization remains open.

**Proposed structural model:** represent each bracket slot as either a resolved participant, a bye, or a pending winner reference to a prior match. Generate a bracket tree from an explicitly approved entrant list and seeding policy. If bracket size is not a power of two, allocate byes using the approved seeding policy; do not create a fake completed match. A real match with a participant against a bye may auto-advance only if that rule is approved; otherwise require explicit confirmation from a user with tournament access.

**Progression transaction:** finalizing a valid result updates the match outcome and the downstream slot/advancement record atomically. Use a uniqueness guard on the source match/advancement so retries cannot advance twice. A downstream bout becomes schedulable only when its required entrants are resolved and it is not blocked by a correction.

**Correction proposal:** corrections are append-only events and never silently overwrite prior result history. If a corrected upstream result changes a participant in an already-started downstream match, do not automatically erase that bout or its events. Mark the downstream path `requires_review`, preserve all records, block further progression, and require an explicit resolution through the approved correction workflow (forfeit, void/replay, retain, or another approved policy). Any user with tournament access may edit under the common permission baseline; no role-specific approval is implied. Exact remediation rules are open.

Calculate elimination resulting places from the applicable elimination-round results with the same priority order used for pool standings: wins, then points given, then points received. This specifies ranking criteria only; it does not decide how resulting places correspond to championship-bracket positions, how participants eliminated in different rounds are compared, or whether bracket position takes precedence. Those interactions remain open for a rules decision; do not encode an assumed placement policy. A correction that changes an applicable result triggers recalculation of affected places and marks them provisional pending any required review; it must not silently alter bracket history. Any user with tournament access may perform edits under the same baseline permissions, subject to input validation, version checks, and correction workflow; the system does not assume role-based approval.

## 7. Rematch choice — meaning confirmed, operation open

**Confirmed:** when pool rematches are enabled, every pair within a pool meets twice. Each meeting is a distinct match with its own match ID and valid result; each is counted exactly once in applicable rankings. Neither meeting is a replay or replacement of the other. Do not assume a voided or corrected result counts; apply the approved result-correction policy.

Whether pool rematches are enabled for a given event remains a configuration choice. The twice-per-pair requirement applies to pool pairs when enabled. It does not specify elimination rematches or dispute replays; a dispute replay/correction must not be conflated with a valid pool meeting. Record the setting in the versioned rules snapshot.

## 8. Calculation status, audit, and access

Pool standings, elimination resulting places, and the high-score are distinct calculations/outputs. The high-score combines both stages and follows the confirmed order in §5. Loading, incomplete, unadjudicated, or under-review inputs cannot produce an official final result. Show provisional/incomplete versus approved-final status clearly; do not make a provisional view appear official. High-score scope, finalization boundary, and correction handling remain open.

A correction or void affecting a calculation requires deterministic recomputation from the current valid result set. Preserve prior calculation revisions and their source results/policy for audit; record the change and available event/session attribution without assuming individually known identities. Mark impacted outputs provisional while recalculation or review is pending. All users with tournament access have the same editing permissions; there are no judge-only or other role permissions in the MVP. Authentication, public/anonymous access, privacy boundaries, and visibility beyond the common access baseline remain open.

## 9. Cards and audit

**Confirmed:** track yellow, red, and black cards.

**Not specified:** card effects, thresholds, penalties, disqualification, score impact, whether cards attach to a participant or bout, timing, issuer identity, appeals, reversals, or display to public viewers. The application must not invent or automatically apply an effect.

**Proposed data behavior:** each card is a typed event associated with tournament, match, and participant; the current card list/count is derived from events. A correction is represented by a separate reversal/amendment event referencing the original, preserving audit history. Users with tournament access have the same edit permissions; card entry is not restricted to a privileged role. This event-based and reversal design requires approval; rationale and any available event/session attribution remain open.

## 10. Rule decisions and versioning

Before a category draw is finalized, capture a versioned rules/configuration snapshot: durations, threshold, ranking policy, pool sizing semantics, qualifier/seeding rules, card handling/display policy, and rematch interpretation if applicable. Changing a rule after matches start must not silently recalculate completed outcomes. Require an audited change and determine affected records through an explicit correction process.

Track approvals and open decisions in [Open questions and decision log](open-questions.md). Complete all pool rounds before organizers explicitly select individual advancing fencers from each pool; then position only those selected fencers in the separate bracket draft and finalize under approved rules. The app should show users which rules remain unset and prevent finalization when a missing decision makes generation or adjudication ambiguous.
