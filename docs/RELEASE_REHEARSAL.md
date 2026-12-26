# Release rehearsal

Status: **not ready for public release**. Local checks were run; a staging environment has not been verified.

## Checks completed locally

- `npm run check`: TypeScript and production bundle build, ESLint, and 8 Vitest tests passed.
- `node --env-file=.env tests/catalogue-integration.mjs`: isolated PostgreSQL integration suite passed, including ranking eligibility and moderation, catalogue, login, CSRF, and live TMDB search and series metadata. The script creates and drops a disposable database.
- Prior Chrome demonstrations covered sign-in, title and poster submission, ratings, review spoiler reveal, moderation report resolution, title correction, approval, review restoration, suspension and a merge without conflicting ratings. Discovery search and an empty highest-rated list were checked in Chrome.

## Release blockers and gaps

- Production now requires `TRUST_PROXY_HOPS=1` and explicitly trusts one proxy. Verify this boundary matches the actual host topology and test secure cookies and session continuity in staging; do not expose the Node server directly.
- Review aliases now preserve links to the retained review after a conflict, and merge checks lock affected titles and records in the transaction. The isolated integration suite verifies an old link and a stale preview. Further simultaneous-write and moderation report conflict tests remain necessary.
- PostgreSQL-backed counters now cover title submissions, poster uploads, authenticated writes and existing authentication limits. A concurrent two-instance counter check passed. The live proxy, multiple deployed instances, report throttling concurrency and operational retention still need staging review. Login-account limiting counts failures, and is shared across instances.
- The release environment, HTTPS origin, Google callback, Neon connection, Cloudinary and email delivery have not been verified together in staging. Provider attribution is present on the TMDB search flow but must be reviewed against current provider requirements across the application.
- A disposable local PostgreSQL backup was restored to a separate database and the latest migration was rolled down and back up with fixture data preserved (`node --env-file=.env tests/backup-rehearsal.mjs`). A hosted Neon restoration, Cloudinary assets and deployed application rollback remain unverified.
- Full guest-to-member-to-administrator staging journeys, responsive and keyboard checks, email recovery, provider outage recovery and production security settings remain unverified.
- The repository contains uncommitted work from multiple milestones. Review and preserve this work before selecting a release revision.

Do not treat earlier passing feature checks as proof of production readiness. No deployment or public launch was performed as part of this local review.
