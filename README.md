# Tournament Manager

This workspace contains a local Timer-screen UI prototype and planning documents for a HEMA tournament application. The prototype is not a production scoring system. It does not provide saved or authoritative tournament state. Access and timer policies remain open.

## Run the prototype

Install Node.js 20.9 or later, then run:

```sh
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). To check a production build locally, run `npm run build` followed by `npm start`.

The documents below describe a proposed design for organizer-managed tournaments, shared ring scoreboards and timers, pools, and elimination progression. They are a planning baseline, not implemented behavior, a finalized ruleset, or a claim that unresolved choices have been settled.

## Confirmed direction

- **Technology direction:** Next.js, managed Supabase, and Vercel.
- **Venue connectivity:** internet is expected at the venue; the initial product is online-first.
- **Scale to design for:** 1–20 rings, with approximately 2–3 viewers per ring plus operators.
- Organizers register participants by name, club, and category; configure stage durations; create and rearrange pools; then, after all pool rounds are complete, explicitly select individual fencers from each pool to advance and separately position those selected fencers in the elimination-bracket draft. Qualifier counts may differ by pool; advancement is never silently inferred from rank.
- Matches have stable unique tournament and match identifiers, a shared scoreboard/timer usable from multiple devices, a configurable score-difference ending condition, and judge-controlled final score/result.
- For the MVP, everyone who has access to a tournament has the same editing permissions; there are no organizer-, operator-, or judge-only roles. A judge’s decision is a workflow, not a privileged account. Authentication and whether access is public, link-based, or restricted are still open. Until secured, use trusted access only: a URL or ID does not protect an unauthenticated internet deployment.
- Users with tournament access can request a downloadable CSV snapshot of the current tournament state at any time, especially at event completion, under the same permissions as editing. It must represent one transactionally consistent committed snapshot; authentication/public access and privacy boundaries, exact fields/layout, included record types, spreadsheet compatibility, volume limits, and retention remain open.
- The product records yellow, red, and black cards; ranks pool standings and elimination places by wins (higher), then points given (higher), then points received (lower). The final high-score combines pools and elimination: fencers who reached elimination come before those who did not; clear elimination ranks take precedence, and elimination participants without clear ranks are ordered by wins (higher), points given (higher), then points received (lower); non-qualifiers follow. The definition of a clear rank, non-qualifier ordering, and exact aggregation in edge cases remain open.
- If pool rematches are enabled, every pair in a pool meets twice. Each valid meeting is a distinct match counted once. This does not define elimination rematches or dispute replays.
- Elimination selection is sequenced after all pool rounds are complete. Organizers choose the individual fencers advancing from each pool, and counts may differ across pools (for example 6/6/5). The selection is persisted and versioned separately from bracket-draft positioning; duplicate, cross-pool/category, or selected-but-omitted bracket entrants must be caught. No automatic rank-based advancement is allowed. Rank-based eligibility limits, seeding, bracket format, zero qualifiers, and post-finalization changes remain open.

## Read the design

1. [Requirements and workflows](docs/requirements-and-workflows.md) — actors, user journeys, validation, acceptance criteria, and accessibility.
2. [Tournament rules and competition design](docs/tournament-rules.md) — configurable rules, pool balancing, ranking, elimination, match lifecycle, and decisions still needed.
3. [Architecture](docs/architecture.md) — components, boundaries, technology rationale, and system behavior.
4. [Data and realtime](docs/data-and-realtime.md) — persistent model, constraints, transactions, timer authority, concurrency, and reconnect correctness.
5. [Security and operations](docs/security-and-operations.md) — access-control plan, privacy, deployment, backup, performance, and failure handling.
6. [Development roadmap](docs/development-roadmap.md) — proposed future phases, tests, and phase gates; no implementation is included here.
7. [Open questions and decision log](docs/open-questions.md) — unresolved product decisions and how to record approvals.

## Status language

- **Confirmed** means explicitly requested or supplied by the product owner.
- **Proposed** means a practical design recommendation that still needs approval.
- **Open** means the app must not silently choose a rule or behavior; resolve it with the product owner and, where relevant, tournament authorities before shipping that behavior.

Pool standings, elimination placements, and the post-completion high-score are distinct outcomes. Pool standings and elimination places use wins higher, points given higher, points received lower. The high-score follows the confirmed qualifier/rank precedence above and combines pool and elimination information; exact clear-rank interpretation, non-qualifier ordering, and edge-case aggregation remain open. Until relevant matches and calculations are complete and reviewed, displayed results are provisional. A CSV snapshot preserves record types/statuses and is available under the same edit/access baseline as other tournament features; authentication, public access, and privacy boundaries remain open. See the linked workflow, data, security, and open-question documents.

## Technology references

The design follows the documented Next.js App Router model and uses Supabase Postgres, Auth/RLS, and Realtime as managed services, with Vercel hosting request-driven Next.js routes. Official references consulted:

- [Next.js App Router](https://nextjs.org/docs/app) and [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components)
- [Supabase Postgres Changes / Realtime](https://supabase.com/docs/guides/realtime/postgres-changes), [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security), and [Database Functions](https://supabase.com/docs/guides/database/functions)
- [Vercel Functions](https://vercel.com/docs/functions) and [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups)
- [RFC 4180 — common CSV format and MIME type](https://www.rfc-editor.org/rfc/rfc4180) and [OWASP CSV Injection guidance](https://owasp.org/www-community/attacks/CSV_Injection)

Provider features, limits, and terms can change. Recheck the linked documentation and the chosen project’s current configuration before implementation or procurement; no plan pricing or service-level guarantee is assumed here.

## Prototype boundary

The Timer screen includes a focused view showing the sample countdown and scores, with a control to pause or resume the same local countdown. Select **Enter focused view** to open it; use **Exit focused view** or **Escape** to return. At zero, return to the Timer screen to reset the sample. It requests browser fullscreen when available; if fullscreen is unavailable or denied, it fills the page viewport instead.

The timer and scores remain local-only preview data: they are not sent or saved and are not authoritative. Do not use this prototype to run a live bout. The planned application, its deployment, and its production behavior remain subject to the product decisions and phase gates in these documents.
