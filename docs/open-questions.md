# Open questions and decision log

The product user supplied the decisions below on **2026-12-16**. They are product direction, not competition-authority approval or legal advice/approval. Prior confirmed constraints remain unless superseded here. Resolve remaining details with the user and, where relevant, competition authorities and legal/privacy advisers. Do not invent missing rules.

## Current implementation

The current implementation also supports persistent category pool revisions (generation/manual edits/rematch choice), scheduling pool matches with a shared duration, explicit pool match completion/result correction, individual qualifier selection after all scheduled pool results complete, and a separate persisted bracket draft with manual slots/byes/third-place intent. These do not implement standings/ranking or executable elimination bouts/progression. Review flags cover stale pool/schedule/registration context and stale qualifier/draft snapshots; flags for completed downstream elimination bouts are not implemented. Duplicate category and participant names are allowed; a participant can register in multiple categories but not twice in the same category. There is no deletion or withdrawal command. Real Supabase/browser end-to-end and concurrent-session behavior have not been verified unless personally verified. CSV export remains unimplemented.

## Decisions and remaining questions

| ID | User decision, 2026-12-16 | Remaining clarification |
|---|---|---|
| Q1 | Organizers explicitly choose whether pool rematches are enabled. If enabled, every pair meets twice; each valid meeting is distinct and counted once. | When and how the setting is changed; elimination rematches and dispute replays. |
| Q2 | Participants-per-pool is a **maximum**; balance pool sizes as evenly as possible. | Neither-input behavior, invalid inputs and other size limits. |
| Q3 | Equal standings remain tied for now. Existing order remains wins higher, points given higher, points received lower. | Forfeits, withdrawals, voids, exceptional inputs and any future tie-break. Cards have no automatic effects. |
| Q4 | After all pool rounds finish, organizers explicitly select individual advancing fencers from each pool, possibly different counts, then separately position them in the bracket; no automatic advancement by rank. The current UI persists versioned selections after all scheduled pool results are complete and saves a separate bracket draft. | Rank eligibility, seeding, zero qualifiers (the current UI permits an empty selection), executable bracket creation, and downstream remediation of later edits. |
| Q5 | Initially single elimination, with organizer-confirmed byes and an optional third-place match. The current draft can record explicit bye slots and a third-place intent flag only. | Bye allocation, seeding, bracket sizes, executable bout creation/progression, and detailed third-place operation. |
| Q6 | Product direction is all edits at any time with history; if an upstream correction affects an already completed downstream match, leave that match unchanged and flag it for review. In the current pool workflow, judge completion records a separate explicit result without pausing the timer or locking timer/score/card controls. Later live scoreboard edits do not change that result; only explicit result correction appends a result version. Stale pool setup/schedule/registration or changed result fingerprints can mark related pool/advancement data for review. | Current behavior does not reconcile changed pool inputs automatically. There are no executable elimination bouts; downstream correction handling and review flags for completed downstream elimination bouts remain future/unimplemented. When implemented, corrections must not automatically rewrite completed downstream bouts. |
| Q7 | Record yellow, red and black cards without automatic effects. | Attachment, attribution, display, reversal, rationale and any future effects. |
| Q8 | Adjudication is possible both early and after a time/score recommendation; the judge explicitly ends the match. | Detailed correction UX, attribution and whether a reason is required; edits remain allowed at any time. |
| Q9 | Time expiry and score difference are recommendations only, without an automatic state transition or match end. The judge decides when the match is over; a running timer continues negative. | Presentation of simultaneous recommendations, pauses and overtime details; none changes that boundary. |
| Q10 | User's “scheduled expiry if unattended state must update promptly” is conditional and ambiguous, particularly in light of Q9. No automatic match end or adjudication transition. | What unattended information, if any, must update, how promptly, and whether a scheduler is needed. No specific scheduler or operational latency was confirmed. |
| Q11 | Club separation is best-effort. | Other optimization criteria, club normalization and unknown club handling. |
| Q12 | Multiple categories and duplicate names are allowed. | Identity resolution and any additional registration fields. |
| Q13 | All data is publicly readable and editable for now. There is no authentication or authorization and no roles; roles may be introduced later. | Implementation safeguards, abuse/integrity controls, optional future identity/session attribution, and privacy/publication boundaries. Public access is public personal data, not privacy compliance. |
| Q14 | No access rules for now beyond the public, equal-edit baseline. | Shared-device sessions and attribution; do not infer an identity requirement. |
| Q16 | Previous private-by-default, data minimization and legal-review guidance remains relevant, but Q13 explicitly requires public data access/editing for now. | Applicable jurisdictions, notices, minors, retention, deletion and publication permissions remain open. Any future access restriction would be a separate decision. No use or deployment of live personal data before applicable obligations are approved. |
| Q17 | Target current major mobile/tablet browsers, keyboard operation and WCAG 2.2 AA for release, subject to testing. | Exact browser/version matrix, languages and viewing distances; no conformance claim before testing. |
| Q18 | Use paper fallback and reviewed reconciliation after an outage. | Event-specific procedure, accountable reviewers and operational readiness. No authoritative offline mode is implied. |
| Q19 | No confirmed operational targets. | Latency/availability, recovery point/time, region, monitoring and support. The user's “no additional scope for now” appears to answer Q20, not Q19, but this mapping is ambiguous; confirm it. |
| Q20 | “No additional scope for now” appears to refer to additional imports, printed schedules, public brackets and separate archive; mapping remains ambiguous. | Confirm mapping and future need. On-demand CSV remains confirmed scope, not a restore backup. Public editing does not settle a separate public-bracket feature. |
| Q21 | User chose “recommended”: no final high-score calculation pending competition-authority examples; invent no rules. Prior confirmed precedence remains: elimination participants precede non-qualifiers, clear elimination ranks take precedence, and elimination participants without clear ranks compare wins higher, points given higher, points received lower. | Clear rank, non-qualifier ordering, aggregation, exceptional results, eligibility, scope, completion and correction. Obtain authority examples first. |
| Q22 | User chose “recommended”: obtain competition-authority examples first. | Relationship of elimination places to bracket positions and rounds, and clear-rank meaning; do not invent a mapping. |
| Q23 | User chose “recommended”: on-demand consistent snapshot of approved tournament, participant, match, card and result records, with status and version; no retention proposed. | Approve exact fields/layout and record inventory, privacy/redaction, spreadsheet compatibility and fidelity, timestamp conventions, size/time/rate limits, error behavior and retention. Keep CSV on the same public editing baseline; a snapshot is not a restore backup. |

Q15 was absent from the original register; no question or answer is inferred.

## Continuing design proposals

- Stable UUIDs plus human-readable labels; versioned rules, draws and selections; auditable corrections and preserved source revisions.
- One transactionally consistent committed server view for CSV; accurate status, Unicode/CSV escaping and a documented spreadsheet-formula mitigation/fidelity tradeoff. Never silently truncate or present incomplete data as final.
- Server-authoritative timer based on a deadline and no per-second writes. A display can derive negative time without any expiry state transition. Q10 does not authorize an unattended scheduler or a latency guarantee.
- Negative time will be both color-highlighted and shown with a non-color indication such as a minus sign or “Negative time” label.
- Version checks and idempotency prevent stale overwrites and duplicate actions. All edits remain available; downstream consistency and remediation need a defined, history-preserving design, not an invented ban.
- Online-first operation, visible stale/unavailable status, paper fallback and reviewed reconciliation. No authoritative offline mode is promised.

## Change control

For future decisions record question ID, status, decision, reason or rule reference, approver and authority, date, affected documents/data/tests and migration impact. Retain superseded decisions. Update all affected documents together; distinguish product direction from competition-authority and legal approval. Version historical rules and preserve results and edits without silently rewriting history.
