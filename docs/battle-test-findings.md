# Nomikai battle test: findings

Run on 2026-12-10 (evening, PST), local only.

- **Code under test:** commit `294757a` (branch `feat/drink-bingo`, tree equal to `origin/main`), served from the worktree `.claude/worktrees/optimistic-bell-0bc833` as a second stack: API-B on :3101, web-B on :3100, against the local Supabase. The stack on :3000/:3001 was never called with a write, restarted or stopped.
- **Fixes are in a patch, not in that worktree.** `docs/battle-test-fixes.patch` (next to this file) holds every fix: 20 files, 153 lines added, 51 removed. A session hook refuses any write to another worktree's files ("Do not write to other worktrees' files from this session"; tried again on the second pass, refused again), so the fixes were made and re-verified on a scratch copy of that worktree's `api/` and `web/` (ports 3102/3103) and exported as a patch. Until you apply it, nothing marked "fixed" is fixed in `optimistic-bell-0bc833`. `git apply --check` passes against `optimistic-bell-0bc833`. To apply:
  `git -C .claude/worktrees/optimistic-bell-0bc833 apply ../confident-dirac-b2a71a/docs/battle-test-fixes.patch`
- **Nothing is committed.** Every user this run created is deleted, and the local database is back at its starting counts (the 11 `verify-*@example.com` users a checking pass left behind were removed in the third pass; see "Cleanup proof").
- **The stack on :3000/:3001 is not running.** It was found stopped at 23:29 PST; nothing in this run stopped it and the cause is not known (see "Cleanup proof"). It has not been restarted: that is yours to do.
- **Second, third and fourth pass (same night).** Reviews of the patch found gaps; the patch was reworked and this report corrected. What changed is listed under "Second pass", "Third pass" and "Fourth pass" below. The fourth pass made the patch smaller: two things it used to do are now reported instead (future-dated drinks, and the gapless double tap).

Severity: **S1** cross-user data access or data loss, **S2** any 5xx or a broken main flow, **S3** wrong numbers or a confusing error, **S4** cosmetic.

No S1 was found. Nobody could read or change another person's data in any test.

## Confirmed bugs

Status is one of: **fixed, re-verified** (in the patch, and the steps that failed now pass on the patched copy), **reported only (needs migration)**, **reported only (design decision)**.

| # | Sev | Bug | Status |
|---|-----|-----|--------|
| 1 | S2 | Log form shows no drink suggestions after a refresh or direct open | fixed, re-verified |
| 2 | S2 | Changing your username lands you on a 404 page | fixed, re-verified |
| 3 | S2 | The API answers 500 to a range of malformed requests | fixed, re-verified |
| 4 | S3 | A drink can be logged at `infinity` | fixed, re-verified |
| 4b | S3 | A drink can be logged at a future time | reported only (design decision) |
| 5 | S3 | "Delete entry" deletes on the first tap | reported only (design decision) |
| 6 | S3 | Typing `@name` in "Add a friend" says "No user named @@name" | fixed, re-verified |
| 7 | S3 | A failed "Add friend" on a profile shows nothing | fixed, re-verified |
| 8 | S3 | A too-long "want to try" name shows a raw database error | fixed, re-verified |
| 9 | S3 | `/u/JoDaa` (capital letters) is a 404 | fixed, re-verified |
| 10 | S3 | Deleting an account twice returns 500 | fixed, re-verified |
| 11 | S3 | No length limit on place and custom drink name | reported only (needs migration) |
| 12 | S4 | Long unbroken text makes the profile page scroll sideways | fixed, re-verified |
| 13 | S4 | Hydration error on your own profile when timezone lists differ | fixed, re-verified |
| 14 | S4 | "1 nights", "1 drinks" on the leaderboard | fixed, re-verified |
| 15 | S4 | Avatar upload without a profile leaves an orphan file | fixed, re-verified |
| 16 | S4 | Rate-limited comment says "Could not save. Try again." | fixed, re-verified |
| 17 | S4 | Your own id in capitals is treated as a stranger | fixed, re-verified |

### 1. Log form shows no drink suggestions after a refresh or direct open (S2)

- **Repro:** sign in, open `http://localhost:3100/log` directly (or refresh the page while on it). The cursor is already in "What are you drinking?". Type `marg`.
- **Expected:** Margarita and the other catalog matches appear.
- **Actual:** only `Log "marg" as written`. `GET /drinks` and `GET /entries/history` are never requested. Arriving by tapping "Log" in the app works, which is why this is easy to miss.
- **Cause:** the catalog loads on the field's `onFocus`. On a full page load the browser's `autofocus` focuses the field before React hydrates, so `onFocus` never fires.
- **Evidence:** full load: requests `[]`, buttons `["Log "marg" as written", …]`. In-app navigation: requests `["/drinks", "/entries/history"]`, buttons `["Aqui Industrial Strength Margarita", "Aqui Skinny Margarita", "Margarita", …]`. Same at 1280×800.
- **Fix:** `web/app/log/page.tsx`: typing also asks for the list. Re-verified: full load, type `marg`, three catalog matches.

