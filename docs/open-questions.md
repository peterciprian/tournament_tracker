# Open questions and decision log

The questions below identify unresolved decisions; any confirmed sub-decisions are stated explicitly. A product owner/competition authority should record an answer, approver, date, and affected requirements before the associated behavior is implemented. Until then, dependent behavior is blocked or must be explicitly configurable without a hidden default.

**Confirmed CSV capability:** users with tournament access can download a CSV snapshot of the current tournament state at any time, especially at event completion, under the same permissions as editing. This capability is not an open scope question. The exact data contract and access/privacy/operational decisions are collected in Q23 below; until those are approved, do not invent fields or expand the still-open access boundary.

## 1. Blocking product and rules questions

| ID | Question | Why it matters | Blocking areas |
|---|---|---|---|
| Q1 | If pool rematches are enabled, every pair in each pool meets twice and both valid results count exactly once. Should pool rematches be enabled for this tournament, and when is that setting selected/locked? How do elimination rematches, if any, and dispute replays relate to the pool rule? | The enabled behavior for pool pairs is settled; the event setting and distinct replay/elimination policies remain to be decided. | Scheduling, match generation, progression, correction |
| Q2 | Is participants-per-pool an exact target or a maximum? If neither sizing input is supplied, what is the default/error? For uneven division, what pool sizes are acceptable? | Determines generation behavior and participant coverage. | Pool generation and validation |
| Q3 | Pool-standing and elimination-place order/directions are confirmed: wins higher, then points given higher, then points received lower. What are the tie rules, and how do forfeits, withdrawals, voids, head-to-head, and card records affect standings? | Tie and exceptional-result handling remains open. | Standings, qualification |
| Q4 | **Confirmed:** after all pool rounds are complete, organizers explicitly select individual fencers from each pool to advance; counts may differ by pool (for example 6/6/5), and the system must not silently advance by rank. What, if any, rank-based eligibility restrictions apply? How do ties affect selection, and what seeding/cross-pairing policy governs subsequent bracket positions? What policy applies to zero qualifiers and corrections after bracket finalization? | Timing, individual per-pool selection, and variable counts are settled. Do not treat count scope/distribution or the need for individual selection as open; do not invent rank restrictions, seeding, zero-qualifier, or post-finalization correction rules. Pool-draw finalization and bracket finalization are distinct. | Qualifier selection and bracket generation |
| Q5 | What bracket sizes/formats are allowed? How are byes assigned and confirmed? Are placement/repechage bouts or a third-place match needed? | Controls bracket shape and progression. | Bracket generation and result logic |
| Q6 | What correction workflow applies after downstream matches have begun or ended? What changes are allowed, what must be blocked, and which standings, elimination places, and high-score outputs must be recalculated or held provisional? | Automatic rewrites could invalidate recorded bouts or publish rankings based on superseded results. This does not introduce role-restricted permissions; all users with access share editing capability. | Result corrections, calculations, and progression |
| Q7 | What are card rules: participant or bout attachment, issuer, display, effects, disqualification, appeal, reversal, and required rationale? | Only card type tracking is confirmed; effects must not be invented. | Card workflow, standings, UI |
| Q8 | What does the judge workflow permit: what fields can be edited after completion, is adjudication permitted without a preceding timeout/threshold, and is a correction reason mandatory? | Defines score and audit workflow; the judge is not a privileged role and users with access share permissions. | Match result lifecycle |
| Q9 | If time and score threshold occur concurrently, which event takes precedence? Does threshold apply throughout the bout? Can a judge resume after threshold? Are pauses/overtime supported? | Defines a deterministic, fair match boundary. | Timer, score command |
| Q10 | On expiry with no connected clients, is logical expiry visible on next access sufficient, or must a durable timeout transition be committed at deadline by a managed scheduled mechanism? | Sets infrastructure and failure semantics. | Timer operations |
| Q11 | Is pool club separation a hard constraint or best-effort? Should the application optimize for other considerations (seeding/randomness)? Is a club a normalized entity? | Affects algorithm, feasibility, and UI claims. | Pool assignment |
| Q12 | Can participants enter more than one category? Are duplicate names valid? What additional identity or registration fields are needed? | Affects registration, uniqueness, privacy. | Data model and participant workflows |

## 2. Access, privacy, and operations

