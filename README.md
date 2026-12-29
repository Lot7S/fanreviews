# FanReviewz

A community for discovering films and series through viewer ratings and reviews. The development build includes accounts, a catalogue with TMDB search and poster uploads, and percentage ratings and reviews. The [roadmap](docs/ROADMAP.md) describes upcoming product features.

## Local setup

Use Node 24, npm 11 and PostgreSQL 15. Run commands from the repository root in Git Bash. This checkout already has dependencies installed. On a fresh checkout obtain download approval before using npm ci. Copy .env.example to .env and configure DATABASE_URL for a dedicated empty local PostgreSQL database. Never commit credentials.

On this PC a separate cluster was initialized in .local/db, listening only on 127.0.0.1 port 5433. The pre-existing service on 5432 is separate. If the isolated instance is stopped, start it in a separate terminal from the repository root.

```bash
"/c/Program Files/PostgreSQL/15/bin/postgres.exe" -D .local/db -h 127.0.0.1 -p 5433
```

Use Ctrl+C in the foreground server terminal to stop it. Never copy the cluster into another checkout. Verify that DATABASE_URL points to the intended development database before applying migrations.

```bash
npm run migrate -- up
npm run check
npm run test:e2e
npm start
```

Visit http://127.0.0.1:3000 to check the production bundle served by Express. GET /api/v1/health checks database connectivity. A successful probe tests SELECT 1 only.

## Working on the code

- apps/web contains the React client. After building, use npm run dev:web with the API running on port 3000 for Vite hot reload.
- apps/api contains Express and migrations. Use npm run dev:api to compile and run the API instead of npm start. Recompile after TypeScript edits.
- packages/shared contains the shared response schema. Rebuild after edits.
- npm run check runs the TypeScript and Vite builds, ESLint and Vitest. npm run format formats the workspace.
- After building, `node --env-file=.env tests/catalogue-integration.mjs` creates a temporary PostgreSQL database, applies migrations, checks catalogue behavior and deletes that database. The database user must have permission to create databases. When TMDB_READ_TOKEN is set it also checks real TMDB search, import and series information.
- npm run test:e2e uses installed Microsoft Edge and starts a temporary API on port 3107 against the configured development database. Build first. The tests create and delete a synthetic account. Use an isolated development database only.
- Server settings live in .env. The default bind address is loopback. Do not expose this development application publicly.

See [architecture](docs/ARCHITECTURE.md), [database design](docs/DATABASE.md) and [decision history](docs/DECISIONS.md).

## Try accounts locally

Open http://127.0.0.1:3000/ after starting the API. The connectivity check is at /system. On a new checkout, populate SESSION_SECRET in .env with a long random value before starting. Keep this file private.

1. Choose Create account and enter an email you control. In local development without SMTP, open the newest text file in .local/mail inside this checkout. Paste its full link into the browser. This file represents a development email. Keep the link private and delete the file after use.
2. Choose a username and a password of at least 15 characters, at most 72 UTF-8 bytes. Sign in and try updating your bio. Password changes invalidate sessions.
3. Forgot password uses the same mailbox. Registration links last 24 hours and recovery links last 15 minutes. Links are single use. Keep the form open until you finish.
4. For live integrations use a matching APP_ORIGIN, Google web client credentials and the callback path /api/v1/auth/google/callback. Google linking requires the same verified email and recent confirmation. SMTP_URL and MAIL_FROM enable local SMTP delivery. Render's free service needs BREVO_API_KEY and MAIL_FROM for HTTPS mail delivery. Leave mail settings unset for local review.

To try the catalogue, configure `TMDB_READ_TOKEN` and `CLOUDINARY_URL` in `.env`, sign in, and select **Add a title** on Discover. TMDB imports use provider metadata; manual titles appear as unverified. Series seasons and episodes are fetched from TMDB when available, so that information needs an active provider connection. Posters are limited to one JPEG, PNG or WebP image, at most 5 MB and 20 megapixels.

Open a title to enter a rating from 0 to 100, optionally write a review and mark spoilers. A member can edit or delete their own contribution. Record a viewing separately with an optional date; this is kept private. Title scores show the current arithmetic average and counts. Members can report a review. Administrators can open `/admin` to resolve reports, approve unverified titles, preview and apply duplicate merges, suspend members and review the audit history. Admin operations require an active administrator session and recent sign-in. M5's new database migration must be applied before using moderation routes. The weighted highest-rated leaderboard is a later milestone.

For the planned free Render and Neon deployment, follow [the deployment guide](docs/DEPLOYMENT.md). Verify provider callbacks, real mail delivery, trusted proxy configuration, rate limits and secrets before sharing the public URL.
