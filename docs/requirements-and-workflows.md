# Requirements and workflows

This document states the user-facing scope and observable outcomes for the planned app. It separates confirmed requirements from proposed interaction details and unresolved policy. The rules and data mechanics are expanded in [Tournament rules](tournament-rules.md), [Architecture](architecture.md), and [Data and realtime](data-and-realtime.md).

## 1. Product boundary and status

### Confirmed

- The product is for managing HEMA tournaments.
- The chosen direction is Next.js + managed Supabase + Vercel. Internet access at the venue is expected.
- Plan for 1–20 rings, multiple devices showing the same match scoreboard/timer, approximately 2–3 viewers per ring, and operators.
- Organizers register participants with a name, club, and category; configure stage durations; create and revise pools; then select and finalize elimination after all pool rounds are complete.
- MVP editing permissions are the same for every user who has tournament access; there are no roles and no judge-only authorization. Judges make score decisions as a workflow, not as privileged users. Authentication and public, link-based, or anonymous access are unspecified; a URL or ID is not a security boundary, so use trusted access until an unauthenticated internet deployment is secured.
- A tournament has a unique identifier; each match has a unique identifier.
- Matches end on time or when a configured score-difference threshold is met. Judges decide or edit the final score/result.
- Record yellow, red, and black cards; rank pool participants and elimination places by wins higher, points given higher, then points received lower. After all pool rounds, organizers explicitly select individual advancing fencers from each pool; counts may differ by pool. They then position the selected fencers in a separate elimination-bracket draft and finalize it. Advancement is not automatically inferred from rank. The final high-score combines pool and elimination: fencers who reached elimination come before those who did not; clear elimination ranks take precedence; elimination participants without clear ranks are ranked by wins higher, points given higher, then points received lower; non-qualifiers follow. The definition of a clear rank, order among non-qualifiers, and exact aggregation in edge cases remain open.
- Provide an option to download a CSV snapshot of the current tournament state at any time, especially at the end of the event. The snapshot covers the tournament across its categories and only fields/records approved for the requesting user; exact fields, layout, included record types, and export permissions remain open.
- If pool rematches are enabled, every pair in a pool meets twice; each valid meeting is a distinct match counted once. This does not define elimination rematches or dispute replays.

### Proposed, subject to approval

- One tournament contains one or more competition categories; each category has its own participants, stage configuration, pools, and bracket. Do not mix category participants in pools or bouts.
- Provide setup, score-operation, and scoreboard workflows; they do not imply role-specific permissions. Everyone who has access can edit under the MVP baseline. Whether access requires authentication or is public, link-based, or anonymous remains open.
- Pool setup is a draft until explicitly finalized for pool play. After all pool rounds, the organizer saves a versioned individual qualifier selection per pool, then separately drafts and finalizes bracket positions for those selected fencers. Each finalized draw is versioned; subsequent edits require an explicit correction workflow.
- A match scoreboard is a read projection of server-persisted match state, not the authority for results.
- Every user-visible action has success/failure feedback, clear match/tournament identity, and a recovery path for stale data or a lost connection.

## 2. Actors

| Actor | Goal | Access status |
|---|---|---|
| Tournament user | Create tournament, enter participants, configure stages, generate/edit pools and bracket, finalize setup, monitor progress, correct records | All users with access have the same editing permissions; authentication/access model remains open |
| Judge workflow participant | Operate score/timer, record cards, adjudicate and submit or edit result | A workflow description only; not a privileged role or distinct authorization class |
| Scoreboard display user | See current match, scores, cards as approved for display, and timer across devices | A presentation/use case, not a read-only role; anyone with tournament access has the same editing permissions. Public vs invitation-only access and displayed fields remain open |

The same permission baseline applies to every user who has access. Authentication and public/anonymous access have not been decided. A public URL or unguessable ID does not protect an internet deployment; recommend trusted access until access is secured. Future authorization/RLS boundaries must not introduce hidden role requirements. Actor attribution may use available session/event context; do not assume every user is individually identified.

