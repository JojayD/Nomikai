# US bars: bulk load OpenStreetMap into a `bars` table

Repo root for every path below: `/Users/jojo/personal/Nomikai/.claude/worktrees/confident-dirac-b2a71a`. This supersedes `.claude/plans/bars-worldwide.md`.

## Goal

Bar search and "Use my location" work for every bar in the 50 states + DC. The data lives in a `public.bars` table that a hand-run script fills from OpenStreetMap. The API only reads that table, never Overpass. Existing `bar_menus` rows still resolve because the key stays the OSM id (`node/123`), and the text saved to `entries.location` when a bar is picked is byte-for-byte what it is today.

## Assumptions and open questions

**Settled by measurement (2026-12-01)**

1. **Row count: about 45k–60k.**
   - Geofabrik US taginfo: 41,176 bar/pub/nightclub/biergarten elements, including unnamed ones the script skips.
   - The bar-named restaurant rule added about 29% in New York (4,260 against 3,295).
   - This is an extrapolation from one state; the exact number is printed by the load in step 4.
2. **Free tier fit: yes.** About 15–25 MB with indexes. The hosted database is 12 MB today, against a 500 MB limit.
3. **No extensions.** Plain `double precision` lat/lon with a btree on `(lat, lon)`, and name search by `strpos(lower(...))`.
   - `strpos` is the pattern already in `api/src/entries.controller.ts` L86-89 and needs no LIKE-escaping helper.
   - PostGIS and pg_trgm are available on both local and hosted but nothing at 50k rows needs them.
   - Step 5 measures search latency; a pg_trgm index is the follow-up only if it is slow.
4. **Data source: per-state Overpass with a per-state file cache.**
   - Geofabrik is rejected: the US extract is 12.3 GB and `osmium` is not installed.
   - Overpass succeeded 1 time in 8 today, mostly instant 502s, so the script retries with backoff and a rerun skips states already saved.
   - Expect the first fetch to take one to three hours unattended.
5. **Data reaches the database from the script, not a migration.** The migration creates the empty table only.
6. **A refresh replaces the table in one transaction** (`delete from bars`, then batched inserts, then commit).
   - Readers see the old rows until commit, a rerun is idempotent, and closed bars disappear.
   - No `loaded_at` column or upsert diffing is needed.
   - The script does not write unless all 51 state files are present, and refuses if the new count is under 90% of the current count.
7. **Closed bars leave orphan `bar_menus` rows.** There is no foreign key, so nothing cascades; the rows are unreachable and harmless. The script prints how many there are and deletes none.
8. **Dedupe is by OSM id only.** The old name+city+address key would merge different bars nationwide, since 45% have no city. A venue mapped as both a node and a way can appear twice; accepted.
9. **The stored location string does not change.**
   - No entry stores a bar id, but the picker's label is what gets saved: `web/app/log/bar-picker.tsx` L170 builds `name — city` (or `name`), and L178 passes it to `onChange`, which becomes `entries.location`.
   - The recap's top bar groups on that exact string (`group by lower(btrim(location))`, `api/src/recap.controller.ts` L84-86).
   - So the label stays exactly as it is. The state is shown in the suggestion row only and is never saved (step 8). Otherwise "Nomikai — San Jose" and "Nomikai — San Jose, CA" would count as two bars in the year in review.
10. **CI has an empty `bars` table**, so the new e2e inserts and deletes its own fixture rows.

**Please confirm**

- **A. Territories are out.** 50 states + DC only; Puerto Rico, Guam and the others are not loaded. Adding one later is one line in the state list.
- **B. Name search has no proximity ranking.**
  - Ranking stays exact / prefix / substring, then name, then state and city, top 10.
  - Each result's title stays `name — city`. The city and state go on the second line beside the address, e.g. `85 South 2nd Street · San Jose, CA`, so same-named bars in different cities can be told apart.
  - Known limit: two bars with the same name and the same city name in different states (a "Main Street Pub" in Springfield IL and Springfield MO) save the same location text and so count as one bar in the recap. Today's snapshot cannot produce this; accepted, since fixing it means changing stored text.
  - A very common name ("The Pub") may not show the local one in the top 10; "Use my location" covers that case.
  - Sending coordinates with a search to rank by distance is not planned.
- **C. Drizzle 0006 clash on dev.**
  - A migration generated off `origin/main` is `0006`, and `origin/dev` already has `0006_jittery_franklin_richards` (comments).
  - Supabase migration filenames do not clash, and Drizzle files are never executed, so this is bookkeeping only.
  - Recommended: keep `feat/us-bars` clean for the main PR. For the dev PR use a throwaway `feat/us-bars-dev` branch (the feature merged with `origin/dev`, Drizzle meta regenerated as `0007`).
  - Whichever of comments or bars reaches main second regenerates its Drizzle number.
