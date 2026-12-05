# Achievements: six categories, six ranks, computed on read

Worktree: `/Users/jojo/personal/Nomikai/.claude/worktrees/achievements` (branch `feat/achievements`, cut from main). All paths below are relative to it. The PRD `docs/feature/achievements.md` is the source of truth.

## Goal

A member's profile shows an Achievements section (six categories, each with a drawn icon badge, rank name, progress text, progress bar and six rank dots) and a "Level N" (0 to 36) beside the username; accepted friends see the same. Counts come from one new read-only endpoint, `GET /profiles/:id/achievements`, with ladders and copy in `web/lib/achievements.ts`. After logging a new drink, the "Logged" screen shows a line such as "Explorer: Mixologist. Ten different drinks." for each rank just reached, and a failing achievements request never delays or blocks the entry write.

No table, migration, dependency or env var.

## Assumptions and open questions

None of these block the build; each has a default.

1. **Weeks have no 4am shift.** The PRD says "distinct ISO weeks, in the profile timezone" and gives the 4am rule only for nights, so the plan uses `date_trunc('week', logged_at at time zone tz)`. A 2am Monday drink counts toward the new week for Regular but Sunday's night for Night owl. Subtracting `interval '4 hours'`, as recap and leaderboard do, is a one-token change.
2. **The "toast" is an inline message on the "Logged" screen.** The app has no toast pattern and no toast library. The message stays until Log another / Edit details / Done; there is no timer or floating element.
3. **Only new entries trigger it.** Editing an entry (for example adding a rating) can raise a rank but shows nothing.
4. **Several ranks at once show one line each.** A first-ever entry with a place and rating reaches five Novice ranks.
5. **Counts are fetched inside the create mutation, before and after the write, not by a mounted query.** `web/test/log-search.test.tsx` mounts the log page without mocking `api`, so a mounted query would hit the real client. The cost is two small GETs around the POST, both hidden behind the optimistic "Saving…" screen.
6. **The two count fetches never retry.** `web/app/providers.tsx:18-20` sets a default `retry` function (3 retries, 429 excepted), and `fetchQuery` only forces `retry = false` when retry is undefined (`@tanstack/query-core/build/modern/queryClient.js:161`). Without an explicit `retry: false`, a failing GET would hold the POST for about 7s of backoff and add another 7s after it. With it, a failed GET resolves to `null` at once, the entry saves, and no unlock line shows.
7. **Known limits:**
   - If the entry saves but the photo upload fails, the form comes back and the retry shows no unlock line, because the entry is already counted.
   - A GET that hangs without failing (no response at all) still delays the POST until the browser gives up. `api()` has no timeout today and this plan does not add one.
8. **Copy is mine where the PRD gives only one example.** Number words, units and first-rank hints are listed in step 3; change them freely.
9. **Deploy order:** if web deploys before the API, the endpoint 404s; the section and unlock lines do not render and logging is not slowed (one failed GET each side of the POST, no retries, per item 6).

## Steps

### 0. Green baseline for the type check

No source change. A fresh worktree has no `web/next-env.d.ts` and no `web/.next`, so `npx tsc --noEmit` fails with four `Cannot find name 'PageProps'` / `'LayoutProps'` errors before any edit.

- Run `cd web && npx next typegen` (Next 16.3.2). It writes only gitignored files.

verify: on the untouched tree, `cd web && npx tsc --noEmit` exits 0 and `git status --short` still shows only `?? docs/feature/achievements.md`. If `next typegen` is unavailable or tsc is still red, do not use the standalone tsc gate at all: replace every `npx tsc --noEmit` below with `npm run build`, which type-checks.

### 1. Endpoint

File: `api/src/profiles.controller.ts`.

- Add `friendships` to the `./db/schema` import.
- Directly after `stats` (ends line 191), add `@Get('profiles/:id/achievements') async achievements(@UserId() viewerId: string, @Param('id') id: string)`.
- First line: `await assertCanSee(this.db, viewerId, id);`.
- Then the same select shape as `stats` (`from(entries).innerJoin(profiles, eq(profiles.id, entries.userId)).where(eq(entries.userId, id))`, return `row`), with `sql<number>` fields:
  - `drinks`: copy line 184, `count(distinct nullif(btrim(${entries.normalizedDrinkName}), ''))::int`
  - `places`: `count(distinct nullif(lower(btrim(${entries.location})), ''))::int`
  - `nights`: copy line 185
  - `weeks`: `count(distinct date_trunc('week', ${entries.loggedAt} at time zone ${profiles.timezone}))::int`
  - `friends`: `(select count(*)::int from ${friendships} where ${friendships.status} = 'accepted' and ${id}::uuid in (${friendships.requesterId}, ${friendships.addresseeId}))`
  - `rated`: `count(${entries.rating})::int`
