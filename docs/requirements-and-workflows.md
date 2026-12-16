# Requirements and workflows

This document states the user-facing scope and observable outcomes for the planned app. It separates confirmed requirements from proposed interaction details and unresolved policy. The rules and data mechanics are expanded in [Tournament rules](tournament-rules.md), [Architecture](architecture.md), and [Data and realtime](data-and-realtime.md).

## Implementation status (current)

The implemented scope now includes persistent category pool revisions, pool schedule generation, scheduled pool match results and corrections, individual qualifier selection after pool completion, and separate persisted bracket drafts, in addition to public tournament/workspace and shared-match operations. Workspace, match, schedule and advancement views use request/polling reads, not Supabase Realtime. Implemented names are not unique; a participant may be registered in multiple categories; a category entry is unique per participant/category pair.

The bracket is a manual draft, not executable elimination: no elimination bouts, result/progression path, standings/ranking, CSV export, or completed downstream elimination-bout review flags exist. Pool-level review flags cover stale pool/schedule/registration context and stale qualifier/draft snapshots. Deletion or withdrawal is not implemented. Outside scheduled pool matches, matches do not have category, participant, pool, round, or bracket associations. Authentication/authorization/roles and real Supabase/browser/concurrent-session verification are not confirmed. Requirements below remain plans except where expressly marked implemented. See [README](../README.md) for migration and access warnings.

## 1. Product boundary and status

### Confirmed

- The product is for managing HEMA tournaments.
- The chosen direction is Next.js + managed Supabase + Vercel. Internet access at the venue is expected.
- Plan for 1–20 rings, multiple devices showing the same match scoreboard/timer, approximately 2–3 viewers per ring, and operators.
- Organizers register participants with a name, club, and category; configure stage durations; create and revise pools; then select and finalize elimination after all pool rounds are complete.
- The user decided on 2026-12-16: all data is publicly readable and editable for now, with no authentication or authorization at all. No roles exist and all edits are allowed at any time; roles may be introduced later. Judges decide as a workflow, not as privileged users. Preserve history. If an edit affects an already completed downstream match, leave that completed match unchanged and flag it for review; behavior for downstream matches that are not completed remains open. Public access means public personal data and is not privacy compliance; do not use or deploy live participant data before applicable obligations are approved.
- A tournament has a unique identifier; each match has a unique identifier.
- Time expiry and a configured score difference are recommendations only. Neither changes match state or ends the match; a judge explicitly ends it and decides the result, early or after a recommendation. A running timer continues below zero.
- Record yellow, red, and black cards; rank pool participants and elimination places by wins higher, points given higher, then points received lower. After all pool rounds, organizers explicitly select individual advancing fencers from each pool; counts may differ by pool. They then position the selected fencers in a separate elimination-bracket draft and finalize it. Advancement is not automatically inferred from rank. The final high-score combines pool and elimination: fencers who reached elimination come before those who did not; clear elimination ranks take precedence; elimination participants without clear ranks are ranked by wins higher, points given higher, then points received lower; non-qualifiers follow. The definition of a clear rank, order among non-qualifiers, and exact aggregation in edge cases remain open.
- Provide on-demand CSV at any time, especially at event completion. The user recommended a consistent snapshot of approved tournament, participant, match, card and result records, with status and version and no proposed retention. Exact fields, layout, privacy, spreadsheet fidelity, limits and retention remain open.
- If pool rematches are enabled, every pair in a pool meets twice; each valid meeting is a distinct match counted once. This does not define elimination rematches or dispute replays.
- Organizers explicitly choose rematches; participants-per-pool is a maximum, pools are balanced as evenly as possible, and club separation is best-effort. Multiple categories and duplicate names are allowed. Equal standings remain tied. Cards have no automatic effects. Initially use single elimination with organizer-confirmed byes and an optional third-place match.
- Target current major mobile/tablet browsers, keyboard operation and WCAG 2.2 AA at release, subject to testing. Use paper fallback and reviewed reconciliation.

### Proposed, subject to approval

- One tournament contains one or more competition categories; each category has its own entries, stage configuration, pools, and bracket. Do not mix category participants in pools or bouts.
- Provide setup, score-operation, and scoreboard workflows without role-specific permissions; editing is public for now.
- Pool setup is finalized for pool play. After all pool rounds, save a versioned individual qualifier selection per pool, then separately draft and finalize bracket positions. Finalized draws are versioned; later edits remain allowed and their downstream remediation is open.
- A match scoreboard is a read projection of server-persisted match state, not the authority for results.
- Every user-visible action has success/failure feedback, clear match/tournament identity, and a recovery path for stale data or a lost connection.