### 2. Changing your username lands you on a 404 page (S2)

- **Repro:** open your profile `/u/first_timer`, change Username to `first_timer2`, tap "Save changes".
- **Expected:** the profile, under the new name.
- **Actual:** "404 This page could not be found." The save itself worked (`PATCH /me` 200); the page refreshes the old URL, which no longer exists.
- **Fix:** `web/app/account-panel.tsx`: after a rename, go to `/u/<name>`, using the name `PATCH /me` returns, not the text field (which can change while a slow save is pending). Re-verified: rename lands on the new profile; with the save held for 1.5 s and two more letters typed meanwhile, it still lands on the saved name; a save that keeps the name stays put.

### 3. The API answers 500 to a range of malformed requests (S2)

None of these is reachable by normal tapping; each is one bad request away for anyone poking at the API. All returned `{"statusCode":500,"message":"Internal server error"}` and logged a stack trace.

| Request | Cause |
|---|---|
| A NUL byte in any text: drink name, place, note, night name, comment, friend username, username, `/bars?q=`, `/entries?q=`, `/profiles/a%00b`, `/invite/a%00b`, `/bars/%00/%00/menu` | SQLSTATE 22021 was not mapped |
| `rating: true` on `POST /entries` | SQLSTATE 42804 was not mapped |
| No body at all, or `content-type: text/plain`, on `POST /me`, `PATCH /me`, `POST /friendships`, `POST /blocks`, `POST /entries`, `PATCH /entries/:id` | handlers read a field off `undefined` |
| Any body over 100 KB, on every route | the body parser's 413 was turned into a 500 |
| `POST /blocks` with `{}` or `[]` | `undefined` bound into a query |
| `PATCH /entries/:id` with `{}`, `[]` or a form-encoded body | "No values to set" |
| `GET /entries` with no `user_id`, `?user_id[]=…`, `?user_id[a]=b` | `undefined` or an array bound into a query |
| `logged_at: 0` or any number | the driver rejects a number for a timestamp |

- **Repro (one of them):** `curl -X POST http://localhost:3101/entries -H "authorization: Bearer $TOKEN"` (no body) → 500.
- **Expected:** 400 (413 for the oversized body).
- **Fix:** `api/src/pg-error.filter.ts` maps 22021 and 42804 to 400, and passes body-parser errors through with their own status. `api/src/main.ts` gives handlers `{}` when nothing was parsed. `api/src/entries.controller.ts` checks `user_id`, an empty `PATCH`, and that `logged_at` is text (see bug 4). `api/src/blocks.controller.ts` checks `blocked_id`. The driver's `UNDEFINED_VALUE` is deliberately **not** mapped: it means a handler bound `undefined` into a query, which is a server mistake that should stay a logged 500. Re-verified with 21 bad requests (each 400) and the six no-body routes (4xx, 4xx, 413); the entry they were aimed at was unchanged. Second pass: `{}`, `[]` and no body against 12 write routes plus 7 bracketed-query GETs, no 5xx without that mapping.

### 4. A drink can be logged at `infinity` (S3)

- **Repro (API only; the form cannot send it):** `POST /entries` with `logged_at: "infinity"` → 201. A friend's feed then starts with a card dated `INVALID DATE` that can never be scrolled past.
- **Expected:** 400.
- **Fix:** `api/src/entries.controller.ts`: on create and edit the statement also returns `isfinite(logged_at)`, and a row that is not finite is refused with 400 (the transaction rolls back, so nothing is stored). Postgres is asked because Postgres is what reads the string; an earlier version of the patch checked with JavaScript's `Date.parse`, which reads some strings differently (`"01-01-60"` is 1960 to JavaScript and 2060 to Postgres; a time with no zone is local time to one and the session zone to the other), so it could be both bypassed and wrong. A number or boolean is refused before the query (the driver throws on those).
- **Re-verified (fourth pass, patched API on :3102, one throwaway user):** `"infinity"`, `"-infinity"`, `" Infinity "`, `0`, `12345`, `true` and `"garbage"` are 400 on both `POST` and `PATCH`; `infinity` together with a new night out is 400 and leaves no night behind. Still accepted, as before the patch: no `logged_at`, an ISO time, a time with no zone (two hours ago in UTC and in local time), `"01-01-60"`, 30 days ahead, year 0001. All 7 stored rows are finite. A note-only `PATCH` is 200.

