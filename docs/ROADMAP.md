# FanReviewz development roadmap

[Product requirements](PRD.md) · Proposed delivery sequence · Planning in progress

**First public release goal** — A visitor can find a title, understand the evidence behind its score and read spoiler-safe opinions. A member can contribute a rating. Another visitor can see the result. An administrator can act on a report.

Milestones are ordered by dependency. Each milestone ends with a local demonstration for the product owner, a short explanation of new technologies and a record of checks passed, failed or skipped.

## Before implementation

| Order | Deliverable | Ready when |
|---|---|---|
| P1 | PRD.md and ROADMAP.md | Owner reviews the scope, sequence and first release boundary. Both drafts exist. |
| P2 | ARCHITECTURE.md and DECISIONS.md | Map the React client, Express modules, PostgreSQL, shared schemas, sessions and external services. Record trade-offs and open decisions. |
| P3 | DATABASE.md and relationship diagram | Walk through a duplicate import, rating edit, account deletion and recap history. Specify constraints, transactions and indexes. |
| P4 | API.md and SECURITY.md | Specify requests, errors, permissions, upload limits, abuse controls and session lifecycle. Review guest, member, suspended and administrator flows. |
| P5 | DESIGN_SYSTEM.md and mockups | Review mobile and desktop discovery, title, contribution, profile and moderation flows, including empty, loading and failure states. |
| P6 | RANKING_ALGORITHM.md and TASTE_MATCH.md | Check worked examples against PRD sections 6 and 8. Specify exclusions, rounding, ties, minimum evidence and privacy rules. |

Resolve decisions before the milestone that depends on them. Track outcomes in DECISIONS.md. Obtain approval before every download, including development tools, packages, browser binaries and extensions. Obtain separate approval for paid services.

## Release 1 — Public catalogue and reviews

### M1 · Development foundation

After P1–P6, set up the npm workspace, strict TypeScript, React with Vite and React Router, Express, shared validation, PostgreSQL migrations and automated checks. Use Git Bash in VS Code. Keep local secrets outside Git.

**Demonstrate** — Start the client and API from documented commands, migrate an empty test database, verify a health request and run a smoke test. Show an actionable error when configuration is missing.

### M2 · Accounts and permissions

Build on M1. Add unique usernames, local and Google authentication, PostgreSQL sessions, recovery, logout, basic profiles, account deletion and role checks. Define retention and public profile defaults first.

**Demonstrate** — Return a guest to the requested title after sign-in. Reject duplicate usernames. Verify logout and suspension invalidate existing access. Confirm a member cannot change another profile. Test deletion against the agreed retention policy.

### M3 · Catalogue and submissions

Build on M2. Support movies and series with overlapping anime and documentary classifications. Add local search, TMDB imports, manual submissions, Cloudinary uploads, series information and canonical detail pages.

**Demonstrate** — Concurrent imports produce one record. Remakes remain distinct. A manual documentary series appears in both categories immediately with an unverified badge. Reject invalid uploads. Simulate an unavailable provider and confirm local search and manual submission still work.

### M4 · Ratings, reviews and dated history

Build on M3. Implement one contribution per member and title, optional text, spoiler flags, public review links, edit and delete. Capture dated activity for FanWrapped from launch. Let members record a viewing date separately from the submission date or leave it unknown.

**Demonstrate** — Test 0%, 100%, out-of-range scores, whitespace and the 1,000/1,001 character boundary. Check concurrent writes, ownership, counts and averages after edits and deletion. Keep rating-only entries out of written feeds and spoilers out of previews. Verify an older viewing is credited to its actual year.

### M5 · Trust and moderation

Build on M4. Deliver reporting, administrator review, approval, corrections, duplicate merging, content removal, suspension and an audit history. Limit administrator actions to authorized accounts.

**Demonstrate** — Report and resolve an abusive review. Preserve legitimate negative opinions. Merge duplicates while preserving links and preventing double counting. Stop for resolution if the same member rated both titles. Check affected counts after moderation.

**Implementation status** — The API, administrator screen and migration are implemented. The strict build, lint and existing automated tests pass. The migration and database-backed M5 demonstration remain to be run with the local PostgreSQL server started in VS Code.

