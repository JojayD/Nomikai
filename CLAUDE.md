# CLAUDE.md

Nomikai is a drink-counting app with leaderboards and drinks to try. (Nomikai is Japanese for a drinking party.) Fun side project: keep things simple.

## Structure

- `web/`: Next.js (TypeScript, App Router, Tailwind).
  - All data goes through the API, never Supabase tables: `web/lib/api.ts` in client components, `web/lib/api-server.ts` in server components (`NEXT_PUBLIC_API_URL` in `web/.env.local`).
  - supabase-js is only for auth (login, session, sign out), with the publishable key.
  - Client components read through TanStack Query (`useQuery`/`useMutation` + `invalidateQueries`), not `useState` + `useEffect`. The provider is in `web/app/providers.tsx`. `useState` is for form fields and UI toggles only.
- `api/`: NestJS (TypeScript) with Drizzle ORM (schema in `api/src/db/schema.ts`), on `PORT` (3001), configured by `api/.env`.
  - It connects as `postgres` and so **bypasses RLS**: every endpoint authorizes for itself.
  - `AuthGuard` verifies the Supabase JWT (ES256, via JWKS). Friend and night-out visibility lives in `src/visibility.ts`. `StorageService` signs photo URLs onto the rows it returns.
  - Postgres constraints are the validation layer: `PgErrorFilter` maps SQLSTATEs to 4xx and passes `code` through to the web app.
- `supabase/`: CLI config, migrations, and the auth email template (`templates/otp.html`; the hosted free tier ignores it until custom SMTP is configured).

## Commands

Use Node 22 or newer (CI uses 22; the API build fails on 20.11).

- `web/`: `npm run dev`, `npm run build`, `npm run lint`, `npm test`
- `api/`: `npm run start:dev`, `npm run build`, `npm run lint`, `npm run test`
- API end-to-end suites: `npm run test:e2e`, plus `node test/<name>.e2e.mjs` for `collection`, `audit`, `bars` and `night-outs`. They need the API running, hit whatever `api/.env` points at, and create and delete their own throwaway users.
- Local Supabase (Docker required): `supabase start` / `supabase stop` / `supabase db reset`. Studio at http://127.0.0.1:54323, API at 54321, DB at 54322.
- `npm run bars:load` (in `api/`) refreshes the `bars` table from OpenStreetMap (50 states + DC). Local by default, `-- --hosted` for hosted. Delete `api/.bars-cache/` first to refetch.

## Schema changes

1. Edit `api/src/db/schema.ts`, then run `npm run db:generate` in `api/`.
2. Copy the generated file into `supabase/migrations/`.
3. Apply it with `supabase db push`.

The Supabase CLI is the only migration runner. Never run `drizzle-kit push` or `migrate`: `drizzle/0000_baseline.sql` only records the schema as it already existed and is never executed.

## Hosted Supabase

- Project ref `zcnjovwozgsxowijebgw` (AWS us-west-2). Secrets are in the root `.env` (gitignored).
- The CLI is logged in and linked, but the direct host `db.zcnjovwozgsxowijebgw.supabase.co` is IPv6-only and unreachable from this network. For db commands use the IPv4 session pooler: `supabase db push --db-url "$SUPABASE_DB_URL"` (`aws-0-us-west-2.pooler.supabase.com:5432`, user `postgres.zcnjovwozgsxowijebgw`).
- The free tier pauses the project when idle. A "tenant/user not found" connection error means it needs restoring in the dashboard.

## Shipping

Follow `/ship-2` (`.claude/skills/ship-2/SKILL.md`): feature branch off `main`, PR into `dev`, then the same branch into `main`. Never merge `dev` into `main`. `main` deploys production; there is no deployed staging site.

## Browser testing

After using the Playwright MCP, delete what it wrote: the `.playwright-mcp/` folder and any screenshots or images you saved. Check that the files are untracked first.