- **D. Hosted order.** Staging and production share one hosted database, so the hosted migration and load (step 9) must run before the new API deploys anywhere. Old code ignores the new table, so doing this first is safe. Each hosted write waits for your explicit go-ahead.
- **E. Branch.** This worktree is on `feat/log-where-up-front`, which is on dev but not main and only touches `web/app/log/page.tsx`. The work starts on a new `feat/us-bars` off `origin/main` (local `main` is stale).

**Not verified**

- Overpass full-output time for the largest states (CA, TX). Count-only queries took 56–111 s.
- Whether the session pooler accepts 1,000-row batches. It is expected to; the batch size is a constant.

## Steps

1. **Branch.** `git fetch origin && git switch -c feat/us-bars origin/main`.
   - Files: none.
   - verify: `git merge-base --is-ancestor origin/main HEAD` succeeds, and `git diff origin/main --stat` is empty.

2. **Schema and migration.**
   - In `api/src/db/schema.ts`, add a `bars` table and import `doublePrecision`:
     - `id text` primary key
     - `name text not null`
     - `city text`
     - `state text not null` (two-letter code)
     - `address text`
     - `lat` and `lon` `double precision not null`
     - `aliases text[] not null default '{}'` (same pattern as L276-279)
     - `index('bars_lat_lon_idx').on(t.lat, t.lon)`
     - `.enableRLS()`
   - Fix the L270 comment ("OSM id from bars.json" becomes "the bars table").
   - Run `npm run db:generate` in `api/`.
   - Copy the generated SQL to `supabase/migrations/20261201120000_bars.sql` and append `revoke all on public.bars from anon, authenticated;`, as in `20261119120000_bar_menus.sql`.
   - Apply locally with `supabase migration up`. Never run `supabase db reset`: local has the comments migration and data from dev.
   - If `migration up` refuses because `20261125120000` has no local file:
     - pipe the SQL through `docker exec -i supabase_db_Nomikai psql -U postgres`, then
     - run `supabase migration repair --status applied 20261201120000 --local`.
   - Files: `api/src/db/schema.ts`, `api/drizzle/0006_*.sql`, `api/drizzle/meta/*`, `supabase/migrations/20261201120000_bars.sql`.
   - verify:
     - The generated SQL contains only `bars` and its index.
     - `docker exec supabase_db_Nomikai psql -U postgres -c '\d public.bars'` shows the columns and index.
     - `select has_table_privilege('authenticated','public.bars','select')` is `f`.
     - `select count(*) from comments` still works.

3. **Load script.** `git mv api/scripts/fetch-bars.mjs api/scripts/load-bars.mjs` and rework it. Keep the amenity filter, the bar-word regex, the `remark` check, the element mapping and the User-Agent.
   - **Fetch**, for each of 51 codes (`US-AL` … `US-WY`, `US-DC`):
     - Skip the state if `api/.bars-cache/US-XX.json` exists.
     - Otherwise POST to `overpass-api.de` with the existing two `nwr` clauses scoped to `area["ISO3166-2"="US-XX"]["admin_level"="4"]`, `[timeout:300]`, `out center tags`.
     - Retry up to 10 times on non-200, a `remark` or a timeout, waiting 30 s and doubling to a 5 min cap.
     - Write the file only on success (temp file, then rename), then pause 10 s.
     - A state that exhausts its retries is skipped. At the end the script lists missing states and exits 1 without touching the database; a rerun resumes.
   - **Map:**
     - Use the existing rules, plus `state` taken from the file's code.
     - Dedupe by id.
     - Aliases come from a small id map, `{ 'node/3634866122': ['SJBG'] }`, replacing the name check at L59-60 so the alias survives every refresh.
   - **Write:**
     - Connect with `postgres(DATABASE_URL, { prepare: false })`, using `dotenv` as today.
     - Refuse unless the host is `localhost` or `127.0.0.1`, or `--hosted` is passed (the guard from `api/test/audit.e2e.mjs` L8-13).
     - Print the target host and row count.
     - Refuse if any state has 0 rows, or if the new count is under 90% of the existing count and `--force` is absent.
     - In one `db.begin`: `delete from bars`, then inserts in batches of 1,000.
     - Afterwards print the total, the per-state counts and the number of `bar_menus` rows with no bar.
   - Add `"bars:load": "node scripts/load-bars.mjs"` to `api/package.json` and `api/.bars-cache/` to `.gitignore`.
   - To refresh: delete `api/.bars-cache/` and rerun.
   - Files: `api/scripts/load-bars.mjs`, `api/package.json`, `.gitignore`.
   - verify:
     - With one cache file deleted and the network off, the script exits 1 naming that state, and `select count(*) from bars` is unchanged.
     - With `DATABASE_URL` set to a non-local host and no `--hosted`, it refuses before connecting.