### 4b. A drink can be logged at a future time (S3, design decision)

- **Repro (clicks):** edit any drink, set When to `06/01/2027 9:00 PM`, save. Or pick a future time when logging a new one.
- **Actual:** saved. The feed shows it dated `6/1/2027`, on top of your feed and every friend's feed until that day, and it counts in this week's recap and leaderboard. `"9999-12-31T23:59:59Z"`, `"tomorrow"` and `"now"` are accepted by the API too.
- **Not changed:** the form's "When" field has never had an upper limit, so refusing future times is a new product rule, not a repair, and the plan says those are reported, not made. Earlier versions of the patch refused anything more than an hour ahead; the fourth pass took that out, together with the form change that only existed to work around it. If you want the rule, the smallest version is `max` on the "When" input in `web/app/log/page.tsx` plus `and logged_at <= now() + interval '1 hour'` inside `loggedAtFinite` in `api/src/entries.controller.ts` (compare in SQL, not with `Date.parse`, for the reason under bug 4).

### 5. "Delete entry" deletes on the first tap (S3)

- **Repro:** feed → Edit on your own drink → tap "Delete entry" once.
- **Actual:** the drink, its photo, reactions and comments are gone at once. The button sits directly under "Save changes". Unfriend, block and delete account all ask for a second tap.
- **Not changed:** nothing is broken here; whether delete should ask first is a design choice, and the plan says those are reported, not changed. An earlier version of the patch added the two-tap pattern ("Tap again to delete this entry"); the third pass took it out. If you want it, it is a `confirmDelete` state and a ternary on the button in `web/app/log/page.tsx`, the same as "Remove" on the friends page.

### 6. Typing `@name` in "Add a friend" says "No user named @@name" (S3)

- **Repro:** Friends → type `@bt_756d44eb27d3` (the app shows every username with an @) → Send.
- **Actual:** "No user named @@bt_756d44eb27d3." (`POST /friendships` 404).
- **Fix:** `api/src/friendships.controller.ts` drops one leading `@`. Re-verified: `  @NAME  ` sends the request.

### 7. A failed "Add friend" on a profile shows nothing (S3)

- **Repro:** A blocks B. B opens `/u/A` and taps "Add friend".
- **Actual:** nothing visible happens (`POST /friendships` → 403 "You cannot add this user."). The same is true of a failed accept or cancel on a profile page.
- **Fix:** `web/app/u/[username]/profile-view.tsx` shows the message. Re-verified: "You cannot add this user." appears under the button. When the other person's request arrived after the page loaded (409, code 23505) it says "Already friends, or a request is pending.", the friends page's wording. Re-verified in the browser: C sends B a request while B has C's profile open, B taps "Add friend", that sentence shows. The button itself still says "Add friend" until the page is reloaded (the friends page behaves the same way; not changed).

### 8. A too-long "want to try" name shows a raw database error (S3)

- **Repro:** Collection → Want to try → paste 130 characters → Save drink.
- **Actual:** `new row for relation "saved_drinks" violates check constraint "saved_drinks_name_check"`.
- **Cause:** `web/lib/api.ts` showed whatever `message` the API sent, and for a constraint violation that is Postgres's own text. This was true for every form, not only this one.
- **Fix:** `web/lib/api.ts`: when the API's answer carries a SQLSTATE `code`, the message is "That could not be saved. A value is too long, missing or not allowed.", or "That already exists." for a duplicate (23505), which that first sentence would describe wrongly. Forms that switch on the code ("That username is taken.", "That’s you.") are unchanged. `web/app/collection/page.tsx` also gets `maxLength={120}` so the limit is not reachable by typing. Re-verified: 130 typed, 120 kept, saved; with the attribute removed by hand, the plain message shows.

### 9. `/u/JoDaa` is a 404 (S3)

- **Repro:** open `/u/First_Timer2` for the user `first_timer2`.
- **Actual:** 404. Usernames are always lowercase, so a link typed or auto-capitalised by a phone fails.
- **Fix:** `web/app/u/[username]/page.tsx` lowercases the name. Re-verified with an all-capitals URL.

### 10. Deleting an account twice returns 500 (S3)

- **Repro:** `DELETE /me` twice with the same token (the token stays valid for up to an hour; in the app: a second tab that is still open).
- **Actual:** 200, then 500 (the auth user is already gone).
- **Fix:** `api/src/storage.service.ts` treats "already gone" as done. Re-verified: 200, 200; user, rows and photos gone.

### 11. No length limit on place and custom drink name (S3, needs migration)

