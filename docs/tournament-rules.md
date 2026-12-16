# Tournament rules and competition design

This is a product/rules boundary document, not a governing HEMA ruleset. It identifies which competition behaviors the application must support and which rule decisions belong to the organizer or tournament authority. A UI control must not turn a proposed default into an undocumented rule.

Status labels: **Confirmed** = explicitly requested; **Proposed** = design suggestion for approval; **Open** = requires a decision before implementing dependent behavior.

## 1. Competition structure

**Confirmed (product user, 2026-12-16):** participants have names, clubs, and categories; multiple categories and duplicate names are allowed. The system supports pools, ranking, and elimination progression. These decisions are not competition-authority approval.

**Implementation status:** the database/UI now persists category pool revisions, schedules pool matches from finalized revisions, supports explicit pool results/corrections, gates persisted individual qualifier selection on completed pool results, and saves a separate manual bracket draft. It still does not calculate standings/rankings, execute elimination bouts, progress winners, or handle withdrawals. The draft's byes and optional third-place choice do not create bouts. The implemented pool workflow is not authority approval of the competition rules.

**Proposed model:** a tournament contains categories; a category may contain ordered stages, normally a pool stage followed by an elimination stage. Each stage has its own configuration and versioned draw revision. Edits remain allowed at any time. A match belongs to exactly one category and stage.

**Open:** multiple pool rounds, repechage/secondary brackets, placement bouts beyond the optional third-place match, team formats, and categories with no pools.

## 2. Stage duration and match end

**Confirmed:** durations are configurable by stage. Time expiry and a configurable score difference are recommendations only; neither automatically ends the match or changes its state. A judge explicitly ends the match, early or after a recommendation.

**Implemented boundary:** scheduling a finalized pool revision accepts one whole-number duration in seconds (1 through 2,147,483,647) and assigns it to each generated pool match. This is not a general stage-duration configuration system. No score-difference recommendation is configured or applied by the current UI.

**Proposed configuration fields:** duration in integer seconds; optional threshold in integer points; stage/category scope; clear indication of enabled recommendations. Store configuration revisions so edits do not silently rewrite history.

**Open decisions:** permitted duration and score ranges, threshold configuration, pause rules, overtime/extension, and presentation of simultaneous recommendations. These do not change the judge-controlled match boundary. Adjudication is possible before either recommendation or afterwards, and edits remain allowed even after completion.

## 3. Shared timer behavior

Timer is a server-authoritative state machine, not a ticking database counter:

- A start/resume command commits `running_since` and a computed `ends_at` using server/database time. A pause commits the remaining time or paused-at state. A client renders a countdown from the last authoritative snapshot and its estimated server offset.
- Never persist per-second ticks. A running timer continues below zero; expiry can be derived from server time without changing match state or starting adjudication.
- The timer may derive a negative display from its authoritative deadline. No scheduled notification or scheduler is required for expiry, and no automatic match end or adjudication transition occurs. If any future unattended update is proposed, it is not specified now and must not itself end or adjudicate the match.
- Timer operations require current `match_version`; duplicate/retried start, pause, or resume uses an idempotency key and cannot extend time twice.

## 4. Pools: generation, balancing, and manual editing

**Confirmed:** the organizer chooses participants per pool or, if that value is absent, number of pools; assignment should balance sizes and minimize same-club concentration; assignments can be rearranged before setup is finalized.

**Confirmed:** participants-per-pool is a maximum; balance sizes as evenly as possible. Club separation is best-effort.

**Open:** how to choose the number of pools when neither option is provided, other size limits, whether club is normalized text or a stable club entity, and whether a club can be unknown.

**Proposed safe generation contract:** require one valid sizing input. For maximum capacity `c`, propose `ceil(N/c)` pools and distribute all `N` participants so sizes differ by at most one, subject to any approved size limits. For desired pool count `k`, create `k` nonempty pools when feasible and distribute sizes differing by at most one. Reject impossible constraints with an explanation rather than dropping participants or creating empty groups.

**Measurable club objective (proposed):** minimize a transparent concentration penalty such as `sum over pools and clubs of choose(count(pool, club), 2)`, subject to pool-size constraints. This penalizes same-club pairs sharing a pool. Use a deterministic heuristic with a stable tie-break (e.g. participant ID), then report the achieved penalty and any avoidable/ unavoidable concentration. Do not claim a globally optimal draw unless the chosen solver proves optimality for that input. A reproducible seed/input version should make generation repeatable.

Manual edits should preserve exactly-once membership and show validation, counts and club concentration; warn about soft club-separation violations. Edits remain allowed at any time. Version changes and identify affected matches; downstream consistency and remediation remain open, not a basis for inventing a restriction.