## 3. Core journeys and acceptance criteria

### A. Create a tournament and enter participants

1. Organizer creates a tournament and receives a durable, unique tournament ID plus a human-readable code/name for finding it.
2. Organizer creates or selects a category and adds each participant’s name, club, and category membership.
3. Organizer reviews duplicates, missing required fields, and category consistency before stage generation.

**Acceptance criteria**

- IDs are unique and never reused; human-readable labels are not treated as database identity.
- Required fields are validated on both the server and in the UI. A participant cannot enter a category different from the one selected for the generated stage.
- Duplicate-name warnings assist review but do not assume two people with the same name are identical. A deliberate duplicate resolution/identity process remains to be designed.
- An import or bulk registration feature is not in confirmed scope; if later added, it must preview and validate before committing.

### B. Configure stages and generate pools

1. Organizer chooses a category and configures stage durations and score-difference end condition.
2. Organizer chooses either participants-per-pool or, if that input is absent, desired number of pools.
3. System creates a proposed pool assignment and explains the resulting sizes and any club concentration that could not be avoided.
4. Organizer drags participants between pools, reviews the result, and saves a setup draft.

**Acceptance criteria**

- Exactly one pool-sizing input is active for a generation operation; conflicting or invalid inputs are rejected with an actionable message.
- Generated groups contain all eligible participants exactly once, have no empty pools, and are as balanced as possible under the selected size interpretation.
- Club distribution is an explicitly measurable best-effort objective (see [Tournament rules](tournament-rules.md)); the app never claims globally optimal separation unless that is proven for the selected algorithm.
- Every assignment change is auditable at least through a draft revision/version; whether to preserve a full editor/action history is open.
- A user can undo or revert a draft arrangement before finalization.

### C. Complete pools, select qualifiers, and finalize an elimination layout

1. Complete all pool rounds and adjudicate the pool results required for selection.
2. Organizers explicitly choose the individual fencers who advance from each pool. Counts may differ between pools (for example 6/6/5). The system does not automatically advance fencers based on rank.
3. Save the selected entrants as a versioned, auditable selection. Validate pool/category membership and uniqueness; do not silently accept duplicate or cross-pool/category selections.
4. Draft the bracket separately by positioning only the selected fencers. Validate that every selected entrant appears exactly once and that no unselected or unrelated entrant is added. Provide accessible keyboard and non-drag controls as well as drag-and-drop.
5. Finalize the elimination bracket; its frozen selection/layout revision is used for scheduling and progression.

**Acceptance criteria**

- Selection is blocked until every pool round is complete. There is no automatic advancement by rank.
- Selection records identify each advancing fencer and their source pool; counts may differ by pool. Do not enforce an unapproved rank-eligibility restriction.
- Duplicate selections and category/pool mismatches are rejected. The bracket draft must include each selected entrant exactly once, with no selected entrant omitted and no unselected entrant inserted.
- Selection is persisted, versioned, and auditable separately from bracket positioning. A stale concurrent edit receives a revision conflict and cannot overwrite a newer selection; the user can inspect the committed state and reapply or abandon the change. Any post-finalization correction follows an explicit audited workflow; its permitted scope remains open.
- Selection and bracket-positioning controls are keyboard accessible and have non-drag alternatives, with accessible feedback for source pool, selected status, and bracket position.
- A bracket is structurally complete: each bout has valid sides or an explicitly recorded bye; each advancing path leads to one final winner position.
- Byes do not create phantom played matches, scores, cards, or pool results.
- Rank-based eligibility limits, seeding/cross-pool pairing, bracket size, byes, zero qualifiers, and changes after bracket finalization remain open until approved. Pool-draw finalization and bracket finalization are distinct.

### D. Run and view a match