- **Repro:** `POST /entries` with a 90,000-character `location` or `custom_drink_name` → 201. A friend's `GET /feed` then carries it: 193 KB for 40 rows. The form's place and drink-name fields have no `maxLength` either, so a pasted page of text would be stored the same way (read from the code, not tried in the browser). A whitespace-only `custom_drink_name` is accepted too (the form does not allow it). `night_outs.location` has no limit either.
- **Expected:** a limit, like `note` (140) and night name (80) have.
- **Not fixed:** it needs constraints. Proposed migration:
  ```sql
  alter table entries
    add constraint entries_location_check check (char_length(location) <= 120),
    add constraint entries_custom_name_check check (char_length(btrim(custom_drink_name)) between 1 and 120);
  alter table night_outs
    add constraint night_outs_location_check check (char_length(location) <= 120);
  ```
  Check existing rows first, and add `maxLength` to the matching inputs in `web/app/log/page.tsx` and `bar-picker.tsx`.

### 12. Long unbroken text makes the profile page scroll sideways (S4)

- **Repro:** log a drink whose name or place is a long string without spaces (a pasted URL; an 80-character night name is enough), then open the profile at 375 px.
- **Actual:** `document.documentElement.scrollWidth` 20763 on a 375 px screen. The feed wraps the same card correctly.
- **Fix:** `web/app/globals.css`: the wrap rule now applies to every entry card, not only the feed's. Re-verified: scrollWidth 360, nothing past the right edge.

### 13. Hydration error on your own profile when timezone lists differ (S4)

- **Repro:** run the web app on Node 20.11 (as web-B was) and load `/u/<you>` in Chrome 158.
- **Actual:** console: "Hydration failed because the server rendered text didn't match the client", in the timezone `<select>` of the account panel. Node 20.11 lists 428 zones, Chrome 418. React recovers by re-rendering, so the page still works.
- **Scope:** on Node 25.6 the lists match Chrome's, so the stack on :3000 does not show it today. It returns whenever the server's and a visitor's browser lists differ (another Node version, Safari, Firefox).
- **Fix:** `web/app/account-panel.tsx` renders only the saved zone on the server and the browser's list after hydration. Re-verified on the same Node 20.11 server: no error, 418 options, selection saved and kept after reload.
- **Onboarding too:** `web/app/onboarding/page.tsx` built its list the same way, and also rendered the server's own zone as the default. Both pages now use one pair of hooks in the new `web/lib/timezones.ts`. Re-verified on Node 20.11 with a full load of `/onboarding`: no console error, 418 options, the browser's zone preselected, a hand-picked zone saved.

### 14. "1 nights", "1 drinks" on the leaderboard (S4)

- **Fix:** `web/app/board/board.tsx`. Re-verified: "3 drinks · 1 night".

### 15. Avatar upload without a profile leaves an orphan file (S4)

- **Repro:** `POST /me/avatar` as a signed-in account with no profile (not onboarded yet, or deleted but still holding a token) returned 201 and stored `<id>/avatar.jpg`. For a deleted account nothing ever removed it. No screen reaches this.
- **Fix:** `api/src/profiles.controller.ts`: when no profile row was updated, the file is removed again and the answer is 404. The mock in `api/src/profiles-avatar.spec.ts` follows the one extra call in the chain. Re-verified: 404 and no object in storage; with a profile, 201.

### 16. Rate-limited comment says "Could not save. Try again." (S4)

- **Repro:** post 16 comments in a minute: the 16th got 429 and the generic message.
- **Fix:** `web/app/comments.tsx` shows the error's own message, as the other forms do. Re-verified: "Slow down a moment, then try again.", draft kept.

### 17. Your own id in capitals is treated as a stranger (S4)

- **Repro:** `GET /entries?user_id=<own id in capitals>` and `/profiles/<ID>/stats` → 403. The web app never sends capitals.
- **Fix:** `api/src/visibility.ts` lowercases the id before the "is it me" test. Re-verified: 200 for yourself on entries, stats and achievements; a stranger still gets 403.

## Observations (not bugs, or design decisions)

- **A gapless double tap can send a write twice.** On a profile, two clicks on "Add friend" with no gap between them (Playwright `mouse.click` twice) send `POST /friendships` twice: 201, then 409. The end state is right (one request), and with the bug 7 fix the page then shows "Already friends, or a request is pending." under a request that was in fact sent. With 120 ms between the taps (a quick human double tap) only one request goes out. The third-pass patch de-duplicated identical in-flight writes inside `web/lib/api.ts`, the one function every client call goes through; the fourth pass removed that, because a client-wide cache is a large change for something this unlikely. Not fixed.

- On a profile, a second tap about 120 ms after "Add friend" can land on "Request sent · tap to cancel", which has taken the button's place, and cancel the request just sent (`POST` 201, then `DELETE` 200). Seen only on localhost, where the answer and the refetch take a few milliseconds; on a real connection the button is still disabled at that point. Making cancel a two-tap action would close it; that is a design choice and was not made.

