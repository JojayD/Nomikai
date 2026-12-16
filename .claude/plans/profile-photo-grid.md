# Photo grid on member profiles (FEATURE_MAP item 6)

## Goal
On `/u/[username]`, the owner and accepted friends see a newest-first grid of that member's drink photos, 12 at a time. Tapping one opens the full, uncropped photo in a new tab. Entries without a photo never appear. Strangers, pending requesters and blocked users see no grid and get 403 from the API. One optional query param and one small component: no new endpoint, table, migration, dependency or env var.

## Assumptions and open questions
Confirmed by the user: tapping a photo opens the photo itself (no dialog).

Defaults:

| Point | Default |
| --- | --- |
| Position | First child of `.profile-history`: top of the right column on wide desktop; below achievements and above the history search otherwise |
| Layout | Square tiles, 3 columns on mobile, 4 from 1024px |
| Paging | 12 first, then a "Load more photos" button |
| No photos | The whole section is hidden |
| Search and "Recommended only" | Affect the history only, not the grid |
| Failed or missing photo | Tile is plain text "Photo unavailable" with the drink name, not a link. The history card below already offers "Retry photo", which refetches the grid too |
| Refresh after log, edit, delete | Already handled: those actions call `invalidateQueries()` with no key |

Known limits, accepted:
- Tiles download full-size JPEGs (up to about 500 KB); the bucket has no thumbnails. The history signs its own URLs, so a photo shown in both can download twice.
- A signed URL already handed out works for up to an hour after an unfriend. History behaves the same.
- Offset paging can skip or repeat a photo if a drink is added between pages. History does the same.
- If web deploys before the API, the old API ignores `photos` and the grid may briefly show "Photo unavailable" tiles.

Working tree: branch `feat/profile-photo-grid`, cut from `origin/main`. Leave these untracked files alone: `.claude/plans/battle-testing.md`, `docs/battle-test-findings.md`, `docs/battle-test-fixes.patch`. Do not commit.

## Steps

**1. API: `photos=true` filter on `GET /entries`**
File: `api/src/entries.controller.ts`
- Add `@Query('photos') photos?: unknown` to `list()`. Validate it exactly like `recommended`: anything other than `'true'` is 400, including repeated params.
- Add `photos === 'true' ? isNotNull(entries.photoPath) : undefined` to the existing `and(...)`; import `isNotNull`.
- Leave `assertCanSee`, ordering, paging and signing as they are.

verify: `npm run lint:check && npm test && npm run build` in `api/`, plus step 2.

**2. API e2e checks, with no new `POST /entries` calls**
File: `api/test/e2e.mjs`. The script is already close to the 30 per minute `POST /entries` limit, so reuse existing fixtures.
- Before friendship: stranger gets 403. Between A's request and B's accept: B gets 403. After block: 403.
- In the search section, upload the fixture JPEG to `cafeId` (older) and `lastNightId` (newest), with a fresh FormData each, checking each upload's status first. Then:
  - `photos=true` returns exactly `[lastNightId, cafeId]`, each with a signed `photo_url`.
  - `limit=1` at offsets 0, 1, 2 returns newest, older, nothing.
  - Friend B gets the same list (before the unfriend step).
  - `photos=false` gives 400.

verify: `npm run test:e2e` against the local stack reports 0 failed. Temporarily removing the `isNotNull` line must make the mixed-fixture check fail; put it back.

**3. Web: share the history's access-denial handling**
File: `web/app/u/[username]/profile-view.tsx`
- Move the existing `api(...).catch(...)` block out of the history `queryFn` into a local `fetchEntries(params, signal)`. It adds `user_id`, calls `/entries`, and on 401/403 does what it does now. Use it in the history query; history behaviour must not change.

verify: `npm test` in `web/` passes with no test edits at this point.

**4. Web: the grid component**
New file: `web/app/u/[username]/photo-grid.tsx`. Render it as the first child of `.profile-history` as `{!accessDenied && <PhotoGrid … />}`, passing `viewerId`, `profileId` and `fetchEntries`.

Query
- `useInfiniteQuery`, key `["entries", viewerId, profileId, "photos"]`, `limit=12`, `photos=true`, `retry: false`, default `staleTime`, same next-page rule as history.
- `gcTime: 0`, so cached photos are dropped when the grid unmounts and cannot reappear after access is lost.

Section
- `<section>` with `<h3 className="kicker">Photos</h3>` and a labelled `<ul>` using `grid grid-cols-3 lg:grid-cols-4 gap-1`.
- Render nothing while first loading or when there are no photos.
- First load fails (not 401/403): "Could not load photos." and a "Retry photos" button.
- Later page fails: keep the tiles, show "Could not load more photos." with `role="alert"`, and leave "Load more photos" in place as the retry.
- Background refetch fails with tiles present: keep the tiles, say nothing.

