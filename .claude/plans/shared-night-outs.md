# Shared night outs: on the existing night page

Requirements: `docs/feature/shared-night-outs.md`. If the two disagree, stop and ask.

## Goal
A host starts a night and invites friends. It is live at once and closes by itself 8 hours later. Each friend can accept, decline or leave. Everyone in the night sees one live timeline and a combined tally of that night's drinks, and can react and comment, even when they are not friends with each other. Nobody gains access to anything outside that night, and personal stats, feed and leaderboard stay per person.

**Opinion on "its own post spot":** yes to a spot, no to a new kind of post. The night page `/nights/[id]` becomes the spot. Drinks already carry a photo, note, rating, reactions and comments. A second post type would need its own feed, comments, moderation and empty states for little gain.

## Assumptions and open questions
Each is a default chosen for you; the alternative follows. The user confirmed 1 to 6 and 14 on 2026-12-17, with two changes: declining is not final (3), and no scheduling (14).

1. **No text-only posts.** Everything in a night is a logged drink. *Alternative: a separate post type, as its own later feature.*
2. **Only the host invites, and only their own accepted friends.** *Alternative: any joined member may invite.*
3. **Declining is not final** (status `declined`). It hides the invite from the home page, and the person can still open the night and join while they are the host's friend and it isn't closed. They reach it through the night name on the host's drinks. Someone the host removed or whose invite was withdrawn (`removed`) can't rejoin alone, but the host can invite them again. Someone who left can rejoin on the same terms as a declined person. The host sees "Not coming" for `declined`.
4. **Leaving means "I went home".**
   - Their drinks stay, and they can't log more.
   - They can still open the night, react and comment, including on drinks logged after they left.
   - They can take a drink off the night by editing it, but can't put it back.
   - *Alternative: lose access on leaving.*
5. **Removing someone also takes their drinks off the night.** The drinks stay in that person's own history, ungrouped. This gives the host a way to clear an unwanted photo and leaves no dead link. *Alternative: their drinks stay in the tally.*
6. **The host can't leave, only end the night.** Ending keeps everything. Once the night is closed the host can delete it (two taps), which wipes the night and every drink logged to it, for everyone. Deleting the host's account still leaves other people's drinks alive, ungrouped. *Alternative: no delete, which leaves mistaken lobbies around forever.*
7. **Friends of the host who aren't in the night** keep access, as today. They see drinks by people who are their own friends, and no member list.
8. **Invited people** see the night name, place, host and who is in.
   - Every invitee is the host's friend, so the API gives them the same rows as item 7 and nothing more. The page shows no drinks until they answer.
   - If the friendship ends, the invite stops working.
9. **Blocks are checked when reading; nothing is rewritten.**
   - Two blocked members don't see each other's drinks, comments or names in the night.
   - If the block is with the host, the other person loses the night completely. Their own drink may then link to a "Could not load" page.
   - Anonymous reaction and comment *counts* can still include a blocked person. That limit already exists everywhere in the app.
10. **A night's name appears on a guest's drinks** in that guest's feed and profile, so the guest's friends see it. They don't see the host's name, and can't open the night unless they are also the host's friend. *Alternative: hide the name on non-host rows.*
11. **Invites show on the home page only**, with no push. "Night in" needs nothing extra, because the name is free text.
12. **One hosted database serves everything.** The repo notes and the ship-2 skill disagree about staging, so this is the safe assumption. The migration must be pushed **before** the new API deploys; the reverse order returns 500s. Old code keeps working after the migration.
13. **`api/test/e2e.mjs` is left as it is.** It is the only e2e suite that will run against the hosted project, and `CLAUDE.md` documents that use. Builders are protected by the rule at the top of Steps instead. *Alternative: add the localhost check the other three suites already have. That is safer, but ends hosted e2e runs and needs a `CLAUDE.md` edit, so it is your call.*
14. **Timing.** A night starts when it is created; scheduling ahead is out of this version. 8 hours fixed, no extending or reopening, late drinks accepted for 8 hours after closing.
15. **Nights with nobody in `night_out_members` have no clock**, so a solo night made from the log form keeps working exactly as today, including adding to last weekend's night.

### Timing rules (one SQL definition, shared by every endpoint)
- `night_outs.started_at` is the start time, set to `now()` on create as today. New nullable `night_outs.ended_at` is set only when the host ends early.
- `closes_at = coalesce(ended_at, started_at + interval '8 hours')`
- `phase`: `live` if `now() < closes_at`; else `closed`.
- `can_log` (host or joined only): `now() < closes_at + interval '8 hours'` or the night has no member rows.
- Always the database's `now()`, never a time sent by the client and never the drink's `logged_at`. No cron and no stored phase.
- Old code never writes an `ended_at`, so it is unaffected.