1. Operator opens a match identified by tournament and match ID, checks category, stage, participants, ring, and current version.
2. Operator starts/pauses/resumes the timer and records scores and card events using authorized controls.
3. Other devices subscribe to the same persisted state and display changes.
4. At a configured match-end condition, the match enters a pending-adjudication state; a judge confirms/edits scores and records the result.
5. Users with tournament access can view the result and progression; a correction uses an explicit audited process. All such users have the same editing permissions.

**Acceptance criteria**

- All devices converge on the latest committed server state; stale clients cannot silently overwrite a newer score/result.
- Countdown display is derived from server-set start/deadline values. No per-second timer ticks are written to the database.
- A client timer is only a display; changing device clock or disconnecting does not alter authoritative elapsed time.
- A threshold or time expiry does not invent a winner or final score. The chosen policy for remaining adjudication is explicit; proposed handling is in [Tournament rules](tournament-rules.md).
- Result submission is atomic and idempotent: retrying the same request cannot create a second result or advance the bracket twice.

### E. Optional pool rematches

**Confirmed:** if pool rematches are enabled, every pair in each pool meets twice. Each is a distinct match with its own match ID and result, and each valid meeting contributes exactly once to applicable rankings. It is not a replay or replacement of the other meeting. A voided or corrected result is not presumed valid; approved correction policy determines its effect. Whether to enable pool rematches is a tournament configuration choice. This does not define elimination rematches or dispute replays. See [Open questions](open-questions.md).

### F. Standings, elimination places, and final high-score

These are separate outputs and workflows, even though they use the same confirmed ranking priority:

1. **Pool standings** rank pool participants from valid, adjudicated pool-match results, by wins higher, then points given higher, then points received lower.
2. **Elimination resulting places** use the same priority and directions. Do not infer how these places map to championship bracket positions or compare participants eliminated in different rounds; the exact clear-place interpretation remains open.
3. **High-score** combines pool and elimination results. Fencers who reached elimination precede those who did not; clear elimination ranks take precedence; elimination participants without clear ranks are ordered by wins higher, points given higher, then points received lower; non-qualifiers follow. The definition of a clear rank, non-qualifier ordering, and exact aggregation in edge cases remain open. Completion/scope of final publication also remains open.

Tie handling, treatment of forfeits/byes/withdrawals/voids/corrections, high-score scope, and exact aggregation in edge cases remain undecided; do not infer them. A completed valid pool rematch is included as its own result exactly once. Loading, incomplete, unadjudicated, or otherwise unresolved match data must not be presented as a completed official calculation. The UI should distinguish loading, incomplete/provisional, and approved final states. If a result is corrected or voided, affected calculations use the current valid result set; preserve prior calculation inputs for audit and mark dependent displays provisional during recalculation/review without silently rewriting bracket history.

All users with access read the same committed calculation/version and share the same edit permissions. Authentication, public/anonymous access, privacy boundaries, and visibility beyond this common baseline remain open.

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
- Reconnect recovers from missed realtime notifications by fetching a fresh snapshot.
- A failed realtime subscription is visible; polling/snapshot refresh may be used as a degraded mode, but writes still go through the authoritative command path.

### H. Download a tournament CSV snapshot

1. A user with tournament access opens the tournament and activates a clearly labeled “Download CSV snapshot” control at any point in its lifecycle, including after completion. Export follows the same permission baseline as editing; authentication, public access, and privacy boundaries remain open.
2. The server checks the configured access/privacy boundary and captures all included records across the tournament’s categories from one transactionally consistent view of committed database state. The file identifies its snapshot time, time-zone convention, format/schema version, record types, and each record’s status.
3. If approved ranking/calculation data is available, the snapshot preserves whether it is provisional, incomplete, under review, or approved final. It never upgrades provisional data to official, computes a new result by guesswork, or fabricates absent results.
4. The user receives a complete file or a clear failure message with a safe next step. No partial/truncated file is offered as a successful snapshot.

