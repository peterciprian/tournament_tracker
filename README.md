# Tournament Manager

This workspace contains a local Timer-screen UI prototype and planning documents for a HEMA tournament application. The prototype is not a production scoring system and does not provide saved or authoritative tournament state.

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
- Matches have stable tournament and match identifiers and a shared scoreboard/timer. Time expiry and a configurable score difference are recommendations only: neither changes match state or ends a match. The judge explicitly ends it and decides the result; adjudication can occur early or after a recommendation. A running timer continues below zero, with negative time highlighted by both color and a non-color indication. No scheduled notification or automatic match end is required.
- For now, all data is publicly readable and editable, with no authentication or authorization at all and no roles. All edits are allowed at any time. Roles may be introduced later, but do not exist now. Retain history. Editing an upstream value affects pending/scheduled or in-progress downstream matches according to a policy that remains open; if it affects an already completed downstream match, leave that completed match unchanged and flag it for review. Public access means public personal data: it does not establish privacy compliance, so do not use or deploy live participant data until applicable obligations are approved.
- On-demand CSV is in scope under the same public editing baseline. The user recommended a consistent snapshot of approved tournament, participant, match, card and result records, with status and version and no proposed retention. Exact fields/layout, privacy, spreadsheet fidelity, limits and retention remain open.
- Yellow, red and black cards are recorded without automatic effects. Pool standings and elimination places use wins (higher), points given (higher), then points received (lower); equal standings remain tied. High-score precedence is confirmed, but no final calculation is to be invented pending competition-authority examples.
- Organizers explicitly choose whether pool rematches are enabled. If enabled, every pair meets twice; each valid meeting is distinct and counted once. Participants-per-pool is a maximum; pools are balanced as evenly as possible, with best-effort club separation.
- Multiple categories and duplicate names are allowed. After all pools finish, organizers explicitly select individual advancing fencers, with potentially different counts per pool, then position them separately in the bracket. Initially use single elimination with organizer-confirmed byes and an optional third-place match.

These are product-user decisions dated 2026-12-16, not competition-authority or legal approval. See [the decision log](docs/open-questions.md) for precise unresolved issues.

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

Pool standings, elimination placements, and the post-completion high-score are distinct outcomes. The high-score combines pools and elimination, prioritizing elimination participants and clear elimination ranks, with wins/points ordering for elimination participants without clear ranks; non-qualifiers follow. Clear-rank meaning, non-qualifier ordering and aggregation remain open. Obtain authority examples before implementing a final calculation or interpreting elimination places. Results remain provisional until complete and reviewed.

## Technology references

The design follows the documented Next.js App Router model and uses Supabase Postgres and Realtime as managed services, with Vercel hosting request-driven Next.js routes. Authentication and authorization are not part of the current public-read/public-edit baseline; future roles and access controls remain an explicit future decision. Official references consulted:

- [Next.js App Router](https://nextjs.org/docs/app) and [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components)
- [Supabase Postgres Changes / Realtime](https://supabase.com/docs/guides/realtime/postgres-changes), [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security), and [Database Functions](https://supabase.com/docs/guides/database/functions)
- [Vercel Functions](https://vercel.com/docs/functions) and [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups)
- [RFC 4180 — common CSV format and MIME type](https://www.rfc-editor.org/rfc/rfc4180) and [OWASP CSV Injection guidance](https://owasp.org/www-community/attacks/CSV_Injection)

Provider features, limits, and terms can change. Recheck the linked documentation and the chosen project’s current configuration before implementation or procurement; no plan pricing or service-level guarantee is assumed here.

## Prototype boundary

The Timer screen includes a focused view showing the sample countdown and scores, with a control to pause or resume the same local countdown. Select **Enter focused view** to open it; use **Exit focused view** or **Escape** to return. At zero, return to the Timer screen to reset the sample. It requests browser fullscreen when available; if fullscreen is unavailable or denied, it fills the page viewport instead.

The timer and scores remain local-only preview data: they are not sent or saved and are not authoritative. Do not use this prototype to run a live bout. The planned application, its deployment, and its production behavior remain subject to the product decisions and phase gates in these documents.
