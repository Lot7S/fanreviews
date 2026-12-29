# Free public pilot: Render + Neon

The repository's `render.yaml` defines one free Render web service. Express serves the built React app and API on one HTTPS origin. Neon holds the PostgreSQL data; Cloudinary holds uploaded images. Later releases can add migrations and features to the same repository without replacing the site.

## 1. Create accounts and database

1. Sign up for [Neon](https://console.neon.tech/) and create a **separate FanReviewz production project** in a region near the intended users and Render service. Keep the local PostgreSQL database for development. Choose the **direct** connection string (hostname without `-pooler`) and enable SSL; this app uses PostgreSQL `LISTEN` for live title updates and applies migrations at startup. Do not paste the URL into Git or chat.
2. Sign up for [Render](https://dashboard.render.com/) and connect the GitHub repository. This repo must be pushed before Render can read `render.yaml`.
3. In Brevo, create a **transactional API key** for sending HTTPS API mail. The existing SMTP key is different. Keep the verified sender address. Do not paste either key into Git or chat.

## 2. Create the Render Blueprint

In Render, choose **New > Blueprint**, select the FanReviewz GitHub repository and `main`, then review the proposed `fanreviewz-lot7s` free web service. Supply these prompted values in Render's environment settings:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Neon's direct PostgreSQL connection string for the production project, with SSL enabled |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google web OAuth client credentials |
| `BREVO_API_KEY` | Brevo transactional API key, not the SMTP key |
| `MAIL_FROM` | Verified sender, for example `FanReviewz <you@example.com>` |
| `CLOUDINARY_URL` | Cloudinary URL for the intended production environment |
| `TMDB_READ_TOKEN` | TMDB API Read Access Token |

Render generates `SESSION_SECRET` and `PASSWORD_PEPPER` once. Back up `PASSWORD_PEPPER` securely and do not rotate it casually: existing password hashes depend on it. Do not set `SMTP_URL`, `TEST_MAIL_DIR`, a local `DATABASE_URL`, or any secret in the repository. `NODE_ENV`, proxy trust, listen host and Node 24 are set in the Blueprint.

The service uses Render's `RENDER_EXTERNAL_URL` as its HTTPS app origin. After Render assigns the actual URL, add that URL as an **Authorized JavaScript origin** and `<URL>/api/v1/auth/google/callback` as an **Authorized redirect URI** in the Google Cloud OAuth web client. For a custom domain later, set `APP_ORIGIN` to that HTTPS domain and update both Google entries. Configure Google's OAuth publishing status so that intended public users can sign in.

Auto deploy is off so unfinished later milestones do not go live on each push. After checking the environment and OAuth redirect, use **Manual Deploy**. On the free plan, the start command applies pending migrations and then starts Express. Migrations should be backward compatible with the previous app version before future releases. A failed migration prevents startup; examine the deploy log instead of retrying blindly.

## 3. Verify before sharing

1. Visit `<URL>/api/v1/health`; expect `{"data":{"status":"ready"}}`. Then open the homepage in a private browser window.
2. Register a fresh email account, receive the Brevo verification email, finish setting a password, sign out and sign in again. Test the reset flow. Test Google sign-in with an authorized account and check that the secure session survives normal navigation.
3. Search TMDB, import a title, manually add another title, upload a JPEG poster and check it on both the title page and Discover. Submit a rating and review; verify the public profile and another browser see it. Use a test administrator account to check one moderation action.
4. Check Render runtime logs, Neon usage and Brevo delivery without copying credentials into issue reports. Confirm Cloudinary images persist after a Render redeploy. Remove test content and accounts after verification.

Treat the first URL as a pilot until these checks pass. Free Render can sleep after inactivity, causing wake-up delays. It also blocks SMTP ports, hence the Brevo HTTPS API path. Neon Free has usage and recovery limits; arrange regular off-platform database backups before inviting people to keep valuable data. Keep Cloudinary assets and its configuration in the recovery plan.

## Later releases and recovery

For each release: check the Git diff, run `npm run check`, test migrations on a disposable database, back up Neon, deploy a selected commit, and verify health and the affected user journeys. Render can redeploy a previous commit, but database schema changes may need a separate recovery procedure. Do not erase production data or roll back a migration without checking its data impact. An upgrade to a paid Render service can move migrations to its pre-deploy command and remove free-tier wake-up delays. These hosting choices do not prevent the planned social, recommendation, and yearly summary milestones.