- A deleted user's token keeps working until it expires: 18 of 25 GETs returned 200 with empty data, none leaked anything, `POST /me` is 400.
- `GET /profiles/:username` returns `user_code` and `timezone` to any signed-in user.
- A signed photo URL fetched before an unfriend still loads afterwards (valid for up to 1 hour).
- `comment_count` includes comments a block hides. With more than 200 comments the API returns the oldest 200.
- The leaderboard uses the viewer's week for everyone, so two friends in different timezones can see different numbers for the same person.
- The rate limit is per IP, not per user: a second account on the same IP is limited too.
- `leaderboard_opt_in: "yes"` or `1` is accepted and coerced; a number or object as `custom_drink_name` is stored as text.
- A photo of exactly 5 MB is refused (the limit is exclusive).
- Offline: tapping "Log it" shows "Saving…" until the connection returns, then saves once. There is no "you are offline" text.
- "From friends" says "Add friends to see what they recommend" even when you have friends with nothing recommended.
- After "Delete account" the browser's sign-out call gets a 403 (console only).
- Unmapped query failures are logged with their bound values, so a 90 KB field lands in the server log.
- `api/test/e2e.mjs` has no localhost guard (it targets the linked project by design), and its `makeUser` comment promises a `password` it does not return.

## Candidates disproved

- **Double accept and the `P0001` trigger:** six accepts at once give one 200 and five 404s, no 5xx. Accept racing cancel and accept racing block (four rounds each) never leave a friendship behind a block.
- **Duplicate rows:** five identical saves with the same client id make one entry and one night; five identical friend requests, A→B racing B→A, and five saves of one drink name each make one row.
- **Orphans:** deleting an entry while a friend comments and reacts leaves no comments or reactions; an upload racing a delete leaves no object; four uploads at once leave exactly one object, the linked one.
- **Forged tokens:** no header, empty, garbage, `alg: none`, HS256 signed with the local default secret, swapped `sub`, flipped signature byte, the service key: all 401.
- **Reading or changing someone else's data:** a stranger and a blocked user were refused (403/404) on every read and write against another user's entries, photos, comments, nights, stats, achievements and friendship rows, and the owner's row was byte-identical afterwards. A friend cannot edit, delete or re-photo an entry. Client-supplied `photo_path`, `user_id`, `avatar_url`, `user_code` and a borrowed night id are ignored or refused. All 15 existing users: 403 on entries, stats and achievements.
- **Script injection:** `<script>` and `<img onerror>` in drink names, places, notes, night names and comments render as text in the feed, profile, comments and night page; no dialog, no injected element.
- **Fake photos:** a PNG named `.jpg`, text or HTML typed `image/jpeg`, zero bytes: 400. Over 5 MB: 413. The form refuses a `.txt` ("Choose an image file.") and, for a fake `.jpg`, saves the entry and says "Entry saved, but photo failed…", after which removing the photo and retrying saves once.
- **Bar menus:** no model call was possible or made; `bar_menus` and `bar_menu_items` are byte-identical.

## Tested and found solid

- **Existing suites on stack B:** `test:e2e` 152/152, `audit.e2e.mjs` 41/41, `collection.e2e.mjs` 102, `bars.e2e.mjs`.
- **Browser, 375×812 and 1280×800:** OTP sign-up through Mailpit (wrong code first), onboarding (invalid, taken and valid usernames, double tap), first drink from the catalog, custom drink with emoji and accents, bar search and picking a bar with a cached menu, tapping a menu drink, rating, a 140-character note, a new night out with quotes and HTML in its name, a 7.3 MB photo (compressed to 1600×1067 and shown), edit, delete, feed with 40 cards, reactions and comments from a second signed-in person seen after a refresh, friend request by username, invite link, accept, unfriend, block, unblock, profile, achievements, history search, collection (save, tried, passport, friend picks), bingo at 0, one line ("Bingo!") and full card ("Full card!"), board week and month, weekly and yearly recap, both recap images (200, PNG), night page as friend and as stranger, sign out, delete account.
- **Impatient use:** double taps on save, accept, add friend, react and comment each left the right end state (one entry, one request, one friendship). A gapless double tap could send the request twice, with the second failing (409 or 404); see Observations. Back after save, back to a deleted entry, a refresh mid-save and a cleared session mid-page all ended somewhere sensible with a readable message.
- **No horizontal scroll at 375 px** on any page except bug 12. No request left `localhost:3100`, `localhost:3101` or `127.0.0.1:54321`.
- **Time:** week, month and year edges (one second before, at, one second after) agree across recap, leaderboard, stats and bingo in Los Angeles, Kiritimati and Pago Pago. 14 simulated rollover and DST instants match hand-computed values. Nights out across both 2026 DST nights are right.
- **Paging:** the feed cursor returns each of 25 rows once with 20 in the same minute; `limit` caps at 100.
- **Bingo:** 16 unique squares, stable, different per user, equal to `pickCard`, marked by id and by a custom name with odd case and spacing, not by a friend's drink or by one a second before the month starts; kept across a timezone change.
- **Rate limits:** all 22 limited routes start refusing within one request of their limit (the reaction route allowed 58 of 60 in the first burst and 60 of 60 when repeated on clean counters); the global limit at 300; a fake `X-Forwarded-For` changes nothing; reads keep working; everything recovers after 60 seconds; a realistic night (12 drinks with photos, 20 reactions, 10 comments in 5 minutes) got no 429.