Tile
- `<a href={row.photo_url} target="_blank" rel="noreferrer">` around a plain `<img loading="lazy">` with `aspect-square w-full object-cover`, and the same eslint-disable as `photo.tsx`. The focus ring must not be clipped.
- Alt text: `Photo of {drink_name}, {relativeTime(logged_at)}`, reusing the existing helper. Make it clear to screen readers that it opens in a new tab.
- Do not use `Photo`: no lazy loading, a status message per image, and a nested button.
- Every refetch re-signs URLs, so one reaction would otherwise re-download the grid. Per tile, keyed by entry id plus `photo_path`, store `kept` (URL that loaded) and `bad` (URL that errored). The image shows `kept` if set and not `bad`, else `row.photo_url` if set and not `bad`, else the tile is "Photo unavailable". The link always uses the latest `row.photo_url`. No `useEffect`.

verify: step 5 tests and the browser checks.

**5. Web tests**
File: `web/test/profile-history.test.tsx`
- Its mocks answer every `/entries?` path. Return `[]` for `photos=true` and exclude it from the "exactly one call" count and the "first attempt fails" counter. Do not weaken any history assertion. In the 403 tests, let the photo request be denied too.

New file: `web/test/photo-grid.test.tsx`, mounting `ProfileView`. The same entry can be in both grid and history, so query with `within(section)`; keep fixture notes null (a note needs ResizeObserver, which jsdom lacks).
- Tiles appear in API order, link to `photo_url` in a new tab, and have `loading="lazy"`.
- No photos means no "Photos" heading.
- "Load more photos" requests `offset=12`; search and Recommended do not change the photo request.
- First-load failure shows "Could not load photos." and "Retry photos" recovers. A failed second page keeps the tiles, shows the alert, and the button retries.
- A 403 on the photo request alone hides tiles and history cards; "Retry access" brings both back.
- A stranger and a pending viewer trigger no `photos=true` request.
- After a refetch with a new signed URL, a loaded tile keeps its image `src`; an errored tile, and one whose first URL was null, switch to the new URL.

verify: `npm run lint && npm run build && npx tsc --noEmit && npm test` in `web/`.

**6. Docs**
- `docs/FEATURE_MAP.md`: mark item 6 "(S): shipped" with a two-line summary, add the photo grid to the Profile row, set the date to 2026-12-15.
- `docs/sizing.md` and `docs/sizing-desktop.md`: one line each for the photo tile.

verify: `git status --short` plus `git diff --stat` list only files named in this plan.

## Test plan

Static checks
- `api/`: `npm run lint:check && npm test && npm run build`
- `web/`: `npm run lint && npm run build && npx tsc --noEmit && npm test`

Local stack
1. Confirm the hosts in `api/.env` and `web/.env.local` are localhost or 127.0.0.1, printing hosts only, never values. `e2e.mjs` has no local-only guard.
2. Docker and `supabase start` should already be running; start them if not. Never run `supabase db reset`: local data exists.
3. Start the API with `npm run start:dev` in `api/` and web with `npm run dev` in `web/`. If port 3000 is held by another process, do not kill it: run web on 3002 and start the API with `WEB_ORIGIN=http://localhost:3002`.
4. `npm run test:e2e` from `api/`. Wait a minute before seeding browser fixtures: rate limits are per IP.

Browser, local only
Create throwaway confirmed email/password users through the local auth admin API, give each a profile (`POST /me`), then set up an owner, a friend, a stranger, a pending requester and a blocked user. Give the owner 14 entries with visibly different, non-square JPEGs generated in a temp folder, and 2 without. Stay under 20 photo uploads and 30 entries per minute.
- Owner and friend see the same 12 photos newest first; "Load more photos" adds the last 2; the two photo-less entries never appear in the grid.
- Stranger, pending and blocked see no grid, and a direct `GET /entries?user_id=…&photos=true` with each token returns 403.
- Tapping a tile opens the uncropped photo in a new tab.
- Unfriend while the friend's page is open, then react to a card to trigger a refetch: grid and history both disappear.
- Log with a photo, replace a photo, remove a photo, delete an entry: the grid is right after each.
- Delete one storage object and reload: that tile says "Photo unavailable" and the layout holds.
- Widths 375, 1024 and 1280, light and dark: no sideways scroll; the two-column profile is intact at 1280.
- Keyboard: Tab reaches each tile with a visible focus ring and Enter opens it. Every tile has a useful accessible name.
- Each grid tile's `img.src` is the same before and after a reaction.

Clean up: `DELETE /me` as each test user (this also removes their photos), remove `.playwright-mcp/` and any screenshots, and stop only the processes you started.

## Out of scope
- Avatars, and any change to who can see entries.
- Thumbnails or image resizing.
- A dialog or in-app viewer, swiping, infinite scroll, captions, download.
- Changes to `Photo`, `EntryCard`, the feed or night pages.
- Committing, opening PRs or deploying, until asked.
