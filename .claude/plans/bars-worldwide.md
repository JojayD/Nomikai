# Bars worldwide: a `bars` table filled per map cell from Overpass

## Goal

"Use my location" on /log lists real bars anywhere in the world: bars live in a Postgres `bars` table, and the first lookup in a map cell fetches that cell from Overpass, then every later lookup there answers from the table for 30 days. Bay Area and Long Beach bars, their cached menus and name search keep working because the table is seeded from the current snapshot. Coordinates are still never stored, and nothing ties a user to a cell.

## Assumptions and open questions

Decisions I made (say so if any is wrong):

1. **No extensions.** Plain `double precision` lat/lon, a btree on `(lat, lon)`, a bounding-box prefilter in SQL and the existing haversine in JS. Name search is `ILIKE '%q%'` with the ranking done in SQL. PostGIS and pg_trgm are available locally and on hosted but are not needed at this size; each gets a `ponytail:` comment naming the ceiling.
2. **Cell grid:** fixed 0.02 degree squares, key `"<floor(lat/0.02)>:<floor(lon/0.02)>"` (about 2.2 km tall, 1.7 km wide at New York).
3. **Edge handling:** a lookup needs every cell its 500 m box touches (1 to 4 cells, more only near the poles). If any is stale, one Overpass call fetches the rectangle spanning the stale cells and marks every cell in that rectangle. Never more than one Overpass call per request.
4. **Concurrency:** one in-process promise queue runs fills one at a time, and each queued fill re-reads freshness first, so the second request for a cold cell finds it warm and makes no call. This relies on the API being a single Render process; with a second instance the worst case is one duplicate, idempotent fetch.
5. **Waiting:**
   - Cell never fetched: the request waits up to 25 s. If the fill is still running, it answers 503 "Still loading bars for this area. Try again in a moment, or type a place." and the fill finishes in the background.
   - Cell fetched but older than 30 days: answer from the table at once and refresh in the background.
6. **Overpass endpoints:** `overpass-api.de` first, then `overpass.private.coffee`, 25 s timeout each, overridable with `OVERPASS_URLS` (comma-separated; the default lives in code, so Render needs no change). In the explorers' test the main instance failed 3 of 3 and private.coffee answered in 23 s, so a single endpoint is not enough. **Confirm you are happy to use private.coffee as the fallback.**
7. **Failure:** non-200, a `remark` in the body, a timeout or bad JSON on both endpoints means the cell is not marked and fills pause for 60 s (in memory). The user gets 503 "Couldn't load bars for this area right now. You can still search or type a place." if a needed cell was never fetched; otherwise the stale rows are served.
8. **Abuse limits, none storing a user next to a cell:**
   - `POST /bars/nearby` throttle drops from 30 to 10 per minute per IP.
   - Global cap of 400 cells marked per day, counted from `bar_cells.fetched_at`.
   - Per-member cap of 20 fills per day, held in an in-memory `Map` (lost on restart, which is acceptable).
   - Over a cap behaves like an Overpass failure.