### M6 · Discovery and ranking

Build on M4–M5. Deliver filters, recent reviews, recently added titles, highest rated, most rated and most reviewed. Define and test unique engagement, time decay and abuse controls before exposing trending and weekly popularity.

**Demonstrate** — With a platform mean of 70%, verify the following fixtures against PRD section 6. Sort by full precision, then count and stable ID. Verify empty leaderboards, the nine-to-ten threshold, invalidation and removal.

| Verified | Ratings | Mean | Weighted score | Eligible |
|---|---:|---:|---:|---|
| Yes | 1 | 100% | 70.59 | No |
| Yes | 10 | 100% | 75.00 | Yes |
| Yes | 2,000 | 95% | 94.39 | Yes |
| No | 2,000 | 95% | 94.39 | No |

### M7 · Release rehearsal

Requires M1–M6. Exercise the complete guest, member and administrator journeys in a staging environment. Verify Render, Neon, Cloudinary, Google callback URLs, provider attribution, secure cookies and environment separation. Test backup restoration and rollback using disposable data.

**Ready for public release** — Pass the relevant PRD section 10 cases, resolve release-blocking defects and review remaining risks with the owner. Confirm public launch scope and costs before publication.

## Release 2 — Personal library and community

| Milestone | Depends on | Deliver and demonstrate |
|---|---|---|
| M8 · Library | M7 | Watchlist, watched, favourites and episode progress. Verify rating a movie updates collections once and an unfinished series follows the approved progress rule. Test collection visibility as another member. |
| M9 · Social activity | M8 | Follow, unfollow, likes, replies, comments, profile tabs, sharing, blocking and following feed. Test duplicate interactions, report handling, spoiler protection and blocked accounts across all surfaces. |
| M10 · Notifications | M9 | Notify for follows, likes, comments and replies. Verify that retries do not duplicate alerts and that blocked activity and hidden spoilers do not leak. Start with REST polling. Add Socket.IO only if measured delays justify it. |

## Release 3 — Personalized discovery

| Milestone | Depends on | Deliver and demonstrate |
|---|---|---|
| M11 · Taste Match | M8–M9 | Show no percentage at four shared ratings. At five, differences of 5, 4, 5, 4 and 10 yield 94.4%. Show sample size. Exclude watched titles, blocked users and private information from suggestions and For You. |
| M12 · Pick My Movie | M6, M8 | Apply mood, genre, format, duration, year, score and optional library filters. Verify every pick matches, preserve filters on no result and offer another eligible title when available. |

## Release 4 — FanWrapped

**M13 · December recap** depends on M4 history and M8–M11 activity. Rehearse with synthetic data before December. Show the reporting period, distinguish unknown dates from known viewing dates, label estimated hours and handle members with little history. Preview sharing and verify private activity stays private. Test late December updates and the year boundary. If the recap is due before all social features ship, omit unavailable statistics.

## Decisions and proposed defaults

The six P3 decisions are approved in [D13–D18](DECISIONS.md). See the [database design and ERD](DATABASE.md).

These proposals need owner review. They are not settled requirements.

| Decide before | Question | Proposed default |
|---|---|---|
| M6 | Trending | Count distinct participants and test weighting against repeated activity before selecting weights. |
| M12 | Mood, runtime and evidence | Use curated mood tags, clearly labeled episode runtime for series and an explicit rating count beside every score. Decide the minimum sample before launch. |
| M13 | December cutoff | Refresh through December 31 and display the covered dates on shared recaps. |

## Checks for each implementation milestone

- Run strict type checks, linting, formatting checks, relevant unit and integration tests, regression tests and a production build. Use Vitest, React Testing Library, Supertest and Playwright where applicable.
- Check narrow, tablet and desktop layouts, keyboard access, focus, readable contrast, empty states and failure recovery for every changed user flow.
- Review authorization, input validation, data integrity and migration recovery for affected operations.
- Update documentation and record the commands run, results, unresolved risks and local steps to reproduce the demonstration. Label untested behaviour explicitly.
- Keep changes in focused Git commits. Explain what changed, why the approach fits and how the owner can evaluate it.