## 2. Actors

| Actor | Goal | Access status |
|---|---|---|
| Tournament user | Create tournament, enter participants, configure stages, generate/edit pools and bracket, finalize setup, monitor progress, correct records | Public read/edit for now; no authentication, authorization or roles |
| Judge workflow participant | Operate score/timer, record cards, adjudicate and submit or edit result | A workflow description only; not a privileged role or distinct authorization class |
| Scoreboard display user | See current match, scores, cards as approved for display, and timer across devices | A presentation/use case, not a read-only role; displayed fields and privacy remain open |

The same public edit baseline applies to every user. A URL or ID is not protection, and the recommended private-by-default privacy posture conflicts with public editing and needs clarification. Actor attribution may use available session/event context; do not assume every user is individually identified.

## 3. Core journeys and acceptance criteria

### A. Create a tournament and enter participants

**Implemented:** the setup page creates a tournament and optionally its first match, or creates a match for an existing tournament UUID. The tournament workspace can create/edit category names, create/edit participant name and club fields, optionally register a new participant during creation, and register an existing participant in another category. Names are not unique; duplicate participant/category names and multiple-category membership are allowed.

**Not implemented:** import/bulk registration, participant or registration deletion/withdrawal, participant identity merging, and match-category/participant assignment.

1. Organizer creates a tournament and receives a durable, unique tournament ID plus a human-readable code/name for finding it.
2. Organizer creates or selects a category and adds each participant’s name, club, and category membership.
3. Organizer reviews duplicates, missing required fields, and category consistency before stage generation.

**Acceptance criteria**

- IDs are unique and never reused; human-readable labels are not treated as database identity.
- Required fields are validated on both the server and in the UI. A participant cannot enter a category different from the one selected for the generated stage.
- Duplicate names are valid; warnings assist review without assuming two people are identical. A participant may enter multiple categories. Identity resolution remains to be designed.
- An import or bulk registration feature is not in confirmed scope; if later added, it must preview and validate before committing.

### B. Configure stages and generate pools

**Implemented:** for one category at a time, the organizer explicitly selects whether rematches are allowed and chooses either a maximum pool size or a requested pool count. The UI generates a deterministic balanced draft from current registrations, with best-effort club spreading, and permits manual move/swap edits. A draft can be saved or finalized as a versioned revision. It does not configure a general stage policy, score-difference recommendation, or duration at pool-setup time. Scheduling later asks for one shared duration in seconds.

1. Organizer chooses a category, configures stage durations and score-difference recommendation, and explicitly chooses whether pool rematches are enabled.
2. Organizer chooses either participants-per-pool or, if that input is absent, desired number of pools.
3. System creates a proposed pool assignment and explains the resulting sizes and any club concentration that could not be avoided.
4. Organizer drags participants between pools, reviews the result, and saves a setup draft.

**Acceptance criteria**

- Exactly one pool-sizing input is active for a generation operation; conflicting or invalid inputs are rejected with an actionable message.
- Generated groups contain all eligible participants exactly once, have no empty pools, and are as evenly balanced as possible. Participants-per-pool is a maximum.
- Club distribution is an explicitly measurable best-effort objective (see [Tournament rules](tournament-rules.md)); the app never claims globally optimal separation unless that is proven for the selected algorithm.
- Retain assignment-change history through revisions; the exact attribution and event detail remain open.
- A user can undo or revert a draft arrangement before finalization.

### C. Complete pools, select qualifiers, and finalize an elimination layout

**Implemented:** after the saved pool revision is finalized, a schedule exists, and every scheduled pool match has a completed result, the UI allows explicit selection of individual entrants from each pool. Pool counts may differ; no standings or rank is calculated or used. The selection is persisted as a versioned revision. The next step separately saves a manually arranged bracket draft with exact qualifier coverage, unresolved slots and explicit byes. An optional third-place setting records intent. This does not finalize an executable elimination draw or create/progress bouts. See [Tournament rules](tournament-rules.md) for the distinction between this implementation and the intended competition workflow.