## Could not test

- A live rollover of the week, month or year (simulated with literal instants and backdated entries).
- Real camera capture, "Use my location", a real bar-menu lookup, anything hosted (Render, SMTP, hosted OTP templates).
- Safari and Firefox (Chromium only).
- Signing in as an existing local user (off limits by design).

The expired token was reached after all: a token issued at 03:02:41Z, replayed at 04:04:20Z (61.5 minutes old), got 401 on `/me` and `/feed`.

## What was done differently from the plan

- **Fixes are a patch, not edits in `optimistic-bell-0bc833`.** Editing another worktree's files is blocked for this session. The fixes were applied to a scratch copy, run as a third stack (API on :3102, web on :3103 with `next dev --webpack`, because Turbopack refuses a symlinked `node_modules`), re-verified there, and exported. Both extra processes were stopped.
- **Fix checks ran on the scratch copy** (commit `294757a` plus the final patch): API `tsc --noEmit -p tsconfig.build.json`, `lint:check`, 47 unit tests, `npm run build`; web `lint`, 74 unit tests, `next build --webpack`, `tsc --noEmit`; `test:e2e` 152/152 and `audit.e2e.mjs` 41/41 against the patched API. They have not been run inside `optimistic-bell-0bc833`, because the patch is not applied there.
- **`npx tsc --noEmit` in `web/` fails on a fresh checkout** (`Cannot find name 'PageProps'` / `'LayoutProps'`) until the first `next build` or `next dev` has generated `.next/types`. That is how the repo behaves without the patch too.
- **The web unit tests need Node 25.6 too.** `npm run test` in `web/` on the shell's default Node 20.11.1 does not start (`ERR_REQUIRE_ESM`, 11 errors, no tests); on 25.6.0 it is 74 of 74. That is how the repo behaves without the patch.
- **`next build` is not local-only.** `web/app/layout.tsx` uses `next/font/google`, so a build fetches from `fonts.googleapis.com`. The builds run in the earlier passes and by the checkers therefore contacted one host outside localhost (a font download; no app data is sent). A checker also saw two builds fail inside that font loader and pass after `rm -rf .next`; the patch does not touch the layout or fonts. The fourth pass ran no build.
- **API-B ran on Node 25.6** (the same as the stack on :3001). On the shell's default Node 20.11 it will not start (`jose` is ESM-only). Web-B ran on Node 20.11, which is what exposed bug 13.
- **Probe scripts** were written under `optimistic-bell-0bc833/api/test/battle/` as planned until the block became known; later ones lived in the scratch copy. That folder is removed.
- **Pool profiles were inserted directly** instead of through `POST /me`, so the 60-second wait after creating the pool was not needed.
- **The 305-request test of the global limit** was sent 50 at a time. All 305 at once overflowed the listen backlog and reset connections, which is a limit of the test client, not of the API.
- **`e2e.mjs` was not given a localhost guard** (it targets the linked project by design).

## Second pass

A review of the first patch found these, and the patch now differs as follows:

- Rename redirect used the text field, not the saved name (bug 2): fixed.
- `UNDEFINED_VALUE` mapped to 400 for every query, hiding server mistakes from the log (bug 3): mapping removed, `POST /blocks` guarded instead.
- Hydration fix covered the account panel only (bug 13): onboarding fixed with the same hooks.
- Bugs 15, 16, 17 were left unfixed without a reason the plan allows: fixed.
- Bug 8 was fixed at the symptom (one `maxLength`): fixed where the raw text reached the screen.
- An entry already dated in the future could not be edited (bug 4): fixed in the form. (Gone in the fourth pass, with the rule that caused it.)
- "Double taps each did the thing once" was too strong: reworded above.

Not changed, and why:

- **The fixes are still a patch.** The hook that refuses writes to another worktree is still in force, and applying the patch through the shell would be doing the refused thing another way. One command applies it (top of this file).
- **`docs/battle-test-fixes.patch` is a file the plan did not ask for.** It exists only because of the point above; delete it once applied.
- **Future-dated drinks refused, and two-tap delete:** both kept in the second pass, both marked as judgement calls. (The third pass removed two-tap delete.)