### Main technical decision: a simple foreign key, with the host not in the members table
`entries.night_out_id` will reference `night_outs(id)` directly.

| | Point at `night_out_members` | Point at `night_outs(id)` (chosen) |
|---|---|---|
| What Postgres proves | A row exists, including for invited, left and removed people | The night exists |
| API "joined" check needed | Yes | Yes |
| Migration | Trigger, backfill of existing nights, hand-edited `SET NULL (column)` | None of those |
| Old production code | Breaks without the trigger | Works unchanged |

**Cost of the choice:** between the migration and the new API going live, old code would accept a drink aimed at someone else's night id. It exposes only the sender's own drink, and the old page doesn't show it. The ship notes include a check for this.

## Steps

### Safety rule for every step: local only
`api/.env`, `web/.env.local` and both `.claude/launch.json` entries point at the **hosted** project. The API, `e2e.mjs` and Next.js all fall back to those files when a variable is missing. Agent shells forget exported variables between commands, so one setup command at the start protects nothing.

**Every command that starts the API, runs an e2e suite or fixture script, or builds or starts the web app must begin with this, in the same Bash call, background starts included:**

```bash
source /private/tmp/claude-501/s/549019510423/scratchpad/local-env.sh && ...
```

Step 1 creates that file. It stops the command if the local stack is down, a target is not local, or a key is empty. If the file is missing, `source` fails and nothing after `&&` runs.

