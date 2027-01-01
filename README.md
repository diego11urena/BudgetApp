# Balboa

A personal budgeting web app built with Next.js, TypeScript, and Postgres (via
Prisma), designed around biweekly "quincena" pay periods (as is standard in
Panama and other countries). You enter your net take-home pay per quincena
directly — the app doesn't calculate payroll deductions itself — and it
tracks spending, savings goals, and fixed-budget targets against that income,
retaining full history for every past budget cycle.

## Getting Started

1. Make sure Postgres is running locally and a `budgetapp_dev` database exists:
   ```bash
   brew install postgresql@16   # if not already installed
   brew services start postgresql@16
   createdb budgetapp_dev
   ```
2. Set up your local env files (see "Local environment" below):
   ```bash
   cp .env.example .env.development.local   # local-only values: fill these in
   echo 'DATABASE_URL="postgresql://USER@localhost:5432/budgetapp_dev?schema=public"' > .env
   ```
3. Install dependencies and apply the database schema:
   ```bash
   npm install
   npx prisma migrate dev
   ```
4. Run the dev server:
   ```bash
   npm run dev
   ```
5. Visit `http://localhost:3000` — log in with Google (set it up first, below), then go through onboarding (income → expenses → savings).
   Without a Google client, start the server with `E2E_TEST_LOGIN=1 npm run dev -- -H 127.0.0.1`
   and use the test-only login the E2E suite uses (`tests/e2e/helpers.ts`'s `signInAs`).

## Local environment

Keep only local, development values on your machine. Production values live
in the Vercel project settings and nowhere else — don't `vercel env pull`
them into a local file.

| File | Read by | Holds |
|---|---|---|
| `.env.development.local` | `next dev` (highest-priority file) and the Playwright suite | everything the app needs locally: `DATABASE_URL`, a local `AUTH_SECRET` and `GMAIL_TOKEN_ENCRYPTION_KEY` (`openssl rand -base64 32` each), Google client values, Upstash values |
| `.env` | the Prisma CLI (`prisma.config.ts`), and the Playwright suite as a fallback | `DATABASE_URL` only |

- Use your own **local** Google OAuth client (see below), or dummy values if
  you only use the test login. Google sign-in and Gmail import then don't
  work locally, which is fine.
- Leave `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` blank to turn
  rate limiting off locally (`lib/rate-limit.ts`).
- Both files are gitignored (`.env*`). Only `.env.example` is committed.

## Google sign-in & Gmail import setup

"Continue with Google" is the only way to log in (first sign-in creates the
account; an existing account with the same email is reused). The same OAuth
client also powers Profile's optional "Connect Gmail", which auto-imports
transaction notification emails (Banco General card purchases, Yappy
sent/received). To set it up locally:

1. Go to [Google Cloud Console](https://console.cloud.google.com), create a
   new project, and enable the **Gmail API** (APIs & Services → Library).
2. APIs & Services → OAuth consent screen: user type **External**, publishing
   status **Testing** (this avoids Google's app-verification review entirely
   — only required for published apps). Add your own Gmail address as a test
   user. Add the `.../auth/gmail.readonly` scope.
3. APIs & Services → Credentials → Create Credentials → **OAuth client ID**,
   application type **Web application**. Add these as Authorized redirect URIs:
   - `http://localhost:3000/api/auth/callback/google` (sign-in, local dev)
   - `http://localhost:3000/api/gmail/callback` (Gmail import, local dev)
   - the same two paths on `https://<your-deployed-domain>` once deployed
4. Copy the generated Client ID and Secret into `.env.development.local` as `GOOGLE_CLIENT_ID`
   / `GOOGLE_CLIENT_SECRET`, and generate a `GMAIL_TOKEN_ENCRYPTION_KEY`
   (`openssl rand -base64 32`) — this encrypts the stored refresh token.
5. Restart the dev server and log in with Google; for Gmail import, go to
   Profile and click "Connect Gmail."

Only emails from Banco General (`transaccionesbg@bgeneral.com`) and Yappy
(`notificaciones@yappy.com.pa`) are ever queried — see `lib/gmail-parsers.ts`
to add support for other senders/email formats.

## Rate limiting setup

The Gmail OAuth routes and a few write actions are rate-limited
against a shared [Upstash](https://upstash.com) Redis database (free tier) —
required so limits are actually enforced across every serverless instance
Vercel runs, not just whichever one happens to handle a given request.

1. Create a free Upstash account and a Redis database (any region).
2. Copy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from the
   database's "REST API" section into the Vercel project settings
   (production). Locally, leave them blank unless you're testing rate limits
   against a separate, local-only Upstash database.

## Deployment

The app deploys to [Vercel](https://vercel.com) with a hosted Postgres (e.g.
[Neon](https://neon.tech)'s free tier) — both free for personal use.

1. Create a free Neon Postgres project and copy its pooled connection string.
2. Connect this GitHub repo to a new Vercel project (no `vercel.json` needed
   — Next.js deploys with zero config).
3. Set these environment variables in the Vercel project settings:
   - `DATABASE_URL` — the Neon connection string
   - `AUTH_SECRET` — generate a **new** one for production, don't reuse the
     local dev value (`openssl rand -base64 32`)
   - `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GMAIL_TOKEN_ENCRYPTION_KEY`
     — only needed if using Gmail import; use the production OAuth client and
     a **new** encryption key, not the local ones
   - `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` — see "Rate
     limiting setup" above
4. Apply migrations to the fresh hosted database once, from your machine:
   ```bash
   DATABASE_URL="<neon-connection-string>" npx prisma migrate deploy
   ```
5. Once deployed, add the production redirect URI
   (`https://<your-vercel-domain>/api/gmail/callback`) to the Google OAuth
   client from step 3 of the Gmail setup above.

Local dev is unaffected by any of this — it reads only the local files
described in "Local environment" above.

## Scripts

- `npm run dev` — start the dev server
- `npm run build` / `npm run start` — production build/run
- `npm test` — run unit tests
- `npx prisma studio` — inspect the database
- `npx prisma migrate dev` — apply schema changes