## Third pass

A check of the second-pass patch found these, and the patch and this report now differ as follows:

- **A duplicate "Add friend" on a profile showed "A value is too long, missing or not allowed."** (bugs 7 and 8 together): fixed in both places. `web/lib/api.ts` no longer uses that sentence for a duplicate, and the profile page uses the friends page's wording.
- **The gapless double tap was filed under "solid" with no status:** it became bug 18, fixed in `web/lib/api.ts`. (The fourth pass removed that fix; it is an observation now.)
- **Two-tap "Delete entry" went beyond fixing a defect** (bug 5): removed from the patch, reported as a design decision.
- **Refusing future-dated drinks** (bug 4) was flagged the same way: kept, with the reason and the one-line way to loosen it written under bug 4. This one is yours to overrule. (The fourth pass removed it: bug 4b.)
- **11 leftover `verify-*@example.com` users:** deleted. All 11 were recorded by id and email in the checking pass's own pool file (`verify-pool.json` in its scratch copy), had no storage objects, and were deleted by id through the local GoTrue admin endpoint. The database is back at the baseline counts.
- Checks after the change, on the scratch copy (`294757a` plus the final patch): web `lint`, `tsc --noEmit` and 74 unit tests pass; the browser steps above. The API half of the patch is unchanged from the second pass. `git apply --check` of the final patch passes against `optimistic-bell-0bc833`.

Still not as the plan asked, and why:

- **The fixes are still a patch, not edits in `optimistic-bell-0bc833`,** for the reason given under "Second pass". So Step 9's checks have still not been run inside that worktree, and this worktree still holds a third untracked file (the patch).
- **Nothing listens on :3000 or :3001.** The plan forbids restarting that stack, so it was left down. Who stopped it is still not known.

## Fourth pass

A check of the third-pass patch found these, and the patch and this report now differ as follows:

- **The `logged_at` check could be bypassed and could refuse valid times** (bug 4): it compared with JavaScript's `Date.parse` while Postgres stores its own reading of the string. Replaced by `isfinite(logged_at)` returned from the insert or update itself.
- **Refusing future-dated drinks was a product rule nobody asked for** (flagged in the third pass too): removed. It is bug 4b now, reported only. The form hunk that sent `logged_at` only when "When" changed existed to work around that rule and is removed with it.
- **The in-flight de-duplication in `web/lib/api.ts`** (was bug 18): removed, moved to Observations.
- **The md5 comparison was missing from the final-state proof:** rerun, see "Cleanup proof".
- **Node version for the web tests, and the build's font download:** written under "What was done differently".
- Checks after the change, on the scratch copy (`294757a` plus the final patch, Node 25.6): API `tsc --noEmit -p tsconfig.build.json`, `lint:check`, 47 unit tests; web `lint`, `tsc --noEmit`, 74 unit tests; `test:e2e` 152/152 and `audit.e2e.mjs` 41/41 against the patched API on :3102; the `logged_at` probe under bug 4. `git apply --check` of the final patch passes against `optimistic-bell-0bc833`. The two web hunks that were removed put `web/lib/api.ts`'s `api()` and the log form's `logged_at` line back to what `294757a` has, so no browser round was rerun in this pass.

Still not as the plan asked, and why:

- **The fixes are still a patch.** Tried again in this pass: an edit to `optimistic-bell-0bc833/api/src/entries.controller.ts` was refused by the same hook. So Step 9's checks have not run inside that worktree, and this worktree still holds the patch as a third untracked file.
- **Nothing listens on :3000 or :3001.** Still down, still not restarted, cause still unknown.

## Cleanup proof

**State when the run ended (20:04 PST):**

Row counts, before and after:

| Table | Before | After |
|---|---|---|
| auth.users | 15 | 15 |
| profiles | 15 | 15 |
| entries | 40 | 40 |
| friendships | 9 | 9 |
| reactions | 11 | 11 |
| comments | 1 | 1 |
| blocks | 0 | 0 |
| saved_drinks | 0 | 0 |
| night_outs | 5 | 5 |
| bar_menus | 5 | 5 |
| bar_menu_items | 66 | 66 |
| bars | 54013 | 54013 |
| drinks | 237 | 237 |
| storage.objects | 6 | 6 |

