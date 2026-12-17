# Nomikai battle-testing plan: use the app like real users would, on current main code on a second local stack, then fix what breaks

## Goal

When this is done, every feature of Nomikai as it exists on `origin/main` (including bingo and achievements) has been used locally the way real people would use it, including the clumsy, impatient and occasionally nosy ones: real browser journeys first, then the cases that could really happen behind them (two phones at once, double taps, odd text, midnight rollovers, someone poking at a friend's data). Every confirmed bug is fixed at its root cause where that needs no migration, re-verified, and written up in `docs/battle-test-findings.md` with severity, exact repro, expected vs actual, and evidence. The local data is back to its starting state, nothing is committed, the stack you already have running is untouched, and nothing outside localhost was contacted.

## Assumptions and open questions

Decided by the user on 2026-12-10: **find and fix**, and the point is testing the way an actual user would use the app and the cases that could really happen, not unit testing.

**Priority for whoever runs this.** Round 6 (the browser) is the main event and gets the most time. The script rounds exist to reach situations a browser session cannot reach reliably (true races, clock edges, another person's token). In every round, spend effort in proportion to how likely a real user is to hit the case; pure protocol exotica gets one quick probe each, not a matrix. Do not write unit tests.

**Where the work lives.** All code under test, all probe scripts and all fixes are in the other worktree, `/Users/jojo/personal/Nomikai/.claude/worktrees/optimistic-bell-0bc833` (branch `feat/drink-bingo`, tree equal to `origin/main`). Anyone reviewing the change reads `git -C <that path> status` and `git -C <that path> diff`, not the diff of the worktree this plan file sits in, which should contain only this plan and the report. No branch is switched or created in either worktree.

The remaining defaults are what the run does:

1. **Find and fix.** Confirmed bugs are fixed in Step 9, before cleanup, so each fix is re-verified with the probe or browser steps that found it.
2. **Which code is tested.** The stack running on :3000/:3001 is this worktree (`feat/us-bars`), which is 12 commits behind `origin/main`: no bingo, no achievements, and an older log form. Default: every round targets a **second stack** started from the existing `feat/drink-bingo` worktree (`.claude/worktrees/optimistic-bell-0bc833`, commit `294757a`, tree identical to `origin/main`, same 19 migrations, deps installed, env files already local).
   - API-B on port 3101, web-B on port 3100, same local Supabase.
   - The running stack is not restarted, stopped, or called with writes.
   - Alternative: test the running stack instead. Then bingo and achievements become "could not test" and the report says the code is 12 commits behind main.
   - This starts `nest start --watch` and `next dev` inside that other worktree (it writes `dist/` and `.next/` there). Fixes are left there as uncommitted changes on `feat/drink-bingo`; the user moves them to a branch of their choice.
3. **No Anthropic credit is spent.** API-B's `api/.env` has no `ANTHROPIC_API_KEY`, so `GET /bars/:type/:id/menu` on an uncached bar returns `{status:'none'}` before inserting anything. This is asserted in Step 1, not assumed.
4. **Bar menu rows are seed data too.** The same GET deletes a cached menu older than 30 days, or a pending one older than 1 day, before it checks for a key. So even on API-B, menu calls and bar picks are limited to bars whose row is `ready` and under 30 days old (computed in Step 1), plus uncached and unknown ids.
5. **What counts as seed data.** All 15 existing users are untouchable, including the leftover `alice_*`/`bob_*@test.local` and `sizingtest*`. The run deletes only users whose ids it created itself and recorded in `pool.json`, never by email pattern. There is no seed file, so damage would be permanent.
6. **No sign-in as a seed user.** Their passwords are unknown and must not be changed. All browser and write tests use throwaway users. Seed users are only targets of read attempts that should fail.
7. **Report location.** Default: `docs/battle-test-findings.md` in this worktree, untracked, not committed. Alternative: `.claude/plans/`.
8. **Corrections to the brief, confirmed from code:**
   - The leaderboard is weekly by default (`?window=month` is optional).
   - Notifications do not exist.
   - Night-out pages, blocks and achievements (`GET /profiles/:id/achievements`) exist and are in scope.
9. **Things that cannot be tested locally:**
   - A live month or week rollover of `now()`. It is simulated with backdated entries and read-only SQL.
   - Real camera capture (file upload only).
   - Hosted-only behaviour (Render proxy settings, SMTP, hosted OTP templates).
   - A real bar-menu lookup (no key on API-B, by design).
10. **Schema-level bugs are reported, not fixed.** For example missing length limits on `location` and `custom_drink_name`. Fixing them needs a migration, which is off limits.
11. **Your own tabs on :3000 are not affected by rate-limit tests.** The limiter is in memory per API process, so API-B has its own counters.

## Steps

**Shared setup for all scripts.** Probe scripts are plain `.mjs` files in `optimistic-bell-0bc833/api/test/battle/` (untracked, deleted in Step 9). They live under that `api/` so Node resolves `postgres` and `@supabase/supabase-js`. Each one:

- starts with the three-host localhost assertion from `api/test/audit.e2e.mjs:8-11`, and additionally asserts `API_URL` is exactly `http://localhost:3101`;
- copies `admin`, `api`, `check` from `api/test/e2e.mjs:15-73`, with `makeUser` changed to also return `password` (the original drops it);
- signs its pooled users in again at start through `/auth/v1/token?grant_type=password` (6 sign-ins per script; GoTrue allows 30 per 5 minutes; tokens last 1 hour);
- treats an unexpected 401 on a pooled user as "sign in again and retry", and a 429 outside Step 8 (from the API or from GoTrue's `/token`) as "wait and retry", never as a finding;
- prints method, path, status and body for every failed check (that output is the evidence);
- is run from that `api/` as `API_URL=http://localhost:3101 node --env-file=.env test/battle/<name>.mjs`.

One pool of six throwaway users is created once. `pool.json` holds `id`, `email`, `password` per user (local throwaway accounts; the file is untracked and deleted in Step 9). Onboarding is capped at 10 profiles per minute, and all scripts share API-B's per-IP counters, so writes are paced or seeded directly with postgres.js.

1. **Preflight, second stack, baseline**
   - What:
     - Print only the hostnames from both worktrees' `api/.env` and `web/.env.local`.
     - Record pids for the running stack: the `nest start --watch` parent (89374 at planning time), its child on :3001, and the web process on :3000.
     - Start API-B in the background from `optimistic-bell-0bc833/api`: `env -u ANTHROPIC_API_KEY -u ANTHROPIC_IDENTITY_TOKEN_FILE PORT=3101 WEB_ORIGIN=http://localhost:3100 npm run start:dev`.
     - Start web-B from `optimistic-bell-0bc833/web`: `npm run dev -- -p 3100` (its `.env.local` already points at `localhost:3101`).
     - Record the listener pids from `lsof -nP -iTCP:3101 -sTCP:LISTEN` and `:3100` plus their parent chain up to the `npm` process; that tree is the only thing the run may stop (killing only the `npm` pid can leave the listener up).
     - Read-only snapshot with postgres.js: row count per table (`auth.users`, profiles, entries, friendships, reactions, comments, blocks, saved_drinks, night_outs, bar_menus, bar_menu_items, bars, `storage.objects`) plus an md5 over the existing 15 users' rows (leaving out volatile columns such as `auth.users.last_sign_in_at` and `updated_at`, since the user may sign in on :3000 during the run) and over all `bar_menus` and `bar_menu_items` rows.
     - From `bar_menus (bar_id, status, fetched_at, created_at)`, write the list of **safe bar ids**: `status = 'ready'` and `fetched_at` under 30 days old.
     - Create the user pool; save one access token separately as `expiry-token.txt` with its issue time.
     - No-spend check: as a pooled user, `GET /bars/<type>/<id>/menu` on API-B for one bar that has no `bar_menus` row.
   - Files: `api/test/battle/snapshot.mjs`, `baseline.json`, `safe-bars.json`, `pool.json`, `expiry-token.txt` (all untracked, all under the `optimistic-bell-0bc833` worktree).
   - verify:
     - Every printed host is `localhost` or `127.0.0.1`; any other host stops the whole run.
     - `GET http://localhost:3101/bingo` without a token returns 401 (not 404), and `http://localhost:3100/login` loads.
     - The no-spend check returns `{status:'none'}` and the `bar_menus` count is unchanged. If it returns `pending`, stop API-B and stop the run.
     - Baseline counts are recorded (expected at planning time: 15 users, 15 profiles, 40 entries, 5 bar_menus, 66 bar_menu_items). Rows the user adds through :3000 during the run will show in the final count diff and are not damage; the report says so if it happens.
     - Wait 60 seconds after creating the pool before Step 2 (onboarding is limited to 10 per minute and `e2e.mjs` has no 429 retry).
     - The running stack's three pids are unchanged.

2. **Round 1: smoke check with the existing end-to-end suites**
   - What: a short check that stack B is sound before the real testing, using what already exists in the `optimistic-bell-0bc833` worktree, changing nothing. Unit tests, lint and type checks are not part of battle testing; they run once in Step 9, only to prove a fix broke nothing.
     - `api/`: `API=http://localhost:3101 npm run test:e2e` (this suite reads `API`, not `API_URL`, and defaults to 3001).
     - Then `audit.e2e.mjs`, `collection.e2e.mjs`, `bars.e2e.mjs` with `API_URL=http://localhost:3101 node --env-file=.env`, 60 seconds apart.
     - Before `bars.e2e.mjs`: read it and confirm every `/menu` call uses a safe, uncached or unknown id; otherwise skip that suite and say so.
     - Not run: `npm run build` in either package (it would overwrite `dist/` and `.next/` under the dev servers) and `npm run lint` in `api/` (it is `--fix`).
   - Files: none.
   - verify: all green. A red check is recorded as a finding, not fixed in passing. Also recorded: `e2e.mjs` has no localhost guard, and its `makeUser` comment promises a password it does not return.

3. **Round 2: authentication and cross-user access**
   - What:
     - Token probes on `/me` and one write: no header, empty bearer, garbage, `alg: none`, HS256 self-signed, payload `sub` swapped, one signature byte flipped.
     - A deleted throwaway user's token against every GET and `POST /me`.
     - A user with no profile yet against every endpoint.
     - IDOR matrix with A (owner), B (stranger), C (A's friend), D (blocked by A): B and D try to read, list, edit, delete, replace or clear the photo of, comment on and react to A's entries, and to read A's nights, stats, achievements, history and bingo-relevant data.
     - C tries owner-only writes on A's entries.
     - B tries to delete A's and C's comments; B tries to accept or delete the A–C friendship row; A tries to accept their own outgoing request.
     - Confirm no endpoint accepts a client-supplied photo path.
     - After unfriend and after block: A's rows leave C's feed, profile, night page, leaderboard and picks.
     - Read-only: a stranger cannot read any seed user's entries, stats or achievements.
     - Any sweep that fills in a bar id uses only ids from `safe-bars.json` or an unknown id.
   - Files: `api/test/battle/authz.mjs`.
   - verify:
     - Bad tokens always get 401.
     - Cross-user reads and writes get 403 or 404, and the row is unchanged when the owner re-reads it.
     - No response body contains another user's data.
     - No 5xx.
     - Recorded as observations, not failures: `GET /profiles/:username` returns `user_code` and `timezone` to anyone signed in, and a signed photo URL stays valid for 1 hour after unfriending.

4. **Round 3: input abuse**
   - What: a table-driven script over every body, query and path parameter.
     - Text fields (username, custom drink name, location, note, night name and location, comment body, saved drink name, friend username, `/bars?q=`, `/entries?q=`): empty, whitespace, at the limit, one over, ~90 KB, emoji and combining marks, right-to-left override, `<script>` and `<img onerror>`, `'; drop table`, `%` and `_`, NUL byte.
     - Typed fields:
       - rating `0, 4, -1, 2.5, "3", null, true, []`;
       - `drink_id` negative, huge, missing, string, plus both or neither of `drink_id` and custom name;
       - `logged_at` garbage, year 0001, year 9999, `infinity`, `-infinity`;
       - `timezone` junk;
       - `lat`/`lng` on `POST /bars/nearby` as strings and out of range.
     - Shapes:
       - no body, `null`, `[]`, `"str"`, `42`, wrong content type;
       - body over 100 KB;
       - bracketed query keys (`?user_id[]=`, `?before_id[a]=b`);
       - `GET /entries` with no `user_id`;
       - bad and uppercase UUIDs in every `:id`;
       - `limit`/`offset` of `-1`, `101`, `1e9`, `abc`.
     - Uploads to `/entries/:id/photo` and `/me/avatar`: PNG named `.jpg`, text with `image/jpeg` type, zero bytes, 5 MB + 1 byte, wrong field name, two files, valid JPEG with trailing HTML.
     - `/bars/:type/:id/menu`: only safe ids, uncached ids and unknown ids (404), plus junk `type` values.
     - Hostile entries that are accepted stay in place for Step 7 to render.
   - Files: `api/test/battle/input.mjs`.
   - verify: every response is 2xx or a 4xx with a short message containing no SQL or bound values; any 5xx is a finding; `bar_menus` and `bar_menu_items` md5 unchanged. Named suspects, each confirmed or disproved:
     - NUL byte (SQLSTATE 22021 is unmapped in `pg-error.filter.ts`).
     - Missing body on `POST /me`, `PATCH /me`, `POST /friendships`, `POST /blocks`, `POST /entries`, `PATCH /entries/:id`.
     - `GET /entries` without `user_id`.
     - Body over 100 KB returning 500 instead of 413.
     - `logged_at: infinity` accepted.
     - 90 KB `location` or `custom_drink_name` accepted and served to friends.

5. **Round 4: state and concurrency**
   - What: each race is `Promise.all` of 5–10 identical or opposing requests, then a re-read.
     - Same `POST /entries` with the same client `id` 5 times, and with the same `new_night_out.id`.
     - Same friend request 5 times.
     - A requests B while B requests A.
     - Accept twice; accept racing cancel; accept racing block.
     - PUT reaction 10 times, then PUT and DELETE interleaved.
     - Owner deletes an entry while a friend comments and reacts.
     - Two photo uploads to one entry at once; upload racing entry delete.
     - Comment racing unfriend or block.
     - `PUT /collection/saved` with the same name 5 times.
   - Files: `api/test/battle/races.mjs`.
   - verify:
     - No 5xx. The double-accept race is the one path to the unmapped `P0001` trigger error.
     - Exactly one row wherever uniqueness is intended.
     - Reaction count is 0 or 1 and matches `reacted_by_me`.
     - No orphan comments or reactions for a deleted entry.
     - The user's storage folder holds one object for a live entry and none for a deleted one.

6. **Round 5: time, boundaries, empty states, bingo**
   - What:
     - A brand-new onboarded user with no friends and no drinks calls every GET, including `/bingo` and `/profiles/:id/achievements`.
     - Window edges: read `period_start` from `/recap` and `/recap?period=year`; insert entries directly at start minus 1 second, start, and start plus 1 second for week, month and year. Check `/recap`, `/leaderboard`, `/leaderboard?window=month`, `/profiles/:id/stats` and `/bingo` treat each one consistently.
     - Timezones: repeat with the user in `Pacific/Kiritimati` and `Pacific/Pago_Pago`; put two friends in different zones on one board.
     - Rollover and DST without touching the clock: a read-only `select` of the same window expression with a literal instant in place of `now()`, at 03:59 and 04:00 local on the 1st, on a Monday, on Jan 1, and around 2026-03-08 and 2026-11-01 in `America/Los_Angeles`. Add backdated entries across those two DST nights and check `nights_out`.
     - Pagination:
       - walk the feed cursor to the end with 20 entries in the same minute;
       - `/entries` offset past the end;
       - `limit=100` and `101`;
       - comments past 200.
     - Bingo:
       - the card has 16 unique catalog squares, is stable across calls, and differs per user;
       - a square is marked by `drink_id` and by a custom name with odd spacing and case;
       - a square is not marked by a friend's log or by an entry 1 second before month start;
       - full card: insert all 16 directly, then `GET /bingo` shows 16 marked;
       - a timezone change mid-month keeps the card;
       - rollover: `pickCard` for `2026-12` vs `2027-01` differs (imported from `api/dist/bingo.js`, the CommonJS output that exists while API-B runs in watch mode; a `.mjs` script cannot import the `.ts` source on Node 20), and the month expression flips at the simulated 04:00 instant.
     - Achievements: counts for a new user are zero or locked, and move after the entries inserted above.
   - Files: `api/test/battle/time.mjs`, `api/test/battle/bingo.mjs`.
   - verify:
     - Empty states are 200 with empty arrays, zeros or null.
     - Counts at every edge equal a hand-computed expectation written in the script.
     - The cursor walk returns each row exactly once.
     - The full bingo card reports 16 of 16.
     - No 5xx.
     - The live rollover is recorded as "simulated only".

7. **Round 6: browser click-through**
   - What: the main round. Drive `http://localhost:3100` only (never :3000) at 375×812 and 1280×800 with console and network watched.
     - Use the Playwright MCP's own isolated browser profile, never Claude in Chrome, the built-in Browser pane or the user's browser: cookies are not scoped by port, so signing in, signing out or "Delete account" on :3100 in a shared profile would replace or end the user's session on :3000.
     - Play it as people, not as a checklist. Suggested cast: a first-timer who signs up and logs their first drink; a regular on a night out logging several drinks with photos from a phone-sized screen; two friends in two browser contexts at the same time (one sends a request, the other accepts, they react and comment on each other's drinks and each sees the other's change after a refresh); someone impatient who double-taps, hits back, refreshes mid-save and opens the app in two tabs; someone on a bad connection (throttle or go offline mid-submit, then retry); someone who falls out with a friend (unfriend, block) and checks what each side still sees. Sign in through the login page's password form with pooled users' email and password from `pool.json`, plus one fresh email through the OTP flow with the code read from Mailpit at `http://127.0.0.1:54324`. The OTP user's id is appended to `pool.json` for cleanup.
     - Bar rules: geolocation permission denied and "near me" never pressed; bar search is exercised by typing and reading results; a bar is **picked** only if its id is in `safe-bars.json` (this also tests picking a drink from a cached menu). If the list is empty, bar picking moves to "could not test".
     - Flows:
       - onboarding;
       - log a drink (catalog, custom, bar search as above, file photo, rating 1–3, new night out);
       - edit, delete;
       - feed with reactions and comments;
       - friends (by username, invite link `/add/<code>`, accept, unfriend, block, unblock);
       - profile, achievements and history search;
       - collection (save, tried, passport, friend picks, bingo at 0, one line, full card using the Step 6 user);
       - board (week, month);
       - recap, year recap and `/recap/image`;
       - night page;
       - sign out.
     - Things real people type: emoji, very long notes, names with apostrophes and accents, a pasted paragraph, leading and trailing spaces, an 8 MB phone photo and a non-photo file picked by mistake.
     - Hostile strings from Step 4 viewed in feed, profile, comments, night page and recap image.
     - Error paths:
       - double-click submit;
       - back after save;
       - a 403 profile;
       - a 404 entry;
       - a cleared auth cookie mid-page;
       - `/u/JoDaa` (mixed case).
     - "Delete account" is clicked only as a throwaway user.
   - Files: none kept. `.playwright-mcp/` and any screenshots are deleted afterwards, after `git status` shows them untracked.
   - verify:
     - No uncaught console errors.
     - No failed requests other than the deliberate ones, and every API request in the network log goes to `localhost:3101` or `127.0.0.1:54321`.
     - No horizontal scroll at 375 px (`document.documentElement.scrollWidth <= 375`).
     - Script text never executes: no dialog, and the tag is visible as text.
     - Every failure shows a readable message.
     - `bar_menus` and `bar_menu_items` counts and md5 are unchanged after the round.

8. **Round 7: rate limiting (last, because it fills API-B's counters)**
   - What:
     - For each limited route, send limit + 5 requests in one burst and record where 429 starts. Limits in code: entries writes 30, photo 20, comments 15 (delete 30), reactions 60, friend request 15, other friendship writes 30, blocks 30, `/me` writes 10, avatar 20, saved drinks 30, global 300. Counters are per route handler and IP, so the 300 limit is tested with 305 requests to one otherwise-unlimited GET. `DELETE /me` counts as a `/me` write: burst it only with a dedicated disposable user.
     - Confirm reads still work while one write route is limited.
     - Confirm web-B shows "Slow down a moment, then try again."
     - Send `X-Forwarded-For` with a fake address and confirm the counter does not change.
     - Wait 60 seconds and confirm recovery.
     - Replay a realistic night: 12 drinks with photos, 20 reactions, 10 comments over 5 minutes.
     - Replay `expiry-token.txt` if at least 61 minutes have passed since it was issued; otherwise record "expired token: not reached".
   - Files: `api/test/battle/ratelimit.mjs`.
   - verify:
     - 429 starts within one request of the limit in code.
     - Never a 5xx.
     - The realistic night gets zero 429s.
     - The spoofed header has no effect.
     - Requests succeed again after 60 seconds.
     - The hour-old token gets 401.

9. **Fix confirmed bugs (before cleanup, while stack B and the probes still exist)**
   - What:
     - Stay on the branch that is checked out in `optimistic-bell-0bc833`; create or switch no branch.
     - One root-cause fix per confirmed bug, smallest diff, in the shared place. For example, map one more SQLSTATE or the body-parser error in `api/src/pg-error.filter.ts` rather than a guard per handler. Missing-body crashes get `body ?? {}` at the handlers the probe proved broken, as `comments.controller.ts` already does. Check every caller of anything changed.
     - Web bugs found in the browser round are fixed the same way, in `web/`.
     - No migrations: bugs that need a constraint stay in the report with the proposed migration. Nothing is committed.
     - A finding that is a design decision rather than a bug (see Out of scope) is reported, not changed.
   - Files: only those a confirmed finding points at, most likely `api/src/pg-error.filter.ts`, `api/src/entries.controller.ts`, `api/src/profiles.controller.ts`, `api/src/friendships.controller.ts`, `api/src/blocks.controller.ts`, and whichever `web/` component a browser finding names; possibly a guard line in `api/test/e2e.mjs`.
   - verify:
     - The probe or the exact browser steps that failed now pass when rerun with a fresh throwaway user (API-B reloads on save; its child pid changes, which is expected).
     - From `optimistic-bell-0bc833`: `npm run test`, `npm run lint:check` and `npx tsc --noEmit -p tsconfig.build.json` in `api/`; `npm run lint` and `npm run test` in `web/`; and `API=http://localhost:3101 npm run test:e2e` are green. Do not run `npm run build` in either package while API-B or web-B is up, and never `npm run lint` in `api/` (it is `--fix`).
     - Each finding is marked "fixed, re-verified", "reported only (needs migration)" or "reported only (design decision)".

10. **Cleanup and report**
   - What:
     - Empty each pooled user's storage folder.
     - Delete each user in `pool.json` by id through the local GoTrue admin endpoint (rows cascade). A 404 on delete counts as success: the "Delete account" browser user and any `DELETE /me` user are already gone.
     - Stop API-B and web-B by the process tree recorded in Step 1, and nothing else.
     - Rerun the Step 1 snapshot and diff it against `baseline.json`.
     - Remove `api/test/battle/`, `.playwright-mcp/` and screenshots, after `git status` shows them untracked.
     - Write the report.
   - Files: `docs/battle-test-findings.md` in the worktree this plan sits in (new, untracked). In `optimistic-bell-0bc833`, only the fixes from Step 9 remain.
     - Header: code under test is commit `294757a` (tree equal to `origin/main`), run on ports 3100/3101; fixes are uncommitted in `optimistic-bell-0bc833`.
     - Sections: confirmed bugs (with fix status and the files changed), candidates disproved, tested and found solid, could not test, cleanup proof (before and after counts).
     - Each bug has severity, exact repro (click steps first, curl where there is no UI path), expected vs actual, and the request/response or console output.
     - Severity: S1 cross-user data access or data loss; S2 any 5xx or a broken main flow; S3 wrong numbers or a confusing error; S4 cosmetic.
   - verify:
     - The snapshot diff is empty apart from rows the user made through :3000: same counts, same md5 for the original 15 users' rows, same `bar_menus`, `bar_menu_items` and `bars`.
     - No user id from `pool.json` remains in `auth.users`.
     - Nothing listens on 3100 or 3101.
     - The running stack's :3001 and :3000 listener pids are the same as in Step 1.
     - `git status` shows only this plan and the report in this worktree, and in `optimistic-bell-0bc833` only the Step 9 fixes plus what was there before (`.claude/plans/drink-bingo.md`).

## Test plan

- **Smoke check (Step 2), from `optimistic-bell-0bc833/api`:**
  - `API=http://localhost:3101 npm run test:e2e`
  - `API_URL=http://localhost:3101 node --env-file=.env test/audit.e2e.mjs` (same for `collection.e2e.mjs`, `bars.e2e.mjs`)
- **Rounds (Steps 3–8), from the same `api/`:** `API_URL=http://localhost:3101 node --env-file=.env test/battle/<authz|input|races|time|bingo|ratelimit>.mjs`.
- **Real end-to-end check:** the Step 7 browser session against `http://localhost:3100` at both widths, with console and network logs read after each flow, including the OTP sign-in through Mailpit, the full bingo card, and the hostile strings rendered in the feed.
- **Proof the run was safe:** the hostname print and no-spend check in Step 1, and in Step 9 the snapshot diff, the pid comparison and `git status` in both worktrees.
- **Order matters:** smoke check first, rate limiting last, 60-second gaps between write-heavy scripts.
- **Checking the finished run (for a verifier coming after Step 10).** Stack B is stopped and the probes are gone by then. Read the report and `git -C /Users/jojo/personal/Nomikai/.claude/worktrees/optimistic-bell-0bc833 diff`. Run the unit, lint and type commands from Step 9, and `npm run build` in that worktree's `api/` and `web/` (safe now that nothing is serving from them). Then start API-B and web-B again exactly as in Step 1, create your own throwaway users, replay the repro steps of every finding marked "fixed" (browser steps in an isolated Playwright profile on :3100) and confirm the bug is gone, spot-check two main flows, then delete your users, stop only the processes you started and confirm the Step 10 checks still hold. Never touch :3000/:3001, never sign in as an existing user, never contact anything but localhost.

## Out of scope

- Anything hosted: Supabase project `zcnjovwozgsxowijebgw`, Render, production, and anything run from the main checkout (its env files point at hosted).
- Schema migrations, `supabase db reset`, `drizzle-kit push`, commits, pushes, PRs, creating or switching branches.
- Restarting, stopping or writing through the stack already running on :3000/:3001.
- Any bar-menu lookup that calls the model, pressing "near me", and menu calls on bars with stale or pending rows.
- Writing unit tests, building a test framework or a permanent suite; the probe scripts are deleted at the end.
- Signing in as, or changing, any existing local user.
- Load or performance testing beyond noting slow responses (for example an uncapped `/bars?q=`).
- Notifications (not built) and real camera capture.
- Design decisions the run will surface but not change: profile lookups exposing `user_code` and `timezone`, `comment_count` including comments hidden by a block, and the shared per-IP rate-limit bucket.
