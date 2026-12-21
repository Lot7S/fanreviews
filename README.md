# FanReviewz

A community for discovering films and series through viewer ratings and reviews. The current implementation is a development connectivity check. The [roadmap](docs/ROADMAP.md) describes the upcoming product features.

## Local setup

Use Node 24, npm 11 and PostgreSQL 15. Run commands from the repository root in Git Bash. This checkout already has dependencies installed. On a fresh checkout obtain download approval before using npm ci. Copy .env.example to .env and configure DATABASE_URL for a dedicated empty local PostgreSQL database. Never commit credentials.

On this PC a separate cluster was initialized in .local/db, listening only on 127.0.0.1 port 55439. The pre-existing service on 5432 is separate. If the isolated instance is stopped, start it in a separate terminal from the repository root.

```bash
"/c/Program Files/PostgreSQL/15/bin/postgres.exe" -D .local/db -h 127.0.0.1 -p 55439
```

Use Ctrl+C in the foreground server terminal to stop it. Never copy the cluster into another checkout. Verify that DATABASE_URL points to the intended development database before applying migrations.

```bash
npm run migrate -- up
npm run check
npm run test:e2e
npm start
```

Visit http://127.0.0.1:3000 to check the production bundle served by Express. GET /api/v1/health checks database connectivity. A successful probe tests SELECT 1 only. The first migration creates the empty fanreviewz schema. Application tables arrive in later milestones.

## Working on the code

- apps/web contains the React client. After building, use npm run dev:web with the API running on port 3000 for Vite hot reload.
- apps/api contains Express and migrations. Use npm run dev:api to compile and run the API instead of npm start. Recompile after TypeScript edits.
- packages/shared contains the shared response schema. Rebuild after edits.
- npm run check runs the TypeScript and Vite builds, ESLint and Vitest. npm run format formats the workspace.
- npm run test:e2e uses installed Microsoft Edge and starts a temporary API on port 3107 against the configured development database. Build first. It only probes connectivity.
- Server settings live in .env. The default bind address is loopback. Do not expose this development application publicly.

See [architecture](docs/ARCHITECTURE.md), [database design](docs/DATABASE.md) and [decision history](docs/DECISIONS.md).