- No GROUP BY, so a member with no entries still gets one row of zeros. The explorer ran this SQL raw against the local DB and it worked; the `::uuid` cast was needed there.

verify: `cd api && npm run build && npm run lint:check` exits 0. Behaviour is checked by step 2.

### 2. e2e cases

File: `api/test/e2e.mjs`, using the existing `check` and `api` helpers.

- After A's profile exists and before the first `POST /entries` (about line 125): A gets 200 and every one of `drinks, places, nights, weeks, friends, rated` is `0`.
- After the first entry is created (after line 146; Lager, 'Test Bar', rating 3): `drinks === 1`. Also assert `places === 1 && rated === 1 && friends === 0`.
- Next to the stranger stats check (lines 198-199): B gets 403.
- Next to the friend stats check (lines 244-245): B gets 200 and `friends === 1`.

verify:
- Start this worktree's API on a spare port: `cd api && PORT=3101 WEB_ORIGIN=http://localhost:3100 npm run start:dev`. Shell env beats `api/.env`.
- Confirm it is this worktree: `lsof -nP -iTCP:3101 -sTCP:LISTEN`, then `lsof -a -p <PID> -d cwd -Fn` must print `.../worktrees/achievements/api`.
- Confirm the target is local: `grep -E '^(DATABASE_URL|SUPABASE_URL)=' api/.env` shows 127.0.0.1.
- Run `cd api && API=http://localhost:3101 npm run test:e2e`. It must end with 0 failed and the four new lines `ok`.
- To see it fail first, run it before step 1: the new checks print FAIL.

### 3. `web/lib/achievements.ts` (new)

The only home for ladders, rank names, copy and icon data. Model it on `web/lib/recap.ts`.

- `RANKS = ["Novice","Apprentice","Mixologist","Expert","Master","Grandmaster"]`.
- `type Counts = { drinks: number; places: number; nights: number; weeks: number; friends: number; rated: number }`.
- `isCounts(x): x is Counts` is true only when `x` is a non-null object and `typeof x.drinks === "number"`. This single guard keeps existing test mocks (stats-shaped object, `null`, `[]`) from rendering anything.
- `CATEGORIES`, in PRD order, with `LONG = [1,5,10,25,50,100]` and `SHORT = [1,2,5,10,25,50]`:

| key | name | ladder | unit (one / many) | first-rank hint |
| --- | --- | --- | --- | --- |
| drinks | Explorer | LONG | different drink / different drinks | Log your first drink |
| places | Bar hopper | SHORT | different place / different places | Log a drink with a place |
| nights | Night owl | LONG | night out / nights out | Log a drink on a night out |
| weeks | Regular | LONG | week with a drink / weeks with a drink | Log a drink this week |
| friends | Social | SHORT | friend / friends | Add your first friend |
| rated | Critic | LONG | drink rated / drinks rated | Rate a drink |

- `rankOf(count, thresholds)` returns `thresholds.filter(t => t <= count).length` (0 to 6). The rank name is `RANKS[rank - 1]`.
- `level(counts)` is the sum of the six ranks.
- `progressText(category, count)`:
  - rank 0: the hint
  - rank 6: "Top rank"
  - otherwise: `${count} of ${next} ${short unit} to ${RANKS[rank]}`, e.g. "14 of 25 drinks to Expert". The short unit drops "different": drinks, places, nights, weeks, friends, rated.
- `newRanks(before, after): string[]` returns `[]` unless both pass `isCounts`. For each category whose rank rose, it returns `${name}: ${RANKS[rank-1]}. ${WORD[threshold]} ${unit}.`, with `WORD = {1:"One",2:"Two",5:"Five",10:"Ten",25:"Twenty-five",50:"Fifty",100:"A hundred"}` and the singular unit at threshold 1. Example: "Explorer: Mixologist. Ten different drinks."
- Each category carries its icon as an array of SVG child specs, since the icons need `circle` and `rect` as well as `path`. Use exactly the six path sets from the task text. Add the comment `// handshake: Lucide, ISC` beside the Social one.