4. **Run the load locally.** `cd api && npm run bars:load`, using `api/.env`, which points at `127.0.0.1:54322`. Rerun until all 51 states are cached.
   - Files: none tracked.
   - verify, through `docker exec supabase_db_Nomikai psql -U postgres`:
     - `select count(*) from bars` is in the 45k–60k range. Record the real number in the PR.
     - `select count(distinct state) from bars` is 51.
     - `select count(*) from bar_menus m left join bars b on b.id = m.bar_id where b.id is null` is 0 (the 5 local menu ids all resolve).
     - `select aliases from bars where id = 'node/3634866122'` is `{SJBG}`.
     - A second run prints the same total and makes no Overpass requests.
     - `select pg_size_pretty(pg_total_relation_size('bars'))` is under 30 MB.

5. **`search.ts` reads the table.** Delete the JSON import in `api/src/bars/search.ts`. `Bar` becomes the row type (`typeof bars.$inferSelect`), so `menu-agent.ts` keeps its five fields. The three functions become async and take `db`:
   - `barById(db, id)`: select by primary key.
   - `searchBars(db, q)`:
     - Trim and lowercase; an empty query returns `[]`.
     - Match where `strpos` is greater than 0 on `lower(name)`, `lower(array_to_string(aliases, ' '))` or `lower(city)`.
     - Order by rank (exact 0, prefix 1, substring 2, as today), then name, state, city. Limit 10.
     - Add a `ponytail:` comment: sequential scan per keystroke, add a pg_trgm GIN index if it gets slow.
   - `nearbyBars(db, lat, lng, radius = 500)`:
     - SQL bounding box: `lat between …` and `lon between …`, with the lon delta divided by `cos(lat)`.
     - Then the existing `metersBetween`, filter to the radius, nearest first, top 10.
     - Each result carries `distance`.
     - Replace the old `ponytail:` full-scan comment.
   - Files: `api/src/bars/search.ts`.
   - verify:
     - `npm run build` in `api/` passes.
     - `explain analyze` of the search query for `'the pub'` on the loaded table runs under about 50 ms.
     - The nearby query plan uses `bars_lat_lon_idx`.

6. **Controller.** In `api/src/bars/bars.controller.ts`:
   - `GET /bars` and `POST /bars/nearby` become async and pass `this.db`.
   - Prefetch becomes `index < 2 && bar.distance <= 75`, replacing `close.includes(bar)` (L56-60). Keep the comment at L53-55.
   - `distance` is stripped from the response, so the shape stays `{id, name, city, address, lat, lon, aliases, prefetch}` plus the new `state`.
   - The menu route awaits `barById(this.db, …)`.
   - Unchanged: validation, the 30/min throttle, and the "nothing is stored" behaviour. Both guards are global.
   - Files: `api/src/bars/bars.controller.ts`.
   - verify, with the API running against local and a local user token:
     - `POST /bars/nearby {lat:37.3353,lng:-121.8898}` returns Nomikai first with `prefetch: true`.
     - `GET /bars/node/4030143560/menu` is `ready`.
     - `GET /bars/node/1/menu` is 404.