Forbidden for all agents:
- A bare `node dist/main.js`, `node test/*.mjs`, `npm run test:e2e`, `npm run start*`, or web `npm run dev`, `build` or `start`.
- Starting servers from `.claude/launch.json` (including the Browser pane's `preview_start` by name).
- `npm run bars:load`, `supabase db push`, `supabase db reset`, any `--linked` or `--db-url` flag, and every Supabase MCP tool, because those act on the hosted project or wipe the shared local one.

Lint, unit tests, `nest build`, `tsc` and `db:generate` connect to nothing and need no prefix.

**Order:** steps 1 and 2 run alone, in that order. Then one agent does steps 3–5 (API) while others do 6–8 (web) against the contract below. Only the API agent builds `api/dist` or uses port 3101 until the final browser check. Step 9 comes last. Only one agent at a time runs `npm run build` in `web/`, because they share `.next`.

**API contract**

| Endpoint | Who | Result |
|---|---|---|
| `POST /night-outs` `{name, location}` | anyone signed in | `{id}`. `started_at` is always `now()` |
| `GET /night-outs?since=` | me | `[{id, name, started_at, closes_at, phase, can_log}]`, own and joined |
| `POST /night-outs/:id/end` | host, live only | `{ended_at}`; 409 otherwise |
| `DELETE /night-outs/:id` | host | `{deleted: true}` |
| `GET /night-outs/invites` | me | `[{id, name, location, started_at, host_username}]`, status `invited` only, without closed nights |
| `POST /night-outs/:id/members` `{user_id}` | host | `{status: 'invited'}`; only a `removed` row can be asked again; 409 for any other existing row, or if closed |
| `DELETE /night-outs/:id/members/:userId` | host | `{status: 'removed'}` |
| `POST /night-outs/:id/join` | invited, declined or left, not closed | `{status: 'joined'}`; 409 if closed |
| `POST /night-outs/:id/leave` | joined → `left`; invited → `declined` | `{status}` |
| `GET /night-outs/:id` | see step 3 | existing fields plus `closes_at`, `phase`, `can_log`, `role`, `host: {username, avatar_src}`, `members: [{user_id, username, avatar_src, status}]` |

`role` is `host`, `joined`, `left`, `invited`, `declined` or `friend`. `declined` gets the same rows as `invited`. `members` never includes the host.

1. **Local stack and the safety script.**
   - Start Docker with `open -a Docker`, and wait until `docker info` succeeds. Then run `cd /Users/jojo/personal/Nomikai && supabase start`.
   - Create `/private/tmp/claude-501/s/549019510423/scratchpad/local-env.sh` (not in the repo) with exactly this:

   ```bash
   vars="$(supabase status --workdir /Users/jojo/personal/Nomikai -o env 2>/dev/null)" || { echo "local Supabase is not running" >&2; return 1; }
   set -a
   eval "$vars"
   DATABASE_URL="$DB_URL"
   SUPABASE_URL="$API_URL"
   SUPABASE_SECRET_KEY="$SECRET_KEY"
   NEXT_PUBLIC_SUPABASE_URL="$API_URL"
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$PUBLISHABLE_KEY"
   API=http://localhost:3101
   API_URL=$API
   NEXT_PUBLIC_API_URL=$API
   PORT=3101
   WEB_ORIGIN=http://localhost:3100
   ANTHROPIC_API_KEY=
   set +a
   node -e '
   for (const k of ["DATABASE_URL", "SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "API", "API_URL", "NEXT_PUBLIC_API_URL"])
     if (!["localhost", "127.0.0.1"].includes(new URL(process.env[k]).hostname)) throw new Error(k + " is not local");
   for (const k of ["SUPABASE_SECRET_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"])
     if (!process.env[k]) throw new Error(k + " is empty");
   ' || return 1
   ```

   - The order matters: `API_URL` starts as Supabase's URL and is reused for our API only after it has been copied.
   - `ANTHROPIC_API_KEY` is blank so tests can't make paid calls with the real key.
   - This script was tried in zsh and bash against a stand-in `supabase` command. It stopped the command in all four bad cases (stack down, hosted database URL, missing values, missing key), and its values won over both env files.
   - **verify:** `source <that path> && cd /Users/jojo/personal/Nomikai/api && node -e 'require("dotenv/config"); console.log(new URL(process.env.DATABASE_URL).host, process.env.SUPABASE_URL)'` prints only `127.0.0.1` addresses, even though `api/.env` was loaded.

2. **Schema and migration.**
   - **Table:** add `nightOutMembers` with `night_out_id` (FK to nights, cascade), `user_id` (FK to profiles, cascade), `status` text default `'invited'`, and `created_at`.
   - **Constraints:** primary key `(night_out_id, user_id)`; check `status in ('invited','joined','left','declined','removed')`; index on `user_id`; RLS on with no policies.
   - **Nights:** add nullable `ended_at timestamptz`.
   - **Entries:** replace the composite FK with a single-column FK, `on delete set null`. Add an index on `entries.night_out_id`. Drop `night_outs_id_user_id_key`, which only served the old FK.
   - **Migration file:** run `npm run db:generate`, then copy the output and hand-check it:
     - Put the old FK drop and new FK add in **one** `ALTER TABLE` statement.
     - Drop the unique key after that.
     - End with `revoke all on public.night_out_members from anon, authenticated;`.
   - Files: `api/src/db/schema.ts`, `api/drizzle/0008_*` plus meta, `supabase/migrations/20261216120000_night_out_members.sql`.
   - **verify:** apply with `supabase migration up --local`. Before any controller is edited, build the current API, then start it and run all four existing e2e suites with the commands in the test plan. They must pass, which proves old code survives. `npm run db:generate` again must report no changes.

3. **Visibility helpers and night endpoints.**
   - In `visibility.ts`, leave `assertCanSee` unchanged, since it protects profiles and history. Add:
     - `notBlocked(viewerId, column)`: the SQL fragment now inline in `comments.controller.ts`; reuse it there.
     - `friendOrSelf(viewerId, column)`: a SQL fragment.
     - `nightFor(db, viewerId, nightId)`: loads the night, host and viewer's `role`. A missing night is 404. No role, or a block with the host, is 403. `invited` and `declined` count only while still friends with the host.
     - `assertCanSeeEntry(db, viewerId, entryId)`: 404 if missing. Pass if friends with the author; otherwise pass only if the viewer is `host`/`joined`/`left` in that entry's night and the pair is not blocked. Get that role through `nightFor` (or repeat its host-block check), never by reading `night_out_members` directly; otherwise a member in a block pair with the host loses the night but can still react and comment by entry id. Returns the owner id.
   - In `night-outs.controller.ts`, build the contract:
     - Declare `invites` before `:id`.
     - `GET /night-outs` returns own plus `joined` nights, and skips nights whose host is in a block pair with me.
     - `:id/entries` returns all authors minus blocked for `host`/`joined`/`left`; otherwise only `friendOrSelf` authors.
     - `members`: the host sees every status; `joined`/`left`/`invited`/`declined` see only joined and left people; `friend` gets `[]`. Always omit people in a block pair with the viewer.
     - Transitions are an `UPDATE` with the old status in the `WHERE`, and 404 when no row changes. Join also needs current friendship with the host.
     - Reject the host inviting themselves with a 400. Compare lowercase ids, because `isFriendsWith` returns true for self.
     - Put the timing rules above in one exported SQL helper and use it in `nightFor`, the lists, `assertCanLogTo` and the phase-limited updates. Phase limits go in the `WHERE` of the write itself, so a night closing mid-request can't slip through.
     - Inviting is `insert ... on conflict do update set status = 'invited' where status = 'removed'`; no row returned is the 409.
     - Remove runs in one transaction: set the member to `removed`, **then** null `night_out_id` on their entries for that night.
     - Add `@Throttle` to the writes (30/min).
   - Watch out: Drizzle drops table names from columns inside `sql` in the *select list* of a query with no joins, which breaks correlated subqueries. Keep a join in `nightFor`.
   - Files: `api/src/visibility.ts`, `api/src/night-outs.controller.ts`.
   - **verify:** the role matrix in step 5 passes for nights, entries and members.

4. **Logging, reactions and comments.**
   - In `entries.controller.ts`, add `assertCanLogTo(tx, userId, nightId)`. It selects the member row `FOR SHARE`, then requires role `host` or `joined`, else 403 "You are not in this night out." Then requires `can_log`, else 403 "This night out is closed."
   - Call it on the id **returned by** `resolveNightOut`, in both POST and PATCH. `new_night_out.id` can carry someone else's night.
   - In PATCH, first select the stored entry `FOR UPDATE`, scoped by `user_id` so someone else's entry is still 404, and skip the check when the night is unchanged, null or undefined. POST skips it too when there is no night. Otherwise someone who left couldn't fix a typo. The two locks also stop a removed person's drink slipping back in.
   - In `reactions.controller.ts` and `comments.controller.ts`, replace the entry lookup plus `assertCanSee` with `assertCanSeeEntry`.
   - **verify:** a left member edits their old note (200), logs a new drink (403), and tries `new_night_out: {id: <that night>}` (403). Existing `e2e.mjs` still passes.

5. **API e2e suite.**
   - New `api/test/night-outs.e2e.mjs`, modelled on `audit.e2e.mjs`: no `dotenv` import, the same localhost check before anything else, direct `db`, cleanup in `finally`. Insert profiles and accepted friendships (with `accepted_at`) by SQL to stay under the rate limits.
   - Cast: host; A and B (joined, not friends with each other); I (invited, declines, later joins); R (removed); X (joined, blocked with A); F (host's and A's friend, not in the night); O (outsider).
   - For each person, check the night, member list, entry authors, reaction, comment read and write, POST entry, and PATCH into the night.
   - Also check:
     - A gets 403 on B's `/entries?user_id=`, `/stats` and `/achievements`, and B's drinks are not in A's feed.
     - Double invite is 409; a non-friend, a non-host inviter and self-invite are refused.
     - Timing, by updating `started_at`/`ended_at` in SQL rather than waiting: live allows all; closed within 8 hours refuses join and invite but accepts a late drink; after that a drink is 403. A host's solo night from 5 days ago still accepts one. A closed shared night does not.
     - A `started_at` sent in the POST body is ignored. End works once, host only.
     - A removed person can be invited again; a declined one is 409.
     - A removed person can't join by themselves; a declined or left person can join, but not after unfriending or once closed. A declined invite is gone from `/night-outs/invites`.
     - A block with the host cuts access and logging, and also reacting to and reading comments on another member's entry by id (403).
     - Removal ungroups the drinks.
     - The old-code path in raw SQL (night, then entry) works.
     - Deleting a live night is refused. Deleting a closed night removes its drinks. Deleting a member's or the host's account leaves other people's drinks alive and ungrouped.
     - A removal racing a POST or PATCH never leaves the removed person's drink in the night.
   - Add `night_out_members` to the grants check in `audit.e2e.mjs`. Add the suite to `.github/workflows/ci.yml`, after `sleep 61` so the per-IP limits reset. CI already builds its own local variables in one shell, so it doesn't need the script.
   - **verify:** the suite passes. Then temporarily loosen `assertCanLogTo` and the `notBlocked` filter one at a time, rebuild and restart the API, and confirm it fails each time. Do the same with the `can_log` check.

6. **Start a night and see invites.**
   - New `web/app/nights/new/page.tsx`: name (max 80) and optional place. Then go to the new night page.
   - New client component `web/app/nights-strip.tsx`, placed in `web/app/page.tsx` at the top of the timeline section, **outside** `Feed`, which returns early when empty. It shows on phones and desktop:
     - A "Start a night out" row, styled like the "My collection" row.
     - One row per invite ("@host invited you · Name"), linking to the night page. Accept and Decline live only there. Refetch every 30 s.
     - One row per night I host or joined that is live or still taking late drinks, from `since` = 24 hours ago, showing "Live until 4:00 AM" or "Closed". A closed night shows only while `can_log`. Use query key `["night-outs", "tonight"]`, so it doesn't clash with the log form's key.
   - **verify:** in the final browser check, a new user with an empty feed sees the row and an invite at 375px.

7. **The night page**, `web/app/nights/[id]/page.tsx`.
   - **Phase line** under the name: "Live until 4:00 AM" or "Closed", in the viewer's own timezone. `phase` and `can_log` come from the API; the page never works them out from the phone's clock.
   - **Host, while live:** "End night" (tap again).
   - **Tally and people:** `StatCards` (drinks, different drinks, people drinking), computed from the returned rows. Then the host and members, each with their drink count and "Invited", "Left", "Removed" (host only, with "Invite again") or "Not coming".
   - **Timeline:** `EntryCard` with `showAuthor`.
   - **Host:** invite list from `["friendships"]` minus people already in `members`, hidden once closed; Remove and Delete night, both using the existing "tap again" pattern.
   - **Invited:** Accept and Decline, no drinks shown. **Declined:** "Join after all", no drinks shown.
   - **Joined:** Leave (tap again). **Left:** Rejoin. None of these buttons show once closed.
   - **When `can_log`:** "Log a drink here", or "Add a drink you forgot" once closed → `/log?night=<id>`.
   - **Polling:** `refetchInterval: 15_000` on the night and its entries, off once `phase` is `closed`. Show the error page on a 403 or 404, or when there is no data; a single failed poll must not blank the page.
   - **Photos:** every response signs new URLs, which would reload each photo on every poll. Keep the first URL per path (the part before `?`) in a ref for 45 minutes, and apply it to photos and avatars inside the two `queryFn`s, not while rendering (the React hooks lint rules reject refs and `Date.now()` in render). Signed URLs last an hour, so "Retry photo" still works.
   - Treat `members` and `role` as optional, because web and API deploy separately.
   - Use only existing classes from `ui/styles.ts` and `docs/sizing.md`. Read the bundled Next docs first (`web/AGENTS.md`).
   - **verify:** new `web/test/night-page.test.tsx`: buttons per role and phase, the tally, and an unchanged photo `src` when a refetch returns the same path with a new token.

8. **Log form**, `web/app/log/page.tsx`.
   - Read `?night=`, add it to the form's `key`, and seed `nightSel`. Enable the nights query when it is set.
   - The picker lists only nights with `can_log`.
   - Extend the existing fallback option so a night missing from the list still shows (label "This night out").
   - Show "Logging to <night>" above the drink field. On phones the picker is on step 3, so it would otherwise be invisible.
   - "Log another" keeps the night. "Done" returns to the night page. "Edit details" drops `?night=`, so "Done" after an edit goes home; that is accepted.
   - **verify:** extend `web/test/log-search.test.tsx`: the POST body carries the night id, and still does after "Log another". Without `?night=`, behaviour is unchanged.

9. **Docs.** Set the status in `docs/feature/shared-night-outs.md`. In `docs/FEATURE_MAP.md`, update the "Night outs" row, mark item 7 as built, fix the suggested order and change the date.
   - **verify:** `git status --short` lists only files named in this plan.

## Test plan
The safety rule at the top of Steps applies to every command here. Each block is **one** Bash call. Don't split a block and drop its first line.

1. **Local migration** (the stack is shared with the other worktrees, so never reset it):
   ```bash
   cd /Users/jojo/personal/Nomikai && supabase migration up --local
   ```
2. **API checks and start.** Lint, unit tests and build need no prefix; starting the API does.
   ```bash
   cd /Users/jojo/personal/Nomikai/api && npm run lint:check && npm test && npm run build
   ```
   ```bash
   source /private/tmp/claude-501/s/549019510423/scratchpad/local-env.sh && cd /Users/jojo/personal/Nomikai/api \
     && ! lsof -tiTCP:3101 -sTCP:LISTEN \
     && (node dist/main.js > /private/tmp/claude-501/s/549019510423/scratchpad/api.log 2>&1 & echo $! > /private/tmp/claude-501/s/549019510423/scratchpad/api.pid)
   ```
   The port check matters: without it, an older API still on 3101 would answer the tests in place of the new build. `curl -s -o /dev/null -w '%{http_code}' http://localhost:3101/me` must then print 401. To restart after a rebuild: `kill` the id in `api.pid`, wait until port 3101 is free, then run the start block again.
3. **API e2e.** The second block waits for the rate limits to reset.
   ```bash
   source /private/tmp/claude-501/s/549019510423/scratchpad/local-env.sh && cd /Users/jojo/personal/Nomikai/api \
     && node test/e2e.mjs && node test/collection.e2e.mjs && node test/audit.e2e.mjs && node test/bars.e2e.mjs
   ```
   ```bash
   sleep 61; source /private/tmp/claude-501/s/549019510423/scratchpad/local-env.sh && cd /Users/jojo/personal/Nomikai/api \
     && node test/night-outs.e2e.mjs
   ```
   In step 2, run only the first block, because the new suite doesn't exist yet.
4. **Web checks:**
   ```bash
   source /private/tmp/claude-501/s/549019510423/scratchpad/local-env.sh && cd /Users/jojo/personal/Nomikai/web \
     && npm run lint && npm test && npm run build && npx tsc --noEmit
   ```
5. **Packages:** no install should be needed. If one is, set `npm_config_cache` to a writable folder.
6. **Browser.** Start the web app on port **3100**. Port 3000 is where your normal dev server runs, and that one uses the hosted project.
   ```bash
   source /private/tmp/claude-501/s/549019510423/scratchpad/local-env.sh && cd /Users/jojo/personal/Nomikai/web && npm run dev -- -p 3100
   ```
   Run it as a background task. If Next says another dev server is already running in this folder, ask the user; don't stop it.

   Create a host and two friends who aren't friends with each other through the local admin API, in a script started with the same prefix. Before signing in, load the login page and confirm in the network panel that nothing goes to `supabase.co`. Sign in with passwords in separate browser contexts, at 375×812 and 1280×800:
   - The host starts a night from the home page and invites both. One accepts; the other sees the invite and no drinks, then declines. The invite leaves their home page, and "Join after all" on the night page still lets them in.
   - The member logs a drink with a photo through "Log a drink here". It appears on the host's screen within about 15 s without a reload.
   - Both react and comment. The tally matches.
   - Watch the network panel for a minute: all requests are local, and the photo is not downloaded again.
   - Invite a third friend who isn't friends with the first member. The two see each other's drinks here, but the profile still says friends only.
   - That member leaves: "Log a drink here" disappears, and saving from `/log?night=<id>` fails with the "not in this night" message. Rejoin works.
   - The host starts a second night, invites a friend, who accepts. The host ends it, and it shows "Closed" on the friend's screen within about 15 s; Leave and invites disappear and "Add a drink you forgot" still works.
   - The host removes someone and invites them again, then ends and deletes the night. Its drinks are gone for everyone.
7. **Clean up:** delete the test users (same prefix), `.playwright-mcp/` and screenshots. Stop only the servers started here: the API by the id in `api.pid`, and the web app by its task.

**When you ship (your step, not the agents'):**
- Push the migration first, then PR into dev, then main.
- Nothing is committed or pushed until then. Your notes ask for no Claude co-author trailer.
- Once production runs the new API, run this read-only check. It should return 0:

```sql
select count(*) from entries e join night_outs n on n.id = e.night_out_id
where e.user_id <> n.user_id and not exists (select 1 from night_out_members m
  where m.night_out_id = n.id and m.user_id = e.user_id and m.status in ('joined','left'));
```

**Can't be checked locally:** the hosted push, Render's deploy order, and whether `TRUST_PROXY` is set on Render. If it isn't, all users share one rate-limit bucket and polling uses it up faster. Set too high, clients can fake their address and dodge the limits.

## Out of scope
- Scheduling a night ahead, a lobby phase before the start, changing the start time
- Text-only posts, a separate event entity, night chat
- Push notifications (issue #86), websockets, Supabase Realtime, cron
- Members inviting others, join links, co-hosts, handing over the host role
- Renaming a night, extending it or reopening it
- Join codes, QR, GPS checks, IP blocking (reasons in the requirements doc)
- Live refresh of an already open comment thread (it updates when reopened or after posting)
- Showing non-friend members' drinks in the home feed
- Filtering blocked people out of reaction and comment counts
- Pace and water nudges (feature 4)
- Changing `e2e.mjs`, `.claude/launch.json` or the env files to default to local (see assumption 13)