verify: step 4.

### 4. Unit test

File: `web/test/achievements.test.ts` (new).

- `rankOf` on LONG: 0 gives 0, 9 gives 2 (the 5 threshold), 10 gives 3 (the 10 threshold), 1000 gives 6.
- `level`: all zeros gives 0; all 100 gives 36.
- `newRanks`: drinks 9 to 10 gives `["Explorer: Mixologist. Ten different drinks."]`; identical counts give `[]`; `null` or `[]` as before gives `[]`.

verify: `cd web && npm test -- achievements` passes. Temporarily change `<=` to `<` in `rankOf`; the "10 gives 3" case must fail. Revert.

### 5. Profile section and level

File: `web/app/u/[username]/profile-view.tsx`.

- **Query**, next to the stats query (lines 83-92): `useQuery({ queryKey: ["achievements", profile.id], enabled: canSee, queryFn: () => api<Counts>(`/profiles/${profile.id}/achievements`) })`. Then `const counts = isCounts(q.data) ? q.data : null`. Existing mutations call `invalidateQueries()` with no key, so friend changes refresh it. This mounted query keeps the app's default retry; only the log page's fetches turn it off (step 6).
- **Level**, in the header (lines 162-167): when `counts`, render `<span className="kicker">Level {level(counts)}</span>` beside the "Friends" kicker.
- **Section**, after the stats grid (line 261), inside `.profile-overview`, when `counts`: an "Achievements" heading, then one row per category. Rows must fit about 288px, because the column is 320px at 1280px and wider.
- **Badge**: a 44px circle holding the SVG (`viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"`). Ring style comes from a seven-entry lookup by rank, tokens only, no hex:

| rank | ring and icon |
| --- | --- |
| 0 locked | `border border-dashed border-divider`, icon `opacity-40` |
| 1 Novice | `border border-divider`, icon `opacity-60` |
| 2 Apprentice | `border border-current` (text colour) |
| 3 Mixologist | `border border-accent text-accent` |
| 4 Expert | as 3, plus background `color-mix(in srgb, var(--color-accent) 12%, transparent)` and box-shadow `0 0 0 2px var(--color-bg), 0 0 0 3.5px var(--color-accent)` |
| 5 Master | `bg-accent text-bg` (same pairing as `.btn-primary`) |
| 6 Grandmaster | as 5, plus a double ring: `0 0 0 2px var(--color-bg), 0 0 0 3.5px var(--color-accent), 0 0 0 5.5px var(--color-bg), 0 0 0 7px var(--color-accent)` |

- **Dots**: six 4px dots under the badge, the first `rank` filled with `bg-current` and the rest outlined. The dot group gets `role="img" aria-label="Rank {rank} of 6"`.
- **Text**: `Explorer: Mixologist` in weight 800; at rank 0 just the category name with the whole row at `opacity-55`. Then `progressText` in `text-13`.
- **Bar**: a 4px `bg-divider` track with a `bg-accent` fill at `min(100, count / next * 100)%`, full at rank 6.
- Do not add any `role="status"` here: `web/test/profile-history.test.tsx:112` expects exactly one.

verify: `cd web && npm test && npm run lint && npx tsc --noEmit` exits 0 (tsc is meaningful only after step 0). `profile-history` and `photos` must stay green without editing their mocks, which is what `isCounts` is for. The visual check is in the test plan.

### 6. Unlock message on the log page

File: `web/app/log/page.tsx`. No new state and no new mutation callbacks: the unlock lines are the mutation's return value.

Why the return value: in the installed `@tanstack/query-core` (`build/modern/mutation.js` lines 106-112), `onSuccess` is awaited, then `onSettled`, and only then is success dispatched. `createEntry.onSettled` (line 296) returns `queryClient.invalidateQueries()`, so `createEntry.isPending` (line 313, which drives "Saving…" on line 423) stays true through a full round of refetches. Anything set from `onSuccess` would paint while the kicker still says "Saving…". `createEntry.data` is set in the same dispatch that clears `isPending`, so the lines and "Logged" appear together.