**Implemented pool setup:** the category UI requires an explicit rematch choice and one sizing mode. Maximum size creates `ceil(entrants / maximum)` pools; requested pool count creates that many pools when feasible. Generation uses stable entrant IDs and balances group sizes, then greedily spreads normalized club text; it is deterministic, but not guaranteed globally optimal. Move/swap controls allow manual edits. Saved drafts and finalized revisions are versioned and historical. Each save requires every current category entrant exactly once, no empty pool, and compliance with selected sizing mode. Registration changes do not mutate a saved revision.

## 5. Pool results and ranking

**Confirmed:** pool standings and elimination resulting places use wins higher first, then points given higher, then points received lower. The final high-score combines pool and elimination: fencers who reached elimination come before those who did not; clear elimination ranks take precedence; elimination participants without clear ranks are ordered by wins higher, points given higher, then points received lower; non-qualifiers follow. The definition of a clear rank and ordering among non-qualifiers are open. The high-score is distinct from pool standings and elimination places.

**Confirmed:** equal standings remain tied for now; cards have no automatic effects. **Open and must not be guessed:** how forfeits/withdrawals/voids affect statistics, minimum bouts, exact high-score aggregation and scope/completion. Do not invent a tie-break or aggregation formula.

**Implemented results boundary:** scheduled pool matches have an explicit A/B/no-winner result and scores; judge completion checks that the submitted score matches the current scoreboard and records the result separately from live match state. Completion does not pause the timer or lock timer, score or card controls. Later live scoreboard edits do not change the recorded result; only explicit result correction appends a new version with an optional reason. Each meeting has its own scheduled match ID; a rematch reverses sides and remains a distinct scheduled match. No standings/ranking or calculation consumes these results yet.

**Proposed calculation inputs:** count only adjudicated, valid matches applicable to the calculation; represent corrected/voided outcomes explicitly; derive wins/points given/points received from the authoritative current result projection, not client-entered totals. Define whether points given/received use the perspective of each participant, and test that each bout contributes exactly once to each side. A valid pool rematch is a separate match and contributes once as its own result to applicable calculations. If pool rematches are enabled, every pair in each pool meets twice; the two meetings are not a replacement or replay of one another. Each has its own match ID and valid result. This rule does not establish elimination rematches or dispute replays.

Pool and elimination-place directions are fixed: wins higher, points given higher, points received lower; equal standings remain tied. High-score directions for elimination participants without a clear elimination rank are the same. The remaining high-score details include the exact meaning of a clear elimination rank, edge-case aggregation, ordering among non-qualifiers, exceptional outcomes and eligibility/scope/completion. The confirmed sequence is: elimination participants before non-qualifiers; clear elimination ranks take precedence among elimination participants; otherwise compare wins, points given, points received in the specified directions; non-qualifiers follow. Do not invent clear-rank meaning, non-qualifier order or aggregation. Obtain authority examples first; only an approved, complete calculation is final.

**High-score open boundary:** qualifier precedence and comparison directions are confirmed. Clear rank, non-qualifier ordering, edge-case aggregation, exceptional outcomes, eligibility, scope and finalization remain open. Obtain competition-authority examples first; implement no final calculation or invented formula in their absence.

## 6. Elimination bracket and progression

**Confirmed:** initially use single elimination with organizer-confirmed byes and an optional third-place match. Edits are allowed at any time.

All pool rounds must be complete before qualifier selection begins. Organizers explicitly select the individual fencers advancing from each pool; pool counts may differ (for example, six from pool 1, six from pool 2, and five from pool 3). The system must not silently advance fencers based on rank or standings. Pool standings may be shown as information for organizers, but do not determine the selected entrants automatically.

Qualifier selection is a persisted, versioned step distinct from the subsequent elimination-bracket draft. The organizer first records which individual fencers advance from each pool, then positions those selected fencers in the bracket draft (including accessible alternatives to drag-and-drop). Validate that selected entrants belong to the correct pool and category, are not selected more than once, and are neither omitted from nor replaced in the bracket draft. Do not mix participants across categories or pools during selection. Selection saves and edits must be audited and revision-checked; concurrent stale edits must be rejected with the current revision exposed so the user can review and reapply or abandon the change. These controls do not imply role-specific permissions.

**Implemented gate and draft boundary:** qualifier selection is enabled only when the current pool revision is finalized, the schedule is valid/current, and all scheduled pool matches are completed with results. The organizer may select any number from each pool; there is no rank display or automatic selection. The database validates category/pool membership and uniqueness and records the source pool. An empty selection is currently accepted by the UI and storage, but zero-qualifier policy remains open. The separate draft requires each selected entrant exactly once but permits additional unresolved/bye slots. The `thirdPlace` value records intent only. These records are immutable revisions, but the UI does not create an elimination tree or enforce bracket topology.

