# FanReviewz system architecture

P2 design draft · [Requirements](PRD.md) · [Delivery plan](ROADMAP.md) · [Decision history](DECISIONS.md)

FanReviewz runs as one Express application with a React client and a PostgreSQL database. The browser asks Express for data. Express decides what the visitor can see and change. PostgreSQL enforces rules that must hold even when two requests arrive together.

The stack is approved. The module boundaries, request flows and recovery procedures below are proposed for implementation. No service has been provisioned.

## 1. From browser to database

```text
Browser
  React + React Router
  TanStack Query for server data
       |
       | Same origin in production
       v
Render / Express
  GET page or asset  ----> Vite build and public page metadata
  /api/*             ----> REST routes
  login / callback   ----> Passport <----> Google
                               |
                session and permission checks
                               |
                  validate request with Zod
                               |
                     feature services
                      /             \
           SQL repositories      provider adapters
                  |               |             |
           Neon PostgreSQL       TMDB       Cloudinary
           app data + sessions   catalogue   user images
```

The diagram groups requests by destination. Public reads can proceed without a session. Google only participates in Google sign-in. Browser image requests can go directly to the approved image host after Express supplies the image URL.

**Local development.** Run Vite and Express separately. Proxy API and authentication paths through Vite so the browser uses relative URLs. Keep local data and credentials separate from staging and production.

**Production.** Express handles API and authentication routes before serving the compiled frontend. Unknown API routes return JSON errors. Direct visits to valid React routes load the application. Generate public title and review metadata from visible fields only. Never include hidden spoiler text in a link preview. One deployment simplifies cookies and releases but couples frontend and backend deployments.

## 2. Workspace map

| Location | Responsibility |
|---|---|
| apps/web | React, TypeScript, Vite, React Router, CSS Modules, design variables and responsive layouts |
| apps/api | Node.js, Express, Passport, feature modules, database migrations and provider adapters |
| packages/shared | Browser-safe Zod schemas, shared types and public constants |
| tests/e2e | Playwright journeys across the browser and running API |
| docs | Product requirements, design decisions and verification plans |

Use npm workspaces. Keep SQL, credentials and session logic inside the API. Derive TypeScript types from shared schemas where possible. Validate incoming data again on the server even when the form already checked it.

**Client state.** Keep draft text, rating controls and spoiler reveals in React hooks. Use Context for shared interface preferences. Put shareable search filters in the URL. TanStack Query manages remote data. After a rating changes, refresh the title, personal rating, profile and affected lists. Clear account-specific cached data on sign-out or account change.

## 3. Who owns each operation?

| Express module | Owns | Coordinates with |
|---|---|---|
| Accounts | Local and Google identities, sessions, recovery, profiles, suspension status | Moderation requests revocation |
| Catalogue | Titles, external IDs, formats, classifications, seasons, episodes, artwork and redirects | TMDB, Cloudinary and moderation |
| Reviews | One score per member and title, optional review text, spoiler status and publication state | Catalogue, history and rankings |
| Discovery | Search, public feeds, eligibility, weighted order and trending | Reads visible catalogue and valid contributions |
| Moderation | Reports, administrator decisions, audit records and merge coordination | Calls the owning modules for changes |
| Library and history | Dated views, progress, collections and visibility | Supplies recap data from the first release |
| Community | Follows, blocks, likes, comments, replies and following feed | Supplies interaction events for notifications |
| Notifications | Recipient inbox, read state and duplicate prevention | Rechecks blocks and visibility before display |
| Recommendations | Taste Match, For You and Pick My Movie | Reads eligible ratings, titles and permitted library data |
| FanWrapped | Annual summaries and share previews | Reads dated activity within the selected period |

Routes select handlers. Controllers translate HTTP requests and responses. Services apply business rules. Repositories run parameterized SQL through node-postgres. A service coordinating several writes passes the same transaction client to all participating repositories. An error rolls back the whole database operation. Keep external calls outside open transactions.

## 4. Walkthroughs for the first release

### Sign in and return to a title

1. Remember an internal return path when a guest chooses to rate a title.
2. Passport verifies local credentials using bcrypt or completes Google sign-in. Resolve the provider identity to a member. Account linking rules remain open.
3. Regenerate the session after authentication. Store the session in PostgreSQL through express-session and connect-pg-simple. Return an HTTP-only session cookie with secure transport in production.
4. Check current account status and permissions on protected requests. Apply CSRF controls to state changes. Revoke sessions on logout or suspension as appropriate. Return the member to the intended page.

### Import a title or add one manually

1. Search local records first. If necessary, Express queries TMDB. An unavailable provider leaves local search and manual entry usable.
2. For an import, enforce uniqueness on provider, media type and external ID. On a concurrent conflict, return the existing title. Never merge two records solely because their names match.
3. For manual submissions, show possible matches and validate the image before upload. Store the Cloudinary asset identifier with the new title. If saving fails, remove the unused upload or record it for cleanup.
4. Publish immediately as unverified. Accept ratings but exclude the title from official rankings. Approval changes eligibility without creating another record.

### Publish or change a rating

1. Authenticate the member. Resolve any merged title ID to its canonical title. Validate a required 0–100 score and optional text up to 1,000 characters. Treat zero as a real score.
2. Use a unique member/title pair. Insert or update the contribution in one transaction. Record changes only when something changed. Keep the viewing date separate from the rating date.
3. Initially calculate counts and averages from valid records. Count written reviews separately. An empty set has no average. Apply the weighted formula and eligibility rules in PRD section 6 only to leaderboard ordering.
4. Commit before acknowledging success. Refresh affected client queries. On failure, preserve the draft and show a retry option. A retry must not add a second vote.

### Merge duplicate titles

An administrator previews conflicting contributions and library records. Resolve conflicts before committing. Lock both titles in a consistent order, recheck conflicts, migrate references, preserve old links through a redirect and write the audit entry in one transaction. A concurrent review must resolve to the surviving title or retry. Verify the result against rating totals and history.

## 5. Later releases

- **Community.** Store notifications with stable event identifiers. Start with REST polling. Consider Socket.IO only after measuring delivery delays. Keep the inbox available after reconnecting.
- **Taste Match.** Compare shared valid ratings, enforce the five-title minimum and show sample size. Apply blocks and privacy rules before returning suggestions.
- **Pick My Movie.** Apply every requested filter before random selection. Preserve filters on an empty result. Library filters require a signed-in member.
- **FanWrapped.** Query dated activity within the displayed period. Separate viewing from rating events. Unknown viewing dates stay unknown. Preview a deliberately selected set of shareable fields.

## 6. Verification and operation

Use ESLint, Prettier, strict TypeScript and a production build in GitHub Actions. Run Vitest for calculations, React Testing Library for interface behaviour, Supertest against an isolated PostgreSQL database for API behaviour, and Playwright for user journeys. Use controlled provider responses in routine tests. Verify real integrations separately in staging.

Use node-pg-migrate for versioned schema changes. Rehearse migration and recovery with disposable data before deployment. Keep secrets outside Git and client bundles. Configure Helmet, request limits and Pino logs with request IDs. Exclude credentials, cookies and private content from logs. Test failure paths for expired sessions, provider outages, failed uploads and competing writes.

**Next design step.** P3 must model uniqueness, deletion, visibility, merge conflicts and activity dates. P4 will define endpoint contracts, cookie settings, recovery flows, upload limits and abuse controls. See [open decisions](DECISIONS.md#open-decisions).