7. **API tests.**
   - `api/src/bars/search.spec.ts`:
     - Delete the snapshot-backed `searchBars` and `nearbyBars` cases (L20-50), the Nomikai controller case (L64-75) and the null-db menu 404 (L78-84).
     - Change L55-62 to `await expect(...).rejects.toThrow`.
     - Replace L139 with a `Bar` literal.
     - Leave the `cleanMenu` and `lookupMenu` cases alone.
   - New `api/test/bars.e2e.mjs`, modelled on `audit.e2e.mjs` (local-only guard, throwaway user, direct `postgres` connection):
     - **Fixtures.** Insert three rows with ids `node/-1`, `node/-2`, `node/-3`. Negative ids never exist in OSM.
       - Names share a unique token so search can be asserted: one is the token exactly, one starts with it, one contains it. One row has an alias.
       - All three sit in the mid-Pacific on one meridian (lon -150.0), 50 m apart: A at lat 30.00000, B at 30.00045, C at 30.00090. At this latitude 0.00045° is 50 m.
     - **Search and errors.** Assert:
       - search by token returns exact, then prefix, then substring;
       - the alias matches;
       - `%` and `_` are literal;
       - a bad `lat` is 400;
       - an unknown menu id is 404;
       - no token is 401.
     - **Nearby, three query points.** These separate the two halves of the prefetch rule:
       - From lat 29.99973 (30 m south of A; distances about 30, 80, 130 m): order is A, B, C and `prefetch` is true, false, false. Only the 75 m limit makes B false, so this fails if 75 becomes 500 or the distance test is removed.
       - From B's own position (distances 0, 50, 50 m, all inside 75 m): B is first with `prefetch` true, and exactly two of the three are true. Only `index < 2` makes the third false, so this fails if that half is dropped. A and C tie at 50 m, so the test does not assert which of them is second.
       - From a point 10 km away: `[]`.
     - Delete the fixtures and the user in `finally`.
     - It never requests a fixture bar's menu, so no Anthropic call is made.
   - Add the script to the api job in `.github/workflows/ci.yml`, next to the other three.
   - Files: `api/src/bars/search.spec.ts`, `api/test/bars.e2e.mjs`, `.github/workflows/ci.yml`.
   - verify:
     - `npm test` passes.
     - `API_URL=http://localhost:3001 node --env-file=.env test/bars.e2e.mjs` passes on the loaded local database.
     - It passes in CI on the PR, where `bars` is empty, which proves it does not depend on loaded data.
     - Mutation 1: temporarily change `<= 75` to `<= 500`. The first nearby assertion fails (it gets true, true, false). Revert.
     - Mutation 2: temporarily remove `index < 2 &&`. The second nearby assertion fails (three are true). Revert.

8. **Web and cleanup.**
   - `web/app/log/bar-picker.tsx`:
     - Add `state` to the `Bar` type.
     - Leave L170 (`label`), L178 (`onChange(label)`) and L183 (the title span) untouched, so the saved text is unchanged.
     - Replace the address line at L184-186 with one secondary line that joins the address and `city, ST` with ` · `, skipping missing parts: `85 South 2nd Street · San Jose, CA`, `San Jose, CA`, or `CA` alone when there is no address or city.
     - L249 help text becomes "Bars across the US, or any place you type."
   - `web/test/bar-menu-cache.test.tsx`: add one test. Render the picker with a spy `onChange` and a cached result `{ name: "Test Bar", city: "San Jose", state: "CA", address: "1 Main St" }`, click it, and assert:
     - `onChange` was called with exactly `"Test Bar — San Jose"`;
     - the row shows `1 Main St · San Jose, CA`.
     - The existing fixture and tests need no change.
   - Delete `api/src/bars/bars.json`.
   - Update the snapshot mentions in `docs/feature/drink-lookup-agent-design.md`, `docs/FEATURE_MAP.md` L16 and `.rederive/map.md` L375-379.
   - Add one line to `CLAUDE.md` Commands: `npm run bars:load` refreshes `bars` from OSM; local by default, `--hosted` for hosted.
   - Files: those listed.
   - verify:
     - `cd web && npm test && npm run lint && npm run build` pass.
     - Temporarily appending the state to `label` makes the new web test fail on the `onChange` assertion. Revert.
     - `git diff origin/main -- web/app/log/bar-picker.tsx` shows no change to the `label` line or the `onChange(label)` call.
     - `grep -rn "bars.json\|fetch-bars\|Bay Area and Long Beach" api web docs .rederive CLAUDE.md` returns nothing.

9. **Hosted. Separate step, only after you approve each write.**
   - `supabase db push --db-url "$SUPABASE_DB_URL"` (the IPv4 session pooler).
   - `cd api && DATABASE_URL="$SUPABASE_DB_URL" node scripts/load-bars.mjs --hosted`. It reuses the cached state files, so there is no refetch.
   - Do this before the dev and main PRs deploy (question D).
   - verify, read-only: hosted `select count(*) from bars` equals the local count, and the database size is well under 500 MB.

## Test plan

Everything here runs against the local stack; the only hosted checks are the read-only ones in step 9.

**Commands**

- `cd api && npm run lint:check && npm test && npm run build`
- With the API running on 3001:
  - `npm run test:e2e`
  - `API_URL=http://localhost:3001 node --env-file=.env test/collection.e2e.mjs`
  - the same for `test/audit.e2e.mjs` and `test/bars.e2e.mjs`