1. Complete all pool rounds and adjudicate the pool results required for selection.
2. Organizers explicitly choose the individual fencers who advance from each pool. Counts may differ between pools (for example 6/6/5). The system does not automatically advance fencers based on rank.
3. Save the selected entrants as a versioned, auditable selection. Validate pool/category membership and uniqueness; do not silently accept duplicate or cross-pool/category selections.
4. Draft the bracket separately by positioning only the selected fencers. Validate that every selected entrant appears exactly once and that no unselected or unrelated entrant is added. Provide accessible keyboard and non-drag controls as well as drag-and-drop.
5. Finalize the elimination bracket; its selection/layout revision is used for scheduling and progression. Later edits remain allowed and historical revisions are retained.

**Acceptance criteria**

- Selection is blocked until every pool round is complete. There is no automatic advancement by rank.
- Selection records identify each advancing fencer and their source pool; counts may differ by pool. Do not enforce an unapproved rank-eligibility restriction.
- Duplicate selections and category/pool mismatches are rejected. The bracket draft must include each selected entrant exactly once, with no selected entrant omitted and no unselected entrant inserted.
- Selection is persisted, versioned, and auditable separately from bracket positioning. A stale concurrent edit receives a revision conflict and can be reapplied after inspection. Edits remain allowed after finalization. If an edit affects an already completed downstream match, leave that match unchanged and flag it for review; reconciliation of downstream matches that are not completed remains open.
- Selection and bracket-positioning controls are keyboard accessible and have non-drag alternatives, with accessible feedback for source pool, selected status, and bracket position.
- A bracket is structurally complete: each bout has valid sides or an explicitly recorded bye; each advancing path leads to one final winner position.
- Byes do not create phantom played matches, scores, cards, or pool results.
- Single elimination is initial format; byes require organizer confirmation and a third-place match is optional. Rank eligibility, seeding, bracket sizes, zero qualifiers and downstream remediation remain open. Pool and bracket finalization are distinct.

### D. Run and view a match

**Implemented for scheduled pool matches:** scheduling creates matches with a common user-entered duration. The shared match screen provides timer/score/card operations. To complete a scheduled pool match, a user explicitly chooses A wins, B wins, or no winner and confirms the current displayed scores; outcome is not inferred. Completion may occur early or after expiry. It records a separate result and does not pause the timer or lock timer, score or card controls. Later live scoreboard edits do not change that result; only explicit result correction appends a new result version with an optional reason, leaving previous result versions in history. This is a public workflow, not judge authentication. No equivalent elimination-match completion/progression is implemented.

1. Operator opens a match identified by tournament and match ID, checks category, stage, participants, ring, and current version.
2. Operator starts/pauses/resumes the timer and records scores and card events using the same public controls available to all users.
3. Other devices see the same persisted state through periodic polling (currently every three seconds); Supabase Realtime subscription is future scope.
4. Time and score may suggest ending the match, but do not change its state. A judge explicitly ends the match and records the result, either early or after a recommendation.
5. Users with tournament access can view the result and progression; a correction uses an explicit audited process. All such users have the same editing permissions.

**Acceptance criteria**

- The implemented match slice polls the latest committed match state and rejects stale timer/score/card commands by version. Multi-device convergence through a Realtime subscription remains future scope.
- Countdown display is derived from server-set start/deadline values. No per-second timer ticks are written to the database.
- A client timer is only a display; changing device clock or disconnecting does not alter authoritative elapsed time.
- Neither recommendation changes match state, automatically starts adjudication, declares a winner, or ends the match. The running timer continues negative until explicitly controlled. No scheduled notification or automatic match-end behavior is required.
- Result submission is atomic and idempotent: retrying the same request cannot create a second result or advance the bracket twice.
- For the implemented pool workflow, completion records the explicit result without stopping the timer or disabling timer/score/card controls. Later live scoreboard edits do not change that result; explicit result correction appends a result revision. There is no elimination advancement to apply atomically.
- A future upstream correction affecting a completed downstream elimination bout must not automatically rewrite that bout; it should be flagged for review. This is not implemented because no executable elimination bouts exist.

### E. Optional pool rematches

**Confirmed:** if pool rematches are enabled, every pair in each pool meets twice. Each is a distinct match with its own match ID and result, and each valid meeting contributes exactly once to applicable rankings. It is not a replay or replacement of the other meeting. A voided or corrected result is not presumed valid; approved correction policy determines its effect. Whether to enable pool rematches is a tournament configuration choice. This does not define elimination rematches or dispute replays. See [Open questions](open-questions.md).

