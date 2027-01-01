# VoiceBoard

A responsive visitor feedback application built with vanilla HTML/CSS/JavaScript, Node.js, Express, and Supabase PostgreSQL.

## Requirements

- Node.js 18 or later
- A Supabase project for persistent feedback storage

## Local setup

1. Install dependencies:

   ```powershell
   npm install
   ```

2. Copy the example environment file and add your Supabase project credentials:

   ```powershell
   Copy-Item .env.example .env
   ```

   Set `SUPABASE_URL` to the project URL and `SUPABASE_SECRET_KEY` to the `sb_secret_...` key from **Supabase → Project Settings → API Keys**. Keep this key private; never put it in `public/`, source control, or client-side code. Existing installs using `SUPABASE_SERVICE_ROLE_KEY` are still accepted for a legacy `service_role` JWT or an `sb_secret_...` value.

The locked `@supabase/supabase-js` version is 2.121.0. It accepts the Supabase key as the client API key, so the new `sb_secret_` format does not require an SDK upgrade. The backend passes this value directly to `createClient`; do not use an `sb_publishable_` key here.

3. In the Supabase SQL Editor, run the contents of [`schema.sql`](./schema.sql). This creates the table, index, RLS policies, and server-role permissions. Direct browser access to the table is not granted.

4. Start the server:

   ```powershell
   npm start
   ```

   Open <http://localhost:3000>.

For automatic restarts during development, use `npm run dev`.

The server can start without credentials so the page and health route remain available. Feedback read/write APIs return HTTP 503 until the URL is a valid HTTPS Supabase project URL and a non-empty server key is configured. `GET /api/health` reports only safe configuration metadata (host, key presence, key prefix class, and whether `createClient` initialized), never the key itself. A publishable key is not used to initialize the server client. Client readiness confirms local client construction, not that Supabase accepts the key; feedback requests can still fail if the credential is invalid or the database schema is unavailable.

Database request failures are logged with a redacted message, error name/code, HTTP status, and whether an HTTP response was received from Supabase. Email addresses, API keys, and authorization values are redacted; request headers and database error details are not logged.

## API

- `GET /api/health` — server status and safe Supabase configuration diagnostics.
- `GET /api/feedback?limit=12` — newest feedback and total count. `limit` is clamped to 1–50; feedback email addresses are never returned.
- `POST /api/feedback` — inserts `{ "name": "...", "email": "...", "message": "..." }`. Names are limited to 2–80 characters, emails to 254 characters, and messages to 10–2000 characters. Submissions are rate-limited per client IP.

## Verify

```powershell
npm run check
npm test
Invoke-RestMethod http://localhost:3000/api/health
Invoke-RestMethod http://localhost:3000/api/feedback
```

With Supabase not configured, the feedback API check is expected to return HTTP 503. Once configured and after running `schema.sql`, retrieval and submission use the real Supabase database. Example submission:

```powershell
$body = @{ name = "Alex Morgan"; email = "alex@example.com"; message = "The experience was clear and easy to use." } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/feedback -ContentType "application/json" -Body $body
```

## Deployment

Deploy to any Node.js 18+ host that supports an Express web process. Configure `NODE_ENV=production`, `PORT` if required by the host, `SUPABASE_URL`, and `SUPABASE_SECRET_KEY` in the host's secret/environment settings. Run `npm install --omit=dev` during deployment and `npm start` to launch. Serve over HTTPS and apply the SQL schema to the production Supabase project before enabling submissions.