| ID | Question | Why it matters |
|---|---|---|
| Q13 | How is tournament access established: authenticated, public, anonymous, or link-based? What privacy/publication boundaries apply to scoreboards, standings, placements, high-score, and CSV data? | Authentication and public/anonymous access were not specified. URLs/IDs are not protection for unauthenticated internet deployment; use trusted access until secured. All users who have access have the same editing permissions, including CSV download capability, subject to still-open access/privacy boundaries. |
| Q14 | If authentication is selected, what identity/session experience is needed on shared devices, and what event/session attribution is appropriate for audit without assuming individually known identities? | No distinct organizer/operator/judge roles exist in the MVP; judges decide scores as workflow. Identity and session details remain open. |
| Q16 | What jurisdictions/privacy notices, minors’ safeguards, retention/deletion periods, and public result publication permissions apply? | Required before storing and displaying participant data. |
| Q17 | What are the supported devices/browsers, languages, accessibility target, and ring viewing distance? | Affects usability and release testing. |
| Q18 | What event-day continuity procedure is acceptable if internet, Vercel, or Supabase fails? Is online-only operation acceptable? | Initial design has no authoritative offline mode. |
| Q19 | What latency/availability targets, recovery point/time objectives, hosting region, monitoring recipients, and support coverage are required? | Needed for capacity testing and operating plan. |
| Q20 | Are participant/match data imports, printed schedules, public brackets, or a separate data-retention archive required for the first release? | Affects scope, privacy, and operational workflow. The on-demand tournament CSV snapshot is confirmed separately and is not a restore backup. |
| Q21 | **Confirmed:** the high-score combines pools and elimination: fencers who reached elimination come before non-qualifiers; clear elimination ranks take precedence; elimination participants without clear ranks are ordered by wins higher, points given higher, points received lower; non-qualifiers follow. What constitutes a clear elimination rank? How are non-qualifiers ordered? What exact aggregation applies in edge cases, and how do forfeits, byes, withdrawals, voids, rematches, and corrections affect inputs? What are tie rules, eligible competitors, high-score scope, and “last match” boundary (category or tournament)? What constitutes final completion/approval, and how should a later correction affect publication? | High-score precedence/directions are settled. Clear-rank meaning, non-qualifier ordering, edge-case aggregation, exceptional inputs, scope, ties, completion, and correction details are needed for a reproducible official calculation and must not be guessed. | High-score, match completion, calculations |
| Q22 | How do elimination resulting places, ordered by wins higher, points given higher, then points received lower, relate to championship bracket positions and participants eliminated in different rounds? What defines a clear elimination rank for high-score precedence? | Ranking directions are confirmed, but the relationship to bracket position and the meaning of clear rank are not. | Elimination placements, bracket results, high-score |
| Q23 | **Confirmed capability:** users who have tournament access can download a current-state CSV snapshot at any time under the same permissions as editing; authentication/public access and privacy boundaries remain open. Approve its exact CSV layout/columns and schema-version policy; included record types and fields (across categories); privacy/redaction rules; how provisional, incomplete, under-review, and approved-final rankings are represented; timestamp/time-zone convention and Unicode/formula-injection mitigation; supported spreadsheet applications and fidelity tradeoffs; maximum volume/bytes, time/rate limits and failure behavior; and whether generated files are retained and for how long. Ensure the snapshot is one transactionally consistent committed server view and specify how an expired-but-unreconciled timer is represented. | Capability and common permission baseline are confirmed, but exact content, access/privacy boundary, compatibility, security tradeoffs, scale, and lifecycle cannot be guessed. CSV is not a database restore backup; errors/limits must never result in silent truncation or false success. | CSV snapshot design, access/privacy, acceptance tests, operations |

## 3. Decision log template

Copy this entry for each decision; retain superseded decisions for audit.

```text
Decision ID:
Question ID(s):
Status: Open | Proposed | Approved | Superseded
Decision:
Reason / rule reference:
Approver(s) and authority:
Date:
Affected documents, requirements, data fields, and tests:
Migration or compatibility impact:
```

### Confirmed decisions (no longer open)

| Decision | Confirmed baseline |
|---|---|
| Pool rematches | If enabled, every pair in a pool meets twice. Each valid meeting is distinct and counted once. |
| Pool standings and elimination-place criteria | Wins higher, then points given higher, then points received lower. |
| Qualifier selection | Complete all pool rounds first. Organizers explicitly select individual fencers from each pool; counts may differ (e.g. 6/6/5). Do not silently advance by rank. Persist/version selection separately from bracket-draft positioning; validate uniqueness and pool/category membership. Rank-based eligibility, seeding, zero qualifiers, and post-finalization changes remain open. |
| High-score order | Combine pools and elimination; elimination participants precede non-qualifiers; clear elimination ranks take precedence; elimination participants without clear ranks use wins higher, points given higher, points received lower; non-qualifiers follow. Clear-rank meaning, non-qualifier ordering, and edge-case aggregation remain open. |
| MVP editing access | No roles: all users who have tournament access can edit, including the judge workflow and CSV download. Authentication/public/anonymous access is not specified. |

## 4. Current proposal register (not approvals)

The following are suggestions in the other documents, not settled decisions:

- UUID internal IDs plus human-readable tournament/match labels.
- Versioned/frozen stage rules and draw revisions.
- Best-effort pool separation minimizing same-club pairs with a reported measurable penalty.
- Server-authoritative deadline, lazy transactional expiry reconciliation, and no per-second timer writes.
- End condition moves match to judge adjudication rather than automatically declaring a winner.
- Append-only result/card correction history; affected downstream bracket matches are blocked for human review.
- Initial product online-first with explicit stale/unavailable status and a manually approved event continuity procedure.
- Authentication/public/anonymous access is not specified; use trusted access until an unauthenticated internet deployment is secured. A URL or ID does not protect it.
- CSV download is confirmed for all users with tournament access under the common edit baseline; privacy/access boundaries remain open. Proposed safeguards include a server-generated single committed snapshot, explicit record/status/version/time metadata, Unicode-preserving CSV escaping, documented OWASP formula-injection mitigation tradeoffs, no silent partial output, and no implication of restore-backup capability. Exact schema remains open.

## 5. Change control

When a decision is approved, update its status here, add approver/date/reason, then update the relevant requirements, rules, architecture, data, and tests in the same review. Remove contradictory “open” language only when the decision genuinely resolves the question. A rule change after an event starts requires a separately approved audit and migration/correction strategy; it must not be silently applied to historical results.