**Acceptance criteria**

- An export taken while records are being updated is internally consistent: all included data reflects one server-side committed snapshot, not a mixture of revisions. A retry or later download may be a newer snapshot and is identified as such.
- The export distinguishes heterogeneous records (for example category, participant, match, card, and calculation records) and their statuses instead of implying they share one lifecycle. The final record-type inventory and exact columns/layout remain open.
- Include approved available rankings only with their actual status and scope; show missing/not-yet-calculated information as absent or explicitly incomplete according to the approved schema. Never label a provisional calculation official or infer a missing result.
- Timestamp representation is unambiguous and includes the applicable time-zone information; a committed state and any logical timer-expiry indication are not conflated. If a timer deadline has passed but no transaction has yet persisted its transition, the snapshot represents the persisted state and must not imply that the transition was committed.
- Only fields approved under the still-open privacy/access boundary are exported. The same access baseline applies as editing; this does not decide whether access is public or authenticated.
- CSV encoding and escaping preserve Unicode text and valid CSV structure, including commas, quotes, and embedded line breaks. Spreadsheet formula-injection risks are mitigated and the chosen mitigation’s data-fidelity tradeoffs are documented (see [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection)).
- Service, authorization, snapshot-consistency, and size/limit failures are visible and actionable; the client never silently treats an error or truncated transfer as a successful export.
- UI controls are keyboard operable, have an accessible name and focus indication, announce progress/success/failure accessibly, and do not rely on color alone. Generation must not block ordinary tournament operation.
- CSV is a point-in-time data snapshot for review/analysis, not a database restore backup or a guarantee that importing it can recreate tournament state.

## 4. Validation and guardrails

- Validate on the server: tournament/category scope, stage state, allowed transition, participant eligibility, score input bounds (to be configured), threshold configuration, card type, match version, and the configured access boundary. Input validation, concurrency control, and audit do not depend on a privileged role.
- Database constraints protect referential integrity, uniqueness, legal enum values, nonnegative/valid values, and one result per match.
- Do not delete finalized matches, results, card events, or participants that are referenced by competition history through ordinary UI actions. Prefer audited correction, withdrawal, or void status.
- Setup changes after finalization must be blocked or routed through a correction flow that assesses affected matches and progression.
- Error messages should name the failed action, current state/version where safe, and the next step. Do not expose credentials, private participant data, or internal stack traces.

## 5. Accessibility and interaction requirements

- Meet WCAG 2.2 AA as the proposed target; verify the applicable criteria against the eventual UI and test with assistive technology. This is a target, not a claim of conformance.
- Drag-and-drop must have equivalent keyboard controls: focusable participant and destination, move-to-pool / move-to-bracket-position actions, clear focus order, and announcements of the participant, source, destination, and updated assignment.
- Provide non-drag alternatives such as select destination + “Move” and accessible ordering controls. Pointer movement must not be the only way to reorganize.
- Screen readers receive explicit labels for score controls, timer state, card type, match identity, result state, and connection status. Do not rely on color alone for yellow/red/black or win/loss.
- Support touch targets suitable for ringside use, visible focus, sufficient contrast, zoom/reflow, reduced motion, and confirmation/undo for consequential actions.
- Make live announcements meaningful and restrained; avoid announcing every timer tick. Announce state transitions, score/result changes, and connection recovery.
- Design large, glanceable ring display typography with a compact operator mode; validate at realistic viewing distances and device sizes.

## 6. Out of scope until explicitly approved

Offline-authoritative scoring, automatic rule interpretation of cards, federation-specific rules, participant self-registration, payments, scheduling optimization, data imports, multilingual support, public search, and dispute workflows beyond recording an authorized correction. The CSV snapshot download is confirmed scope; its exact schema, fields, access policy, record set, compatibility targets, and operational limits remain open rather than out of scope.
