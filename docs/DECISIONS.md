# FanReviewz decision history

[Architecture](ARCHITECTURE.md) · [Requirements](PRD.md) · [Roadmap](ROADMAP.md)

This register distinguishes owner-approved choices from design proposals. When a decision changes, add the replacement and link the earlier entry to it so the reason remains visible.

## Accepted decisions

| ID | Choice | Reason and trade-off |
|---|---|---|
| D01 | One TypeScript monorepo using npm workspaces and a modular Express backend | Shared contracts and atomic changes simplify development. Module boundaries require discipline. |
| D02 | React, Vite, React Router, CSS Modules and CSS variables | Builds on existing React and CSS skills. Public page metadata needs explicit handling. |
| D03 | React hooks, Context and TanStack Query | Separates interactive controls from server data. Cache invalidation and account changes need tests. |
| D04 | PostgreSQL, node-postgres and node-pg-migrate | Explicit SQL supports ranking and shared-rating comparisons. The team owns queries, constraints and migrations. |
| D05 | Passport Local and Google, bcrypt and PostgreSQL-backed sessions | Server-side revocation supports moderation. Session expiry, cleanup and request protection need explicit policies. |
| D06 | Same-origin React and Express on Render, Neon PostgreSQL and Cloudinary | Reduces cookie configuration and keeps uploads independent of deployments. External outages need recovery paths. |
| D07 | TMDB imports plus manual submissions | Covers titles absent from the provider. Unverified entries publish immediately and remain outside official rankings until approved. |
| D08 | One rating per member per title, optional review, separate public average and weighted leaderboard | Supports quick contributions without letting a single perfect rating lead the chart. Start with 10 ratings for eligibility and a prior weight of 50. |
| D09 | REST first, Socket.IO conditional | Polling is sufficient for initial delivery. Measure latency before adding persistent connections. Direct messaging is deferred. |
| D10 | Vitest, React Testing Library, Supertest, Playwright and GitHub Actions | Cover calculations, components, API behaviour and complete journeys. Keep test data isolated. |
| D11 | Taste Match, Pick My Movie and annual FanWrapped | Use dated activity from launch so later recaps can distinguish watching a title from reviewing it. |
| D12 | VS Code with Git Bash and owner review | Explain new tools as introduced. Obtain approval before any download or paid commitment. |
| D13 | Whole percentages from 0 to 100 (O01) | Preserve precision for averages. |
| D14 | Collections start private (O02) | Members control visibility per collection. |
| D15 | Remove personal contributions on deletion (O03) | Recalculate affected ratings. |
| D16 | Preserve unfinished series progress (O04) | Only explicit completion marks a series complete. |
| D17 | Allow local and Google linking (O05) | Verify ownership of both identities first. |
| D18 | Preserve review texts on merges (O06) | Resolve conflicts before counting one score. |

## Brand and design approval

The owner selected FanReviewz and approved the first visual direction across desktop and mobile. Retain the orange wordmark accent, cinematic dark palette, percentage ratings and community-focused layout. Domain selection remains open.

## Proposed implementation choices

| ID | Proposal | Verify before adopting |
|---|---|---|
| P01 | Start with database queries for current averages and counts | Measure representative catalogue and leaderboard queries before adding stored aggregates. |
| P02 | Scope writes to owning modules and share a transaction client for multi-module changes | Simulate two imports, a concurrent rating during a merge and a forced rollback. |
| P03 | Proxy local application requests through Vite and serve the built client through Express in production | Test direct links, JSON errors, Google callbacks and public previews. |
| P04 | Collect viewing dates separately from rating timestamps at launch | Confirm that missing dates never create fictional viewing history. |

## Open decisions

| ID | Needed by | Decision and working recommendation |
|---|---|---|
| O11 | P4 privacy | Decide public profile and like visibility, audit retention and treatment of replies to deleted reviews. |
| O07 | P4 API and security | Define recovery delivery, session lifetime, upload limits, moderation permissions, retry behaviour and abuse controls. |
| O08 | M6 discovery | Choose engagement weights, decay and minimum evidence for trending. Define which ratings contribute to the platform mean during moderation. |
| O09 | M12 selection | Choose mood tags, series runtime rules and rating evidence for Pick My Movie. |
| O10 | M13 recap | Decide the reporting timezone, December refresh period and cutoff for late entries. |

P numbers in the timing column refer to planning steps in the roadmap. M numbers refer to implementation milestones.

## P4 design review

[API contract](API.md) and [security design](SECURITY.md) propose defaults for O07 and O11. Approval remains open for email delivery, session and upload limits, visibility, audit retention and replies on deleted reviews. Reconcile the [schema additions](SECURITY.md#database-changes-before-migrations) with [DATABASE.md](DATABASE.md) before implementing migrations.

## P5 and P6 specifications

[Design system](DESIGN_SYSTEM.md) records the approved direction and proposed implementation targets. [Ranking](RANKING_ALGORITHM.md) and [Taste Match](TASTE_MATCH.md) preserve the agreed formulas. O08 remains open. The proposed trending weights, treatment of suspended accounts, pending-title comparisons and suggestion thresholds require review before their respective milestones.