### F. Standings, elimination places, and final high-score

These are separate outputs and workflows, even though they use the same confirmed ranking priority:

1. **Pool standings** rank pool participants from valid, adjudicated pool-match results, by wins higher, then points given higher, then points received lower.
2. **Elimination resulting places** use the same priority and directions. Do not infer how these places map to championship bracket positions or compare participants eliminated in different rounds; the exact clear-place interpretation remains open.
3. **High-score** combines pool and elimination results. Fencers who reached elimination precede those who did not; clear elimination ranks take precedence; elimination participants without clear ranks are ordered by wins higher, points given higher, then points received lower; non-qualifiers follow. The definition of a clear rank, non-qualifier ordering, and exact aggregation in edge cases remain open. Completion/scope of final publication also remains open.

Equal standings remain tied. Treatment of forfeits/byes/withdrawals/voids/corrections, high-score scope, and aggregation remain undecided. Obtain competition-authority examples before implementing a final high-score or inventing elimination-place interpretation. A completed valid pool rematch is included once. Do not present unresolved data as final; preserve prior calculation inputs and mark affected displays provisional during review without silently rewriting bracket history.

All users share the same public edit baseline and read the same committed calculation/version. Privacy boundaries remain open.

**Acceptance examples**

- With pool rematches enabled, every pair in each pool has two distinct scheduled meetings. Each valid result contributes once; retrying a submission does not count it twice.
- Pool standings and elimination places compare wins descending, points given descending, points received ascending. For example, among competitors tied on wins, greater points given ranks higher; if still tied, fewer points received ranks higher.
- For high-score, fencers who reached elimination rank ahead of non-qualifiers, and a clear elimination rank takes precedence. Among elimination participants without clear ranks, compare wins descending, points given descending, points received ascending. Non-qualifiers follow; their internal ordering is intentionally unspecified.
- A fencer with a clear elimination rank precedes an elimination participant without a clear rank even if the latter has better wins or points; do not define what qualifies as a clear rank in this test.
- High-score inputs combine pool and elimination results. Do not invent a clear-rank definition, non-qualifier ordering, or exact aggregation in edge cases. Pool-only or elimination-only high-score output is incorrect.
- A voided or corrected match is not automatically counted as a valid rematch result. After an authorized correction, calculations use the current valid result set, preserve the prior calculation/audit trail, and show affected outputs as provisional until recalculation/review is complete.
- Finishing a pool match can update pool standings but does not by itself establish that the elimination stage’s resulting places or the combined high-score are final.
- After all pool rounds are complete, organizers explicitly select individual advancing fencers from each pool, with potentially different counts per pool, then separately position those fencers in and finalize the bracket. No rank-based automatic advancement is assumed.
- Two users with tournament access have the same edit permissions, including the score/judge workflow and CSV download capability. Simultaneous edits use version conflicts and explicit reapplication; neither role nor last-write-wins silently selects a winner.
- A high-score must not be labeled final before its approved scope is complete; the “last match” and final approval/correction process remain open.
- A client loading a calculation or missing required results does not label a partial result “final”; two clients receiving the same committed calculation revision show the same values and status.
- Elimination resulting places use the same priority sequence as pool standings, without silently inventing how an elimination-round place maps to a championship bracket position.

### G. Recover from network interruption or conflicting edits

1. Client indicates online/reconnecting status; it retains no claim that an unacknowledged score change was committed.
2. On reconnect, client obtains an authoritative snapshot, subscribes to changes, and applies only events newer than its snapshot version.
3. If an operator action was not acknowledged, client reloads the match, determines whether the operation committed, and retries with the same idempotency key only if safe.
4. A version conflict shows the newly committed state and asks the operator to reapply or abandon the change.

**Acceptance criteria**

- No client-side queued score operation is silently replayed against a newer match state.
- The current polling mechanism refreshes match state after connectivity returns; no Realtime notification stream or subscription failure state exists.
- The client shows stale/unavailable status and disables controls until a current snapshot is available. Writes go through the server command route.
- Pool schedules are historical snapshots of a pool revision. If pool setup/registrations change, the schedule can be marked for review but its matches are not silently rebuilt. A correction that changes the result fingerprint marks saved qualifier selection and its dependent bracket draft stale/needs review. These are pool/advancement review signals; completed downstream elimination-bout review is not implemented.

### H. Download a tournament CSV snapshot