- Add a local helper next to the mutation:

  ```ts
  const fetchCounts = () =>
    queryClient
      .fetchQuery({
        queryKey: ["achievements", userId],
        queryFn: () => api<Counts>(`/profiles/${userId}/achievements`),
        staleTime: 0,
        retry: false,
      })
      .catch(() => null);
  ```

  - Same key as the profile.
  - `retry: false` is required, not optional. The app default in `web/app/providers.tsx:18-20` allows 3 retries with backoff (about 1s + 2s + 4s), and `fetchQuery` keeps that default unless `retry` is set. Without it, a 404, 5xx or network failure on the first GET would delay `POST /entries` by about 7s, during which closing the tab loses the entry.
  - Add a one-line comment saying so, e.g. `// retry: false — a failed count must not hold up the entry write`.
- In `createEntry.mutationFn` (lines 270-295):
  - first line: `const before = await fetchCounts();`
  - last line, after the photo `try/catch`: `return newRanks(before, await fetchCounts());`
  - Nothing else in the function changes. `newRanks` already returns `[]` for null, array or stats-shaped data.
- Do not add `onSuccess`, do not add `useState`, do not touch `resetForm`, `onSettled` or `onError`. Do not move the logic into a callback later; the order above is the reason.
- On the `saved` screen, under the drink name `</h2>` (after line 426), add `<div aria-live="polite">` holding `createEntry.data?.map(...)`: one `<p key={line} className="mt-3 rounded-md border border-accent px-3 py-2 text-13 text-accent">` per string. Use `aria-live` rather than `role="status"`, so the existing status kicker stays the only status element. Do not repeat the word "Logged": `photos.test.tsx:162` looks for it.
- Clearing is already handled: `resetForm` calls `createEntry.reset()` (line 390), and "Edit details" navigates to `/log?id=…`, which remounts `LogForm` because it is keyed by `editId` (line 100).
- Leave `saveEdit` untouched.

verify:
- `cd web && npm test && npm run lint && npx tsc --noEmit` exits 0. Watch `photos.test.tsx` (api mock returns `[]` for the new path, so no lines render) and `log-search.test.tsx` (api unmocked; it must not start making network calls on mount, which holds because nothing is fetched until submit).
- `git diff web/app/log/page.tsx` must contain no `useState` and no `onSuccess` addition, and `grep -n "retry: false" web/app/log/page.tsx` must print one line inside `fetchCounts`.
- The vitest suites cannot catch a missing `retry: false`, because their test clients already set `retry: false`. The real checks are browser check 3 (happy path and "Saving…" ordering) and browser check 5 (failing GET does not delay the POST).

### 7. Docs

- `docs/FEATURE_MAP.md`:
  - Item 2 (lines 37-40) becomes `**2. Achievements (S): shipped**` plus two or three lines in the style of items 1 and 5: six categories on six shared ranks, computed on read by `GET /profiles/:id/achievements`, ladders in `web/lib/achievements.ts`, profile section plus level plus unlock message, no table.
  - The Shipped table's Profile row becomes "Stats, achievements, history search, avatar".
  - "Last updated" becomes 2026-12-04.
- `docs/feature/achievements.md` line 3 becomes "Status: built on feat/achievements, not yet merged. FEATURE_MAP item 2. Issue #96."

verify: `git status --short` lists exactly these and nothing else:
- modified: `api/src/profiles.controller.ts`, `api/test/e2e.mjs`, `web/app/u/[username]/profile-view.tsx`, `web/app/log/page.tsx`, `docs/FEATURE_MAP.md`
- new: `web/lib/achievements.ts`, `web/test/achievements.test.ts`, `docs/feature/achievements.md`

(`web/next-env.d.ts` and `web/.next/` from step 0 are gitignored and must not appear. If `web/AGENTS.md` shows as modified, `next dev` rewrote its own block; restore it with `git checkout web/AGENTS.md`.)

## Test plan

Everything is local. Ports 3000 and 3001 belong to another worktree (`confident-dirac-b2a71a`) and lack this code; do not use or stop them.

**Static gates**
- Step 0 first: `cd web && npx next typegen`, otherwise tsc is red for unrelated reasons.
- `cd api && npm run build && npm run lint:check && npm test`
- `cd web && npm run lint && npx tsc --noEmit && npm test && npm run build`
- No install is expected. If one is ever needed, use `npm_config_cache=<writable dir> npm install`, because plain `npm install` fails on root-owned `~/.npm`.