- `cd web && npm test && npm run lint && npm run build`

**API check, after the local load, with a throwaway local user token**

- `POST /bars/nearby {"lat":40.7477,"lng":-73.9869}` returns Koreatown NYC bars, nearest first.
- `POST /bars/nearby {"lat":37.3353,"lng":-121.8898}` returns Nomikai first with `prefetch: true`.
- `GET /bars?q=sjbg` returns San Jose Bar and Grill.
- `GET /bars?q=<a bar name taken from the Koreatown result>` finds it with `state: "NY"`.
- `GET /bars/node/4030143560/menu` is `ready`; `GET /bars/node/1/menu` is 404.
- The API log shows no outbound Overpass request, and `grep -rn overpass api/src` is empty.

**Browser check**

Open http://localhost:3000/log signed in with a local test account.

- Override geolocation to 40.7477, -73.9869 and click "Use my location": real bars are listed, and the network tab shows only the local `POST /bars/nearby`.
- Type a Bay Area bar name: the row's second line ends in `city, CA`.
- Override to 37.3353, -121.8898 and pick Nomikai:
  - the "where" field reads exactly `Nomikai — San Jose`, with no state;
  - the menu chips show.
- Save that entry, then run `select location from entries order by logged_at desc limit 1` on the local database: it is `Nomikai — San Jose`.
- If the Playwright MCP is used, delete `.playwright-mcp/` and any screenshots afterwards, once confirmed untracked.

## Out of scope

- Bars outside the 50 states + DC, including US territories.
- Any request-time Overpass call, fetch log, fill queue, fallback server or scheduled refresh; the refresh is run by hand.
- PostGIS, pg_trgm, and proximity-ranked name search.
- Changing the text saved to `entries.location`, adding the state to it, or rewriting existing entries.
- Filling missing cities by reverse geocoding.
- A Geofabrik/osmium pipeline. It is the contingency only if Overpass cannot complete a state after repeated runs.
- A foreign key from `bar_menus` to `bars`, or deleting orphan menu rows.
- Storing a bar id on entries.
- Merging node and way duplicates of the same venue.
- Paid places APIs.

## Run notes and amendments

These override the steps above where they differ.

**Environment for this run**

- Step 1 is already done: the worktree is on `feat/us-bars`, cut from `origin/main`. Do not switch branches.
- Already running in this worktree, do not start duplicates and do not stop them: local Supabase (Docker, container `supabase_db_Nomikai`), the API in watch mode on port 3001 (`api/.env` points at `127.0.0.1:54322` / `127.0.0.1:54321`), and the web app on port 3000. The API restarts itself when files change.
- `.claude/plans/` is untracked and is not part of the change. Leave it alone.
- **Step 9 (hosted) is not part of this run. Do not run it.** Never run `supabase db push`, never pass `--hosted`, never use `SUPABASE_DB_URL`, and do not use the Supabase MCP tools (they act on the hosted project). Local database only.
- Do not commit, push or stash.

**Step 4, the long fetch**

- Run the load in the background and check on it; Overpass has been failing most requests.
- If all 51 states are not cached after about 60 minutes of trying, stop waiting: leave the cache files in place, finish steps 5 to 8, and report exactly which states are missing and which checks could not be run because the table is not loaded. Do not load partial data and do not invent results.

**Amendments from review**

- Step 3 retries: stop the whole fetch once 3 states in a row exhaust their retries, and fail fast on a DNS or connection error. Add a `--retries <n>` flag (default 10) so the "network off" verify does not take 35 minutes.
- Step 3 env: `fetch-bars.mjs` does not load dotenv today. Make the npm script `node --env-file=.env scripts/load-bars.mjs`.
- Step 7: after deleting the snapshot-backed cases, remove the imports `search.spec.ts` no longer uses (`nearbyBars`, `searchBars`, `NotFoundException` if unused) so `npm run lint:check` passes. The `Bar` literal needs `state` and `aliases`.
- Step 7: `bars.e2e.mjs` deletes ids `node/-1`..`node/-3` before inserting them, so a crashed earlier run does not break this one.
- Step 5: add a short comment that the exact-rank match on `array_to_string(aliases, ' ')` only works for single-alias bars.
- Step 8: the address block in `bar-picker.tsx` is one line lower than the plan says (title span L184, address L185-187). Use `git grep` for the final grep check, exclude `docs/feature/drink-lookup-agent-design.md` (add a one-line "superseded by the bars table" note at its top instead of rewriting it), and skip `.rederive/map.md` (untracked).