9. **Name search for unvisited areas:** it only searches the table (the seed plus every cell anyone has looked up). Typing any place still works as free text and the help text says so. A successful nearby lookup invalidates the cached `['bars', …]` queries so the new area is searchable straight away.
10. **Snapshot:** seeded into the table by a migration, then `bars.json` and `fetch-bars.mjs` are deleted (the query and mapping move into the API). The `SJBG` alias survives through an `aliases text[]` column that only the seed writes.
11. **Seeded cells** are inserted with the snapshot's date as `fetched_at`, so they count as "known but stale": instant answers, one background refresh on first visit.
12. **Branch:** `git fetch origin`, then new `feat/bars-worldwide` off **`origin/main`** (fb8ab86 today). Not the local `main` ref: it is stale at 53dc4c3 (PR #69) and lacks the rating, requested_by and year-in-review migrations and Drizzle journal entries this work builds on. The current HEAD e5d9915 is already contained in `origin/main`.
13. **The bars e2e is a standalone script**, like `audit.e2e.mjs` and `collection.e2e.mjs`. It is not chained into `npm run test:e2e`, and it runs once per API start: its `remark` case trips the 60 s fill pause, and it makes 6 `POST /bars/nearby` calls against the 10/min throttle. No other e2e script calls `/bars`, so sharing one API process with them in CI is fine.

Open questions for you:

- **Drizzle numbering collision.** `origin/dev` already has `api/drizzle/0006_jittery_franklin_richards.sql` (comments), and comments is not on `origin/main` (latest there is `0005`). This work will also generate `0006`. The Supabase migration files do not collide (timestamps differ), but `api/drizzle/meta/_journal.json` and the snapshot will conflict in the dev PR. Does comments ship to `main` first (then I rebase and generate `0007`), or do I resolve the meta conflict by hand in the dev PR?
- **Hosted push.** Staging and production share one hosted database, so the additive migration must be pushed (`supabase db push --db-url "$SUPABASE_DB_URL"`, your approval, separate step) before the dev deploy can be tested.
- **Not verified:** whether Render's outbound network reaches the Overpass hosts. First staging lookup will show it.
- **Behaviour changes you may notice:**
  - A venue mapped in OSM as both a node and a way can appear twice; the snapshot deduped by name and address.
  - Bars that close stay in the table (fills only upsert).
  - Name search is now global, so a common name returns matches from several cities, sorted by name.

## Steps

0. **Branch.**
   - What: `git fetch origin && git switch -c feat/bars-worldwide origin/main`.
   - verify: `git merge-base --is-ancestor e5d9915 HEAD` exits 0, and `ls api/drizzle` ends at `0005_ancient_roxanne_simpson.sql` (so the generated migration diffs against the current schema).

1. **Schema.**
   - What: add `bars` (`id text` PK, `name text not null`, `city`, `address`, `lat`/`lon double precision not null`, `aliases text[]`, index on `(lat, lon)`) and `bar_cells` (`cell text` PK, `fetched_at timestamptz not null`; no user column). Both `.enableRLS()` with no policies. Fix the comment on `bar_menus` ("OSM id from bars.json").
   - Then `npm run db:generate` in `api/`, copy the output to the Supabase migration and hand-append `revoke all on public.bars, public.bar_cells from anon, authenticated;`.
   - Files: `api/src/db/schema.ts`, `api/drizzle/0006_*.sql` + meta, `supabase/migrations/20261201120000_bars.sql`.
   - Apply locally with `supabase migration up`. The local DB also carries `20261125120000_comments` from another branch; if the CLI refuses, pipe the file through `docker exec -i supabase_db_Nomikai psql -U postgres`. Do not `supabase db reset` (it would wipe local comments data).
   - verify: the generated SQL contains only the two `create table`s and the index (no rating/requested_by statements, which would mean a stale base); `docker exec supabase_db_Nomikai psql -U postgres -c '\d public.bars' -c '\d public.bar_cells'` shows the columns and index, no user column on `bar_cells`; `select has_table_privilege('authenticated','public.bars','select')` is `f`.

2. **Seed migration.**
   - What: a one-off node command (not committed) turns `bars.json` into one multi-row `insert into public.bars … on conflict (id) do nothing`, including `aliases` for SJBG. Add an `insert into public.bar_cells … select from generate_series … on conflict do nothing` for the cells fully inside the two snapshot bounding boxes, with `fetched_at` set to the snapshot's commit date.
   - Files: `supabase/migrations/20261201120100_bars_seed.sql`.
   - verify: `select count(*) from bars` is 1649; `select aliases from bars where name ilike 'san jose bar and grill'` is `{SJBG}`; every local `bar_menus.bar_id` has a `bars` row (`select count(*) from bar_menus m left join bars b on b.id = m.bar_id where b.id is null` is 0); running the file twice changes nothing.

3. **Overpass fetch and cell fill.**
   - What: new `api/src/bars/fill.ts` holding
     - `cellsFor(lat, lng)`: the cell keys the 500 m box touches.
     - The Overpass query and element mapping ported from `fetch-bars.mjs` (same amenity filter and bar-word regex, `User-Agent` header, `remark` treated as failure, unnamed skipped, id `type/id`), run against a cell-aligned bounding box, never the user's point.
     - `fill(db, cells)`: the serial queue from assumption 4. It re-reads freshness, checks the 60 s pause and the global cap, tries the endpoints in order, then in one transaction upserts bars (name, city, address, lat, lon; `aliases` untouched) and upserts `bar_cells.fetched_at = now()` for the cells in the rectangle. An empty successful result still marks the cells.
     - Logs carry the cell key only, never coordinates or a user id.
   - Files: `api/src/bars/fill.ts`.
   - verify: unit tests in step 6 (cell maths, mapping, `remark` rejected) pass.

4. **Data layer on the table.**
   - What: `search.ts` keeps the `Bar` type and `metersBetween` and drops the JSON import. Its three functions become async and take `db`:
     - `barById`: select by id.
     - `searchBars`: `ILIKE` on name, city and aliases with `%`, `_` and `\` escaped, ordered in SQL by exact / prefix / substring then name, limit 10.
     - `nearbyBars`: bounding-box select, then haversine, 500 m cut, nearest first, top 10, returning the distance.
   - Files: `api/src/bars/search.ts`.
   - verify: after step 5, `GET /bars?q=sjbg` returns San Jose Bar and Grill and `GET /bars?q=nomikai` returns Nomikai first.

5. **Controller.**
   - What:
     - `GET /bars` becomes async.
     - `POST /bars/nearby` becomes async, takes `@UserId()` (for the in-memory cap only), throttle 10/min. Flow: validate, `cellsFor`, read freshness, then follow assumptions 5, 7 and 8, then `nearbyBars`.
     - Prefetch flag becomes `index < 2 && distance <= 75` (replaces the `close.includes(bar)` object-identity check). Response shape is unchanged.
     - Menu route uses the async `barById`.
     - Update the "Nothing is stored" comment: coordinates are not stored; only a cell's fetch time is, with no user.
   - Files: `api/src/bars/bars.controller.ts`.
   - verify: with the local API, `POST /bars/nearby {lat:37.3353,lng:-121.8898}` returns Nomikai first with `prefetch: true`; `GET /bars/node/4030143560/menu` is `ready`; `GET /bars/node/1/menu` is 404.

6. **Unit tests.**
   - What: in `search.spec.ts` remove the snapshot-backed `searchBars`/`nearbyBars` cases and the null-DB menu 404 (moved to e2e). Make the lat/lng validation cases `await … rejects.toThrow`. Replace `searchBars('nomikai')` at L139 with a `Bar` literal. Add:
     - `cellsFor`: cell centre gives 1 cell, a corner gives 4, negative coordinates floor correctly.
     - Mapping: way uses `center`, unnamed skipped, a restaurant needs a bar word, id format.
     - A body with `remark` throws.
   - Files: `api/src/bars/search.spec.ts`.
   - verify: `cd api && npm test` passes; changing the cell size or dropping the `remark` check makes a test fail.

7. **e2e with a stub Overpass (standalone script).**
   - What: new `api/test/bars.e2e.mjs`. Same header as `audit.e2e.mjs`: no dotenv, reads `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `API_URL` (default `http://localhost:3101`) from the environment, localhost guard, direct postgres connection, throwaway user. The header comment gives the run line and says: run once per API start; a rerun needs an API restart or a 60 s wait, because the last fill case pauses fills.
   - It starts a small `http` server on port 3999 that returns two fake bars near `0.01,0.01` and counts hits. Checks, in this order (6 nearby calls in total, under the 10/min throttle):
     1. Cold lookup lists the fake bars; stub has 1 hit. If the stub has 0 hits, fail at once with "start the API with OVERPASS_URLS=http://127.0.0.1:3999".
     2. Same lookup again: still 1 hit.
     3. Two concurrent lookups in another cold cell: exactly 1 more hit.
     4. Last fill case: stub switched to answer with a `remark`, lookup in a third cold cell gives 503 and no `bar_cells` row.
     5. Seeded checks, run while the pause from case 4 is active so the stale San Jose cells are served without a refresh: Nomikai first at the San Jose point, stub hit count unchanged, `q=sjbg`, menu 404 for `node/1`.
     6. `bar_cells` has only the columns `cell` and `fetched_at`.
   - It deletes its fake bars, its cells and its user afterwards.
   - `api/package.json` is not changed; `test:e2e` stays `node test/e2e.mjs`.
   - CI (`.github/workflows/ci.yml`, step "Test real API and collection persistence"): add `OVERPASS_URLS=http://127.0.0.1:3999` inside the existing `set -a … set +a` block (before `node dist/main.js` starts, so the API never calls live Overpass), and add one line `node test/bars.e2e.mjs` after `node test/audit.e2e.mjs`.
   - Files: `api/test/bars.e2e.mjs`, `.github/workflows/ci.yml`.
   - verify: the script passes once against a freshly started local API with the stub URL; it fails if the freshness re-check in `fill` is removed (case 3 hit count becomes 2); `grep -n bars api/package.json` finds nothing.

8. **Web picker.**
   - What:
     - Status line: show the server's message when the error is an `ApiError`; keep "Couldn't get your location…" for geolocation errors.
     - Pending text mentions that a new area takes longer.
     - Help text replaces "Bay Area and Long Beach bars" with wording that says bars come from places people have looked up, or any place you type.
     - On nearby success, invalidate `['bars']` queries.
     - One new vitest case: an `ApiError` from `/bars/nearby` shows its message, not the location text.
   - Files: `web/app/log/bar-picker.tsx`, `web/test/bar-menu-cache.test.tsx`.
   - verify: `cd web && npm test` passes including the existing prefetch test; the new case fails against the old picker.

9. **Remove the snapshot and update docs.**
   - What: delete `api/src/bars/bars.json` and `api/scripts/fetch-bars.mjs`. Update the lines that describe the snapshot in `docs/FEATURE_MAP.md` and `docs/feature/drink-lookup-agent-design.md` (including "Bars outside the Bay Area" under out of scope and "Coordinates are never stored"). `.rederive/map.md` L375-379 also goes stale; I will leave it unless you want it regenerated.
   - verify: `grep -rn "bars.json\|fetch-bars" api web docs` returns nothing; `cd api && npm run build && npm run lint:check` pass.

## Test plan

All against the local stack from this worktree (`api/.env` has `DATABASE_URL` on `127.0.0.1:54322`, `SUPABASE_URL` on `127.0.0.1:54321`, `PORT=3001`); nothing touches hosted data.

- `cd api && npm run lint:check && npm test && npm run build`
- e2e, one API process with the stub URL, each script exactly once:
  - Start: `cd api && OVERPASS_URLS=http://127.0.0.1:3999 npm run start:dev` (port 3001).
  - `npm run test:e2e` (loads `.env` itself, defaults to port 3001; does not include the bars script).
  - `API_URL=http://localhost:3001 node --env-file=.env test/collection.e2e.mjs`
  - `API_URL=http://localhost:3001 node --env-file=.env test/audit.e2e.mjs`
  - `API_URL=http://localhost:3001 node --env-file=.env test/bars.e2e.mjs` — once. `--env-file=.env` supplies `DATABASE_URL`, `SUPABASE_URL` and `SUPABASE_SECRET_KEY`; `API_URL` overrides the script's 3101 default. If it has to be rerun, restart the API first.
- `cd web && npm test && npm run lint && npm run build`
- Real Overpass, API restarted without the override, throwaway local user:
  - `POST /bars/nearby {lat:40.7477,lng:-73.9869}` returns real Koreatown bars and the API log shows one Overpass request.
  - The same call again returns the same list fast, with no Overpass line in the log and `bar_cells.fetched_at` unchanged.
  - `grep 40.7477` on the API log finds nothing.
  - API restarted with `OVERPASS_URLS=http://127.0.0.1:9` (closed port) and a fresh cold coordinate returns 503 with the fallback message and adds no `bar_cells` row.
- Browser: http://localhost:3000/log signed in with a local test account, geolocation overridden to 40.7477,-73.9869.
  - Click "Use my location": expect the pending text, then real bars.
  - Click again: the second `POST /bars/nearby` returns quickly.
  - Type part of one of those bar names: it now appears in name search.
  - Repeat at 37.3353,-121.8898 and pick a bar with a cached menu to see its menu chips.
  - If Playwright MCP is used, delete `.playwright-mcp/` and screenshots afterwards once confirmed untracked.
- CI: the API job passes with `bars.e2e.mjs` run once after the audit script, and `/tmp/nomikai-api.log` shows no request to a real Overpass host.
- Release: push the two migrations to hosted (your approval), then on staging do one lookup to confirm Render reaches Overpass.

## Out of scope

- PostGIS, pg_trgm or fuzzy search.
- Remote name search for places nobody has visited (Overpass name query or Nominatim).
- Sending the user's location with name search to rank nearer bars first.
- Removing bars that have closed, on refresh.
- Aliases from OSM `alt_name` / `short_name` tags.
- Deduping a node and a way for the same venue.
- A cross-instance fill lock (only needed if the API runs more than one process).
- Making `bars.e2e.mjs` rerunnable without an API restart (a test-only reset of the fill pause).
- Fast-forwarding the stale local `main` ref.
- Storing a bar id on entries (the bar passport idea).
- A paid places API.
- Regenerating `.rederive/map.md`.