**API and e2e**
- As in step 2: API from this worktree on 3101, the `lsof` cwd check, then `API=http://localhost:3101 npm run test:e2e` with 0 failed.

**Web from this worktree**
- `cd web && NEXT_PUBLIC_API_URL=http://localhost:3101 npx next dev -p 3100`. The API must have been started with `WEB_ORIGIN=http://localhost:3100`, since CORS allows one origin.
- Confirm with `lsof -nP -iTCP:3100 -sTCP:LISTEN` then `lsof -a -p <PID> -d cwd -Fn`, which must print `.../worktrees/achievements/web`.
- In the browser network panel, the achievements request must go to `localhost:3101` and return 200. If it goes to 3001, the env override did not take; stop and fix before continuing.

**Browser check** at `http://localhost:3100`
1. Create two confirmed throwaway users on the local stack the way `makeUser` in `api/test/e2e.mjs` (lines 40-52) does: `POST http://127.0.0.1:54321/auth/v1/admin/users` with `email_confirm: true` and the key from `api/.env`. Sign in by password at `/login` and finish onboarding.
2. Zero state: `/u/<username>` shows "Level 0" and six greyed rows with dashed rings, no dots filled, and each first-rank hint.
3. Log one drink with a place and a rating at `/log`. "Saving…" turns to "Logged", and in that same paint five lines appear: Explorer, Bar hopper, Night owl, Regular and Critic at Novice, including "Explorer: Novice. One different drink." This fails if nothing appears, or if any line is visible while the kicker still says "Saving…" (throttle the network to "Slow 4G" to make the window wide enough to see). The network panel shows the order: GET achievements, POST entries, GET achievements.
4. Press "Log another": the lines are gone. Log the same drink again with the same place and no rating: no line appears.
5. **Failing achievements request does not hold up the write.** On `/log`, block the achievements request (devtools "Block request URL" with pattern `*/achievements`, or in Playwright `page.route('**/achievements', r => r.abort())`), clear the network panel, and log a new, different drink.
   - Pass: "Logged" appears about as fast as in check 3, no unlock line shows, and the network panel has exactly one failed achievements GET before `POST /entries` and exactly one after it.
   - Fail: more than one achievements attempt on either side of the POST, or a gap of a second or more between the first failed GET and the POST. That means `retry: false` is missing.
   - Unblock the request, reload, and confirm the entry is on the profile.
6. The profile now shows five Novice rows with one dot each, Social still locked, "Level 5", and the drink count from the endpoint (2 distinct drinks after checks 3 to 5, so "2 of 5 drinks to Apprentice"). The numbers must match the endpoint's JSON in the network panel.
7. Keep logging different drinks. The fifth distinct one shows "Explorer: Apprentice. Five different drinks."
8. Friend view: the second user sees no section before friending. After accepting the friendship, the second user sees the same section and level on the first user's profile, and the first user's Social becomes Novice.
9. Look: check at phone width and at 1280px or wider, in light and dark (emulate `prefers-color-scheme`). To see ranks 3 to 6, temporarily lower the thresholds in `web/lib/achievements.ts`. Confirm Expert shows a tint plus one ring, Master a solid fill with a readable icon, and Grandmaster a double ring. Revert, then `git diff web/lib/achievements.ts` must show the PRD ladders.
10. Cleanup:
    - Stop the two servers started here.
    - Delete the two throwaway users through the local admin API.
    - If the Playwright MCP was used, delete `.playwright-mcp/` and any screenshots after confirming with `git status` that they are untracked.

## Out of scope

- A toast when editing an entry.
- A floating or auto-dismissing toast component.
- A request timeout in `api()` for a GET that hangs without failing.
- Changing the app-wide retry default in `web/app/providers.tsx`.
- Push notifications, feed posts, an achievements leaderboard, secret badges, and the PRD's "later" categories.
- Stored unlock dates or any table.
- `bar_id`-based places.
- Changes to `globals.css`, `page.tsx`, the schema, or existing test mocks.
- Fixing the fresh-worktree tsc failure in the repo (for example committing `next-env.d.ts` or adding a typegen script); step 0 only generates the ignored files locally.
- Commits and PRs. If a commit message is drafted later, leave off the Claude co-author trailer.
- Anything on the hosted Supabase project or the other worktree's servers.