- md5 over the 15 original users' rows in every table, and over all of `bar_menus`, `bar_menu_items`, `drinks` and `bars`: identical to the baseline.
- 18 throwaway users were created and recorded by id; 13 were deleted by id at the end and 5 were already gone (the browser's "Delete account" and the `DELETE /me` tests). None remains, and no user exists that is neither original nor one of these.
- Nothing listens on 3100, 3101, 3102 or 3103. At 20:04 the stack you were using was as it was: :3001 pid 89382 (child of `nest start --watch`, pid 89374) and :3000 pid 89415, the same pids as before the run.
- `git status` in `optimistic-bell-0bc833`: only `.claude/plans/drink-bingo.md`, as before; no diff. In this worktree: the plan, this report and the patch (one file more than the plan's "only the plan and the report"). No commit, branch or stash was made in either.
- Left behind on purpose: `api/dist/` and `web/.next/` in `optimistic-bell-0bc833` (build output of the two dev servers, both ignored by git).

**State at the second pass (23:50 PST). Two things differed from the above, neither made by the run or by the second pass:**

- **11 extra users were in the local database (removed in the third pass, see below).** Emails `verify-a-*`, `verify-b-*`, `verify-c-*`, `verify-bra-*`, `verify-brb-*@example.com`, usernames `vf_*`, created 20:16 to 20:25 PST, after the run ended, by an interrupted checking pass. They bring 13 entries, 3 friendships, 3 blocks and 1 night out. Counts now: auth.users 26, profiles 26, entries 53, friendships 12, reactions 11, comments 1, blocks 3, saved_drinks 0, night_outs 6, bar_menus 5, bar_menu_items 66, storage.objects 6. The 15 original users are all present. They were left alone, because the rule is to delete only users one created and recorded. To remove them, delete these ids through the local GoTrue admin endpoint (rows cascade):
  `8dd32627-2518-44a1-89ea-8d18627af057`, `a1df383d-082c-4c04-8bd6-ff1e32651abf`, `71cc75de-8a14-46f3-9e18-93204d108eb0`, `8bbe7940-34de-48bd-8eec-d0f60bd1c929`, `f6b615bd-acf9-49c1-9b4b-abec1efc9c19`, `4a77fa63-7157-460b-bdfb-83c3781cc31b`, `32a85652-212c-418e-baf9-0bdae624318b`, `14604d5d-53be-482a-99f6-520359571fa2`, `f051f7c8-8053-451e-8c6f-8e0da12d0268`, `70e299a7-330b-499f-8251-483a137d56cd`, `6fa64c1d-c1e2-4f20-afa0-fff995b11459`
- **Nothing is listening on :3000 or :3001.** By 23:29 PST pids 89374, 89382 and 89415 no longer existed. Nothing in this run or the second pass stopped them; who did, and when in those 3.5 hours, is not known.
- The second pass created three users of its own (`fix-*@example.com`) plus two each for `test:e2e` and the audit suite, and all are deleted: the counts before and after it are the same 26 / 53 / 6 (users / entries / storage objects). Its two servers (3102, 3103) are stopped, `.playwright-mcp/` is removed, and the Playwright profile is signed out.

**State now (third pass, 00:10 PST on 2026-12-11):**

- Row counts equal the "Before" column above in every table that was counted: auth.users 15, profiles 15, entries 40, friendships 9, reactions 11, comments 1, blocks 0, saved_drinks 0, night_outs 5, bar_menus 5, bar_menu_items 66, storage.objects 6. The md5 comparison was not rerun in this pass (the baseline file is gone); the second pass found the 15 original users all present.
- The third pass created three users of its own (`fix3-*@example.com`) and deleted them by id (200 each). Its two servers (3102, 3103) are stopped, `.playwright-mcp/` is removed, and the Playwright profile is signed out.
- Nothing listens on 3000, 3001, 3100, 3101, 3102 or 3103. The stack on :3000/:3001 is still down, as found.
- `git status`: this worktree has the plan, this report and the patch; `optimistic-bell-0bc833` has only `.claude/plans/drink-bingo.md` and no diff.

**State now (fourth pass, 00:27 PST on 2026-12-11):**

- A checking pass left a snapshot taken at 20:16 PST, twelve minutes after the run ended and before that pass created any user (`verify-baseline.json` in its scratch copy): the 14 row counts, the 15 user ids, and md5 over every row of `entries`, `profiles`, `bar_menus` and `bar_menu_items`. Rerun read-only now, with the same queries: identical in all of them. It is not the run's own baseline file (that is gone), so tables it did not hash (friendships, reactions, comments, night_outs, `auth.users` columns) are compared by count only.
- The fourth pass created one user (`fix4-*@example.com`) plus two each for `test:e2e` and the audit suite; all are deleted (its own by id, 200, 0 remaining), and the snapshot was identical before the probe, after it, and after the two suites.
- Its one server (:3102) is stopped. No browser was used. Nothing listens on 3000, 3001, 3100, 3101, 3102 or 3103.
- `git status`: unchanged from the third pass in both worktrees.