Do not impose a common qualifier count across pools, infer a count from rank, or invent rank-based eligibility restrictions. Rank limits, seeding, cross-pool pairing, bracket sizes, bye allocation and zero qualifiers remain open. Edits after bracket finalization are allowed; their downstream remediation is unresolved.

Pool-draw and elimination-bracket finalization are separate boundaries. Only after all pool rounds are complete may organizers select qualifiers and prepare the bracket. Retain the finalized selection/layout revision for scheduling and progression, and preserve later edits as history; how to reconcile affected downstream matches remains open.

**Proposed structural model:** represent each bracket slot as either a resolved participant, a bye, or a pending winner reference to a prior match. Generate a bracket tree from an explicitly approved entrant list and seeding policy. Allocate byes under an approved policy and require organizer confirmation; do not create a fake completed match.

**Progression transaction:** finalizing a valid result updates the match outcome and downstream slot/advancement record atomically. Use a uniqueness guard so retries cannot advance twice. A downstream bout needs resolved entrants; remediation of later corrections remains open.

**Implemented stale handling:** pool schedules retain their source pool revision. The UI/RPC can report a schedule needing review after its source pool revision or registrations change; existing pool matches are not rewritten or automatically rescheduled. If a pool result is corrected after qualifier selection, the selection's saved result fingerprint no longer matches and the selection/draft are reported stale/needs review. Timer, score and card state remain editable after pool-match completion, but those live edits do not change the recorded result; only explicit result correction appends a result version. No automatic recalculation or reconciliation occurs.

**Elimination correction proposal (not implemented):** if a future upstream edit affects an already completed downstream elimination match, leave that match unchanged and flag the match/path for review rather than silently rewriting it. No elimination bouts currently exist, so completed downstream elimination-bout review flags, and reconciliation of incomplete downstream elimination bouts, are not implemented. Do not describe the current pool stale flags as elimination review.

Calculate elimination resulting places from the applicable elimination-round results with the same priority order used for pool standings: wins, then points given, then points received. This specifies ranking criteria only; it does not decide how resulting places correspond to championship-bracket positions, how participants eliminated in different rounds are compared, or whether bracket position takes precedence. Those interactions remain open for a rules decision; do not encode an assumed placement policy. A correction that changes an applicable result triggers recalculation of affected places and marks them provisional pending any required review; it must not silently alter bracket history. Any user with tournament access may perform edits under the same baseline permissions, subject to input validation, version checks, and correction workflow; the system does not assume role-based approval.

## 7. Rematch choice

**Confirmed:** when pool rematches are enabled, every pair within a pool meets twice. Each meeting is a distinct match with its own match ID and valid result; each is counted exactly once in applicable rankings. Neither meeting is a replay or replacement of the other. Do not assume a voided or corrected result counts; apply the approved result-correction policy.

Organizers explicitly choose whether pool rematches are enabled for a given event. The twice-per-pair requirement applies to pool pairs when enabled. It does not specify elimination rematches or dispute replays; a dispute replay/correction must not be conflated with a valid pool meeting. Record the setting in the versioned rules snapshot.

## 8. Calculation status, audit, and access

Pool standings, elimination resulting places, and the high-score are distinct outputs. Obtain authority examples before implementing a final high-score or inventing elimination-place interpretation. Loading, incomplete, unadjudicated, or under-review inputs cannot produce an official final result. High-score scope, finalization boundary, and correction handling remain open.

A correction or void affecting a calculation requires review and, once policy is defined, deterministic recomputation from the current valid result set. Preserve prior revisions and attribution where available. Mark impacted outputs provisional. Editing is public for now, with no roles; privacy boundaries remain open.

## 9. Cards and audit

**Confirmed:** track yellow, red, and black cards without automatic effects.

**Not specified:** future card effects, attachment, timing, issuer identity, appeals, reversals, or display to public viewers. The application must not invent or automatically apply an effect.

**Proposed data behavior:** each card is a typed event associated with tournament, match, and participant; the current card list/count is derived from events. A correction is represented by a separate reversal/amendment event referencing the original, preserving audit history. Users with tournament access have the same edit permissions; card entry is not restricted to a privileged role. This event-based and reversal design requires approval; rationale and any available event/session attribution remain open.

## 10. Rule decisions and versioning

Capture a versioned rules/configuration snapshot: durations, threshold, ranking policy, pool sizing, qualifier/seeding rules, card handling/display and rematch choice. Rule edits remain allowed at any time; preserve history and do not silently recalculate completed outcomes. Determine remediation of affected records through an as-yet unresolved process.

Track approvals and open decisions in [Open questions and decision log](open-questions.md). Complete all pool rounds before organizers explicitly select individual advancing fencers from each pool; then position only those selected fencers in the separate bracket draft and finalize under approved rules. The app should show users which rules remain unset and prevent finalization when a missing decision makes generation or adjudication ambiguous.
