# Notifications v1: web push for friend requests, reactions and night outs

## Goal

A member can turn on "Notifications on this device" in the Account panel and then gets an OS push when a friend sends or accepts a friend request, likes one of their drinks, or starts a night out; tapping it opens the right page. The work includes the minimum of FEATURE_MAP item 11 (manifest + icons) so the same thing works on an iPhone after Add to Home Screen. It ships as one new table, three small endpoints, one new API dependency and a ~25-line service worker, with no inbox, queue or cron.

### PRD

**Who gets what, and what a tap opens**

| Event | Recipient | Body text | Tap opens | Tag (device collapses repeats) |
|---|---|---|---|---|
| Friend request sent | addressee | "@alice sent you a friend request" | `/friends` | `friend-request` |
| Friend request accepted | requester | "@bob accepted your friend request" | `/u/bob` | none |
| Reaction (new row only) | entry owner | "@bob liked your Negroni" | `/u/<owner>` (no entry page exists) | `reaction:<entryId>` |
| Night out started | every accepted friend of the starter | "@alice started a night out: Friday" | `/nights/<id>` | none |

- Title is always "Nomikai". Payloads carry usernames and drink/night names only; never notes or photos.
- Night-out rule: send only when the night row was really inserted (not on the client's retry) and the entry's `logged_at` is within the last 6 hours, so a backdated entry does not announce a "started" night.
- Never notify yourself (liking your own entry).

**Opt-in and permission UX**
- One toggle in `AccountPanel`: "Notifications on this device". The browser permission prompt fires only from that tap, never on page load (iOS requires a user gesture anyway).
- The row renders nothing until the browser has reported its push state (see step 8; this is what keeps server and client HTML identical). After that, states are checked in this order:
  - **Unsupported / iPhone not installed** (no `serviceWorker` or `PushManager`): text "Add Nomikai to your Home Screen to turn on notifications". No API call is made in this state.
  - **Not configured** (API has no VAPID key): toggle hidden.
  - **Denied**: text saying it must be re-enabled in browser settings.
  - **Off / On**.
- Opt-in is per device: the existence of a `push_subscriptions` row is the opt-in. Sign-out and account deletion remove this device's row, and subscribing overwrites the row's owner, so a second account on the same browser never inherits the first one's pushes.

**Per-type preferences: none in v1.** The device toggle is the only switch. Add a boolean on `profiles` (the `leaderboard_opt_in` precedent) when someone asks to mute one type.

**Deliberately not notified:** your own actions, unreact, decline/cancel/unfriend/block, every drink a friend logs, night renames, leaderboard changes, recap-ready, comments (see Assumptions). No email fallback.

**Design decisions and why**
- **No in-app inbox or unread badge.** It would need a `notifications` table, read state, two more endpoints, a page and a badge in two navs. Everything notified is already visible in-app (`/friends` lists pending requests, cards show reaction counts, the feed shows nights), so a missed push loses nothing.
- **Sending is inline fire-and-forget** after the write commits (`void this.push.notify(...)`, same as `api/src/bars/bars.controller.ts:145`). Nothing is scheduled or digested, fan-out is a handful of friends, and the API is a long-running Node process. A failed or lost send is logged and never fails the request.
- **The VAPID public key is served by the API** (`GET /push/key`) rather than a `NEXT_PUBLIC_*` var: one source of truth, no web rebuild on Render, and `null` tells the web to hide the toggle.

## Assumptions and open questions

Confirm these before building:

1. **Comments are deferred.** Comments exist only on `origin/dev` (commit 37626df, PR #85), not on `main`, so a branch off `main` has nothing to hook. When comments reach main, the trigger is one `push.notify` call in `POST /entries/:id/comments`. Alternative: ship comments to main first, then include it here.
2. **Night-out pushes go to every accepted friend with no per-friend mute.** This is the noisiest type. Say so if you would rather drop it to a follow-up.
3. **"Request accepted" is included** although item 12 does not list it; it costs one line.
4. **Reaction tap opens the recipient's own profile**, because there is no single-entry page.
5. **Icons.** No PNG app icons exist. The plan uses placeholders made from `web/app/favicon.ico` until you supply real 192, 512 and 180 px art.
6. **Staging.** The explorers disagreed on whether `dev` deploys to a Render staging service. If it does, the staging API service needs its own `VAPID_*` vars; if not, iOS can only be checked on production.
7. **Hosted migration state is unknown** (the migration list call timed out). Check with `supabase migration list --db-url "$SUPABASE_DB_URL"` before pushing.
8. **The local Supabase stack is shared with the `feat/us-bars` worktree** (not verified whether the bars migration is already applied to it). Consequences are handled in step 2: never `supabase db reset` from the new worktree, and there is a fallback if `supabase migration up` refuses because of a bars version it cannot find on disk.

Known ceilings, accepted for v1:
- Unreact then re-react re-notifies, bounded by the existing 60/min throttle and collapsed on the device by the tag.
- No `pushsubscriptionchange` handling: a browser-rotated subscription silently stops until the toggle is re-enabled.
- The endpoint host allowlist lives in a check constraint, so a new browser push host needs a migration.
- Rotating VAPID keys invalidates every subscription; the 404/410 cleanup clears them and users re-enable.
- A desktop browser without push support shows the Home Screen hint even when the API has no VAPID key (the key is not fetched there).
- The notifications row appears a moment after the rest of the Account panel (it waits for the client-only push-state query). Accepted; it is the price of no hydration mismatch.
- Not verified by the explorers: whether ESLint lints `web/public/sw.js`, and whether Playwright's Chromium can subscribe to push (assume not; use a real browser).

**Branch and collision rules**
- This worktree (`.claude/worktrees/confident-dirac-b2a71a`) is on `feat/us-bars` with uncommitted bars work in `schema.ts`, `_journal.json`, `api/package.json`, `ci.yml`, `CLAUDE.md` and `docs/FEATURE_MAP.md`. Do not build here and do not touch or depend on any of it.
- Local `main` is stale (53dc4c3). Branch from `origin/main` (89978ca or newer).
- Drizzle index 6 is already claimed by bars (uncommitted) and comments (on `dev`). This branch will generate a third `0006_*`. Whichever merges later deletes its own `0006` SQL, snapshot and journal entry after rebasing and re-runs `npm run db:generate`. Drizzle files are never executed, so the Supabase SQL is unaffected. Expect the same conflict when PR-ing into `dev`.
- No Claude co-author trailer on commits.

**Env file rule (two copies exist, pointing at different databases)**
- `.claude/worktrees/confident-dirac-b2a71a/api/.env` targets the local stack (`DATABASE_URL` and `SUPABASE_URL` on 127.0.0.1). Its `web/.env.local` has three `NEXT_PUBLIC_` lines: `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`, `NEXT_PUBLIC_API_URL=http://localhost:3001`, and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (a key, not a URL, so the check below ignores it).
- `/Users/jojo/personal/Nomikai/api/.env` (main checkout) targets **hosted** (`aws-0-us-west-2.pooler.supabase.com`, `zcnjovwozgsxowijebgw.supabase.co`). `api/test/e2e.mjs` loads `dotenv/config` and creates and deletes auth users on whatever `SUPABASE_URL` says, so copying from there would run the suite against production. Never copy from the main checkout.
- **Local-target check**, referred to below. Run from the new worktree root; all three must hold or stop. (Run against this worktree's current files on 2026-12-02, they print exactly `2`, `0`, `2`.)
  - `grep -cE '^(DATABASE_URL|SUPABASE_URL)=.*127\.0\.0\.1' api/.env` prints `2`
  - `grep -E '^NEXT_PUBLIC_[A-Z_]*URL=' web/.env.local | grep -vcE '127\.0\.0\.1|localhost'` prints `0`
  - `grep -cE '^NEXT_PUBLIC_[A-Z_]*URL=' web/.env.local` prints `2`

## Steps

1. **Branch in a fresh worktree and bring the local env files.**
   - `git fetch origin && git worktree add ../notifications -b feat/notifications origin/main`.
   - `api/.env` and `web/.env.local` are gitignored (`.gitignore:1`, `web/.gitignore:34`) and will not exist in the new worktree. Copy both from `.claude/worktrees/confident-dirac-b2a71a` (not from the main checkout; see the env file rule).
   - Install with a writable cache: `npm_config_cache=<writable dir> npm ci` in `api/` and `web/`.
   - Stop any API or web dev server still running from the bars worktree, so ports 3001 and 3000 serve this branch.
   - Read `web/node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md` before any web code (`web/AGENTS.md` requires it).
   - verify:
     - `git status` is clean, `git log -1` shows 89978ca or newer, `git diff origin/main --stat` is empty.
     - The local-target check prints `2`, `0`, `2`.
     - With `supabase start` up, `cd api && npm run start:dev` boots without a DB or storage error, and `curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/me` prints 401.

2. **Schema and migration.** Files: `api/src/db/schema.ts`, `api/drizzle/0006_*.sql` + snapshot + journal, `supabase/migrations/20261202120000_push_subscriptions.sql`.
   - Add `pushSubscriptions`:
     - `endpoint text` primary key
     - `user_id uuid not null` references `profiles.id` on delete cascade (account delete needs no extra code)
     - `p256dh text not null`, `auth text not null`
     - `created_at` in the existing `timestamp(..., { withTimezone: true, mode: 'string' }).defaultNow().notNull()` style
     - index on `user_id`; `.enableRLS()` with no policies
     - check `push_subscriptions_endpoint_check`: `char_length(endpoint) <= 2000 and char_length(p256dh) <= 200 and char_length(auth) <= 200 and endpoint ~ '^https://([a-z0-9-]+[.])*(fcm[.]googleapis[.]com|push[.]apple[.]com|push[.]services[.]mozilla[.]com|notify[.]windows[.]com)/'`
   - **Write the dots as `[.]`, never `\.`.** Check bodies in `schema.ts` are Drizzle `sql` tagged templates, which use cooked strings: `\.` becomes a bare `.` (the file already doubles backslashes for this reason in its `'\\s+'` expressions). With bare dots the pattern accepts `https://evil.example/fcm.googleapis.com/x`. `[.]` has no backslash to lose in the TS source, the Drizzle snapshot or the SQL.
   - The check is the SSRF guard: the API will POST to a client-supplied URL, so only real push-service hosts may be stored. Add a `ponytail:` comment naming the ceiling (new push host = migration).
   - `npm run db:generate` in `api/`. Read the generated SQL and confirm the pattern text is exactly the one above before copying it into the Supabase migration. Append `revoke all on public.push_subscriptions from anon, authenticated;` (precedent: `20261119120000_bar_menus.sql`).
   - Apply locally with `supabase migration up`. Do **not** run `supabase db reset`: the stack is shared and a reset from this worktree would drop the other branch's bars table and data. If `migration up` refuses because the local history has a bars version (20261201120000) with no file in this worktree, paste this one migration file into the Studio SQL editor instead, and do not run `supabase migration repair`.
   - verify:
     - `grep -F 'fcm[.]googleapis[.]com' api/drizzle/0006_*.sql supabase/migrations/20261202120000_push_subscriptions.sql` matches in both files, and `grep -cF 'fcm.googleapis.com'` on the same two files prints `0` for each (no un-bracketed form).
     - In the Studio SQL editor (http://127.0.0.1:54323), inserts using an existing `profiles.id`:
       - must fail with 23514: `http://localhost/x`, `https://evil.example/x`, `https://evil.example/fcm.googleapis.com/x`, `https://fcmXgoogleapis.com/x`
       - must succeed (then delete the rows): `https://fcm.googleapis.com/fcm/send/x`, `https://web.push.apple.com/x`, `https://updates.push.services.mozilla.com/wpush/v2/x`

3. **`PushService`.** Files: `api/src/push.service.ts`, `api/src/push.service.spec.ts`, `api/src/app.module.ts`, `api/package.json` + lockfile (`web-push`, dev `@types/web-push`).
   - `publicKey`: `process.env.VAPID_PUBLIC_KEY ?? null`.
   - `notify(actorId: string, recipientIds: string[], make: (actor: string) => { body: string; url: string; tag?: string })`:
     - Returns immediately (one `logger.debug` line naming the call) if either VAPID key is unset. CI and plain local runs rely on this.
     - Drops `actorId` from the recipients (the one place self-notify is prevented).
     - Selects the actor's username and the recipients' subscriptions, then `webpush.sendNotification(sub, JSON.stringify({ title: 'Nomikai', ...payload }), { TTL: 3600 })` under `Promise.allSettled`.
     - On status 404 or 410 deletes that row; other failures go to `logger.warn`.
     - The whole body is in try/catch; it never throws. Callers use `void`.
   - Register as a provider next to `StorageService`.
   - verify: `cd api && npm test`. The spec (with `web-push` mocked) fails unless: one send per subscription row; the actor is skipped; a 410 deletes the row; a rejected send does not throw; missing keys mean zero sends and zero DB queries.

4. **Subscription endpoints.** Files: `api/src/push.controller.ts`, `api/src/app.module.ts`, `api/test/e2e.mjs`.
   - `GET /push/key` returns `{ key: string | null }`.
   - `PUT /push/subscription` with `{ endpoint, keys: { p256dh, auth } }`: `onConflictDoUpdate` on `endpoint`, setting `user_id` to the caller and refreshing the keys. `@Throttle` 10/min. Returns `{ subscribed: true }`.
   - `DELETE /push/subscription` with `{ endpoint }`: deletes where endpoint and `user_id` match the caller; returns `{ deleted: boolean }` from `.returning()`.
   - No list endpoint: the browser's `pushManager.getSubscription()` is the source of truth.
   - Add the checks to the existing `api/test/e2e.mjs` rather than a new file, so `.github/workflows/ci.yml` (which the bars work edits) is not touched. Keep the rejected-endpoint PUTs under the 10/min throttle (there are 4 rejects plus the accepted ones; spread them across users A and B if the throttle is per user, or raise the limit if the suite hits 429).
   - verify: run the local-target check first, then with the API running `npm run test:e2e` passes these new checks:
     - no token → 401
     - `GET /push/key` → 200
     - user A PUT (`https://fcm.googleapis.com/fcm/send/x`) → 200, repeat → 200
     - user B PUT same endpoint → 200
     - A's DELETE → `deleted: false`, B's DELETE → `deleted: true`
     - PUT → 400 with `code === '23514'` for each of: `http://localhost/x`, `https://evil.example/x`, `https://evil.example/fcm.googleapis.com/x`, `https://fcmXgoogleapis.com/x`
     - PUT → 200 for `https://web.push.apple.com/x` and `https://updates.push.services.mozilla.com/wpush/v2/x` (deleted afterwards)

5. **Triggers.** Files: `api/src/friendships.controller.ts`, `api/src/reactions.controller.ts`, `api/src/entries.controller.ts`, `api/src/visibility.ts`. Inject `PushService`; every call is `void this.push.notify(...)` placed after the transaction resolves. Response bodies do not change, so no web caller changes.
   - `send` (`POST /friendships`): notify `targetId`.
   - `accept` (`PATCH /friendships/:id`): add `requesterId` to `.returning`; notify it.
   - `react` (`PUT /entries/:id/reaction`):
     - Add `.returning()` to the `onConflictDoNothing()` insert and notify only when a row came back.
     - Extend the existing entry select to also return the owner's username and `coalesce(drinks.name, entries.custom_drink_name)`.
   - `resolveNightOut`: return `{ id, created }`, where `created` is true only when the insert returned a row. In `create` and `update`, after the transaction, if `created` and `logged_at` is within 6 hours, notify the friend ids.
   - `visibility.ts`: add `friendIds(db, userId)`, one query on `friendships` with status `accepted` in either direction. Blocks already delete the friendship, so no extra filter.
   - verify:
     - The local-target check passes, then the full existing `npm run test:e2e` still passes with a subscription row present for the recipient (move the step 4 PUT before the friendship/reaction/night sections and the DELETE after them).
     - `npm run build` passes.
     - With `start:dev` running without VAPID keys, the e2e's repeated reaction PUT produces exactly one `PushService` debug line for that reaction, not two.

6. **Installable app (minimum of item 11).** Files: `web/app/manifest.ts`, `web/public/icon-192.png`, `web/public/icon-512.png`, `web/app/apple-icon.png`, `web/middleware.ts`.
   - Manifest: name, short_name, `start_url: '/'`, `display: 'standalone'`, colours, 192 and 512 icons.
   - Placeholder icons until real art arrives: `sips -s format png -z 512 512 web/app/favicon.ico --out web/public/icon-512.png` (and 192, 180).
   - Extend the matcher at `web/middleware.ts:52` to also exclude `manifest.webmanifest` and `sw.js`. Without this, logged-out fetches are redirected to `/login` and the browser rejects the service worker.
   - verify: with `npm run dev`, `curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/manifest.webmanifest` prints 200 (not 307), and Chrome DevTools → Application → Manifest shows no errors.

7. **Service worker.** File: `web/public/sw.js` (plain static JS, no bundler config, no caching or offline support).
   - `push`: `event.waitUntil(registration.showNotification(title, { body, tag, icon: '/icon-192.png', data: { url } }))`.
   - `notificationclick`: close; focus an existing window client and `navigate(url)`, else `clients.openWindow(url)`.
   - No `next.config.ts` headers entry: browsers already bypass the HTTP cache for the service worker script.
   - verify:
     - `curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/sw.js` prints 200.
     - `npm run lint` passes (add an ignore for `public/sw.js` only if it fails on worker globals).
     - After step 8 registers it, DevTools → Application → Service Workers → Push with `{"title":"Nomikai","body":"test","url":"/friends"}` shows a notification that opens `/friends` when clicked.

8. **Web toggle.** Files: `web/lib/push.ts`, `web/app/account-panel.tsx`, `web/test/push-toggle.test.tsx`. No existing test file is edited.
   - **Rule for this step: no browser global is read during render.** `AccountPanel` is a client component but it is server-rendered: `web/app/u/[username]/page.tsx` → `ProfileView` → `<AccountPanel>` when `own && email !== null` (`profile-view.tsx:399-408`). Reading `navigator.serviceWorker` / `window.PushManager` / `Notification.permission` in the component body would give the server one answer (unsupported, or a ReferenceError on older Node) and the browser another, i.e. a hydration mismatch. All of those reads live inside a query function or an event handler, which never run during SSR.
   - `web/lib/push.ts` (every function here is only ever called from a `queryFn`, a mutation or a click handler):
     - `getPushState(): Promise<{ supported: boolean; permission: NotificationPermission; subscribed: boolean }>`:
       - if `!('serviceWorker' in navigator && 'PushManager' in window)` return `{ supported: false, permission: 'default', subscribed: false }`
       - else `const reg = await navigator.serviceWorker.getRegistration()`, `const sub = await reg?.pushManager.getSubscription()`, return `{ supported: true, permission: Notification.permission, subscribed: !!sub }`.
     - `urlBase64ToUint8Array`, `enablePush(key)`, `disablePush()`.
     - `disablePush()` does the same support test itself and returns early when unsupported or there is no subscription.
   - Queries in `AccountPanel`:
     - `const state = useQuery({ queryKey: ["push-state"], queryFn: getPushState })`. TanStack Query does not run query functions during server render, so `state.data` is `undefined` on the server and on the first client render alike.
     - `const key = useQuery({ queryKey: ["push-key"], queryFn: () => api("/push/key"), enabled: state.data?.supported === true })`.
     - Why the gate: `web/test/avatar.test.tsx:90` mounts `AccountPanel` with `@/lib/api` mocked and asserts `api` was never called; `web/test/desktop-nav.test.tsx:38` does the same through the nav. jsdom has neither `serviceWorker` nor `PushManager`, so `getPushState` resolves `supported: false`, the key query stays disabled and both tests pass unchanged. Unsupported browsers also skip a pointless request.
   - Rendering of the notifications row, in this order:
     1. `state.data === undefined` → render nothing (this is what the server emits and what hydration sees).
     2. `!state.data.supported` → the Home Screen hint.
     3. `key.data === undefined` (loading) or `key.data.key === null` → nothing.
     4. `state.data.permission === 'denied'` → the denied text.
     5. otherwise a checkbox modelled on the leaderboard opt-in (`account-panel.tsx:147-158`), checked from `state.data.subscribed`.
   - Enable (`useMutation`, then invalidate `["push-state"]`):
     1. register `/sw.js`
     2. `Notification.requestPermission()` (if the result is not `granted`, stop; the invalidation then shows the denied text)
     3. `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`
     4. `api("/push/subscription", { method: "PUT", ...json(sub.toJSON()) })`
   - Disable (`useMutation`, then invalidate `["push-state"]`): `DELETE /push/subscription`, then `sub.unsubscribe()`.
   - `signOut` (`account-panel.tsx:67-80`) and `deleteAccount` (`:82-95`) call `disablePush()` first, while the token is still valid, each wrapped in `try { await disablePush() } catch {}` so a push failure can never block sign-out or deletion. (The existing sign-out test mocks `createClient` as `{ auth: { signOut } }` with no service worker; the early return plus try/catch keeps it green.)
   - verify: `cd web && npm run lint && npm test && npm run build`.
     - `web/test/avatar.test.tsx` and `web/test/desktop-nav.test.tsx` pass with `git diff origin/main --stat -- web/test/avatar.test.tsx web/test/desktop-nav.test.tsx` empty.
     - `grep -nE 'navigator|PushManager|Notification\.' web/app/account-panel.tsx` prints nothing (all browser-global reads are in `web/lib/push.ts`).
     - The new test stubs `navigator.serviceWorker`, `window.PushManager` and `Notification`, mocks `@/lib/api`, and fails unless:
       - **SSR parity:** with the stubs in place (a fully supporting browser), `renderToString` from `react-dom/server` of `AccountPanel` inside a `QueryClientProvider` yields HTML containing neither "Notifications on this device" nor "Home Screen". This fails if anyone branches on a browser global during render.
       - enable sends the PUT body; disable sends the DELETE;
       - sign-out sends the DELETE before `signOut`; sign-out still calls `signOut` when the DELETE rejects;
       - the toggle is hidden when the key is `null`;
       - with `PushManager` removed, the Home Screen hint appears (`findByText`) and `api` is not called.
     - Browser check that can fail: with `npm run dev`, signed in, hard-reload your own `/u/<you>` in Chrome with DevTools Console open. There must be no hydration error or warning (search the console for "hydrat"), and the Home Screen hint must never flash before the toggle appears (throttle to "Slow 4G" in the Network tab to make a flash visible). Repeat once in a Firefox private window, where the row should settle on the toggle or the hint without a console error.

9. **Docs.** Files: `docs/FEATURE_MAP.md` (item 11 partial, item 12 shipped minus comments), `CLAUDE.md` (the three `VAPID_*` names and "push no-ops without them"). Both have bars edits on the other branch; expect a trivial merge.
   - verify: `grep VAPID CLAUDE.md` finds the three names.

10. **Real push check, then ship.** Run the browser check in the Test plan, then follow the usual flow: PR `feat/notifications` → `dev`, then the same branch → `main`; never `dev` → `main`.
    - verify: all four notifications arrive and open the right page; after sign-out none arrive.

### New additions

- **Table:** `push_subscriptions` (step 2). No change to existing tables; no `notifications` or preferences table.
- **Migrations:** `api/drizzle/0006_*.sql` + `meta/0006_snapshot.json` + journal entry (recorded, never executed); `supabase/migrations/20261202120000_push_subscriptions.sql` with the revoke line.
- **New endpoints:** `GET /push/key`, `PUT /push/subscription`, `DELETE /push/subscription`.
- **Changed endpoints (same request and response):** `POST /friendships`, `PATCH /friendships/:id`, `PUT /entries/:id/reaction`, `POST /entries`, `PATCH /entries/:id`.
- **Dependencies:** `api/` gets `web-push` and dev `@types/web-push`; `web/` gets nothing (`react-dom/server` used by the new test is already installed with React). Justification: the service worker has no auth token and cannot fetch content, so payloads are required, and RFC 8291 payload encryption is about 150 lines of crypto to hand-roll. The installed `jose` could only sign the VAPID JWT.
- **Env vars (API only):** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a `mailto:` address). No web env var.
- **New files:**
  - API: `api/src/push.service.ts`, `api/src/push.service.spec.ts`, `api/src/push.controller.ts`
  - Web: `web/app/manifest.ts`, `web/public/sw.js`, `web/public/icon-192.png`, `web/public/icon-512.png`, `web/app/apple-icon.png`, `web/lib/push.ts`, `web/test/push-toggle.test.tsx`
- **Edited files:** `api/src/db/schema.ts`, `api/src/app.module.ts`, `api/src/visibility.ts`, the three trigger controllers, `api/package.json` + lockfile, `api/test/e2e.mjs`, `web/middleware.ts`, `web/app/account-panel.tsx`, `docs/FEATURE_MAP.md`, `CLAUDE.md`.
- **Copied, not committed:** `api/.env` and `web/.env.local` in the new worktree (gitignored).

### Things you must do by hand

1. Generate two VAPID key pairs with `npx web-push generate-vapid-keys`: one for local, one for production. Keep private keys out of git.
2. Local: after step 1 has copied `api/.env` from the bars worktree into the new one, add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` to that copy. Never use the main checkout's `api/.env` for local runs; it points at hosted.
3. Render API service (`nomikai-1`): add the same three vars with the production pair. No change on the web service. If a staging API service exists, add them there too.
4. Hosted migration, before the main deploy (it is additive, so safe to push first): `supabase db push --db-url "$SUPABASE_DB_URL"` over the IPv4 pooler. Add `--include-all` if bars or comments (earlier timestamps) get pushed after this one.
5. Supply the real icon art (192, 512 and a 180 px apple-touch PNG) to replace the placeholders.
6. Supabase dashboard: nothing. No auth, storage, realtime or SMTP change.
7. macOS: allow notifications for your browser in System Settings and turn Focus off before the local check.
8. iPhone (iOS 16.4+), after deploy: Safari → Share → Add to Home Screen → open from the icon → Account → enable.
9. Do not rotate the production VAPID keys casually; every device would have to re-enable.
10. If bars or comments merges first, regenerate this branch's Drizzle `0006` files (or the reverse).

## Test plan

**Before anything that touches the database or creates users**
- Run the local-target check from the env file rule. It must print `2`, then `0`, then `2`:
  - `grep -cE '^(DATABASE_URL|SUPABASE_URL)=.*127\.0\.0\.1' api/.env` → `2`
  - `grep -E '^NEXT_PUBLIC_[A-Z_]*URL=' web/.env.local | grep -vcE '127\.0\.0\.1|localhost'` → `0`
  - `grep -cE '^NEXT_PUBLIC_[A-Z_]*URL=' web/.env.local` → `2`
- If any number is different, stop: the suite would create and delete users on the hosted project.

**Commands**
- `cd api && npm test` — `PushService` spec.
- `cd api && npm run build`.
- `supabase start`, `cd api && npm run start:dev`, then `npm run test:e2e` — existing suite plus the push checks, including the four endpoints that must be rejected with 23514 and the two extra hosts that must be accepted. Run it once with VAPID vars unset (the CI path) and once with them set.
- `cd web && npm run lint && npm test && npm run build` — includes the unchanged `avatar.test.tsx` and `desktop-nav.test.tsx`, and the new `push-toggle.test.tsx` with its SSR-parity case.
- `grep -nE 'navigator|PushManager|Notification\.' web/app/account-panel.tsx` prints nothing.
- `curl` checks for `/sw.js` and `/manifest.webmanifest` returning 200 while logged out.
- `grep -F 'fcm[.]googleapis[.]com'` on the generated Drizzle SQL and the Supabase migration.

**Hydration check (local, real browser)**
- `npm run dev`, sign in, hard-reload `/u/<you>` in Chrome with the Console open and the network throttled to Slow 4G. Pass only if there is no hydration error and the Home Screen hint never appears before the toggle.

**Real end-to-end push, locally**
- `http://localhost:3000` is a secure context, so no HTTPS is needed. The local API sends to the real FCM/Mozilla push services, so the machine needs internet.
- Use two real browser profiles by hand (for example Chrome as user B, Firefox as user A, already friends). Headless/Playwright Chromium generally cannot subscribe to push; if Playwright MCP is used for the non-push UI states, delete `.playwright-mcp/` and any screenshots afterwards.
1. As B: Account → turn on notifications → accept the prompt. A `push_subscriptions` row appears in Studio.
2. As A: like one of B's drinks → B gets "@A liked your …"; clicking opens `/u/B`.
3. As a third user (or after unfriending): send B a request → opens `/friends`. Accept as B → A (if subscribed) gets the accepted push.
4. As A: log a drink with a new night out → B gets the night-out push; clicking opens `/nights/<id>`. Log a second drink in the same night → no push.
5. Negative cases:
   - B signs out and A likes again → no notification, and the row is gone.
   - B denies permission in a fresh profile → the denied text shows.
   - Remove the VAPID vars and restart the API → the toggle is hidden and writes still succeed.

**Production (after deploy; read-only apart from your own opt-in)**
- `GET https://nomikai-1.onrender.com/push/key` with a valid token returns a non-null key.
- Install on the iPhone, enable, and have a friend like a drink.

## Out of scope

- In-app inbox, unread badge, notification history.
- Per-type or per-friend preferences; quiet hours.
- Comment notifications (one-line follow-up once comments are on main).
- Scheduled or digest notifications (recap-ready, leaderboard), and therefore any queue, cron or `@nestjs/schedule`.
- Offline support or caching in the service worker; the rest of item 11 (install prompt, splash screens).
- `pushsubscriptionchange` handling and server-side reaction dedupe.
- Email fallback.
- Edits to existing web tests (`avatar.test.tsx`, `desktop-nav.test.tsx`); the support gate makes them unnecessary.
- Anything in the `feat/us-bars` work (bars table, `20261201120000_bars.sql`, its Drizzle `0006`, `bars.e2e.mjs`, the `ci.yml` edit), including resetting the shared local database.