1. A user opens the tournament and activates “Download CSV snapshot” at any point, including after completion. Export follows the public editing baseline; privacy boundaries remain open.
2. The server checks the configured access/privacy boundary and captures all included records across the tournament’s categories from one transactionally consistent view of committed database state. The file identifies its snapshot time, time-zone convention, format/schema version, record types, and each record’s status.
3. If approved ranking/calculation data is available, the snapshot preserves whether it is provisional, incomplete, under review, or approved final. It never upgrades provisional data to official, computes a new result by guesswork, or fabricates absent results.
4. The user receives a complete file or a clear failure message with a safe next step. No partial/truncated file is offered as a successful snapshot.

**Acceptance criteria**

- An export taken while records are being updated is internally consistent: all included data reflects one server-side committed snapshot, not a mixture of revisions. A retry or later download may be a newer snapshot and is identified as such.
- The export distinguishes heterogeneous records (for example category, participant, match, card, and calculation records) and their statuses instead of implying they share one lifecycle. The final record-type inventory and exact columns/layout remain open.
- Include approved available rankings only with their actual status and scope; show missing/not-yet-calculated information as absent or explicitly incomplete according to the approved schema. Never label a provisional calculation official or infer a missing result.
- Timestamp representation is unambiguous; a passed timer deadline does not imply a committed match-state transition. A running timer may be negative.
- Only fields approved under the still-open privacy boundary are exported. The same public access baseline applies as editing.
- CSV encoding and escaping preserve Unicode text and valid CSV structure, including commas, quotes, and embedded line breaks. Spreadsheet formula-injection risks are mitigated and the chosen mitigation’s data-fidelity tradeoffs are documented (see [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection)).
- Access-policy, snapshot-consistency, and size/limit failures are visible and actionable; the client never silently treats an error or truncated transfer as a successful export.
- UI controls are keyboard operable, have an accessible name and focus indication, announce progress/success/failure accessibly, and do not rely on color alone. Generation must not block ordinary tournament operation.
- CSV is a point-in-time data snapshot for review/analysis, not a database restore backup or a guarantee that importing it can recreate tournament state.

## 4. Validation and guardrails

- Validate on the server: tournament/category scope, stage state, allowed transition, participant eligibility, score input bounds (to be configured), threshold configuration, card type, match version, and the configured access boundary. Input validation, concurrency control, and audit do not depend on a privileged role.
- Database constraints protect referential integrity, uniqueness, legal enum values, nonnegative/valid values, and one result per match.
- Do not delete finalized matches, results, card events, or participants that are referenced by competition history through ordinary UI actions. Prefer audited correction, withdrawal, or void status.
- Allow setup and other edits at any time, including after finalization. Retain history; the handling of affected matches and progression remains unresolved and must not be silently invented.
- Error messages should name the failed action, current state/version where safe, and the next step. Do not expose credentials, private participant data, or internal stack traces.

## 5. Accessibility and interaction requirements

- Target WCAG 2.2 AA for release on current major mobile/tablet browsers with keyboard support; verify against the eventual UI and assistive technology. This is not a claim of conformance.
- Drag-and-drop must have equivalent keyboard controls: focusable participant and destination, move-to-pool / move-to-bracket-position actions, clear focus order, and announcements of the participant, source, destination, and updated assignment.
- Provide non-drag alternatives such as select destination + “Move” and accessible ordering controls. Pointer movement must not be the only way to reorganize.
- Screen readers receive explicit labels for score controls, timer state, card type, match identity, result state, and connection status. Do not rely on color alone for yellow/red/black or win/loss.
- Negative time is visually highlighted in a distinct color and has a non-color indication, such as a visible “Negative time” label and/or a minus sign.
- Support touch targets suitable for ringside use, visible focus, sufficient contrast, zoom/reflow, reduced motion, and confirmation/undo for consequential actions.
- Make live announcements meaningful and restrained; avoid announcing every timer tick. Announce state transitions, score/result changes, and connection recovery.
- Design large, glanceable ring display typography with a compact operator mode; validate at realistic viewing distances and device sizes.

## 6. Out of scope until explicitly approved

Offline-authoritative scoring, automatic rule interpretation of cards, federation-specific rules, participant self-registration, payments, scheduling optimization, data imports, multilingual support, public search, and dispute workflows beyond recording an authorized correction. The CSV snapshot download is confirmed scope; its exact schema, fields, access policy, record set, compatibility targets, and operational limits remain open rather than out of scope.
