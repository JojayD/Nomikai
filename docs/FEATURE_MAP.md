# Nomikai feature map

Last updated 2026-12-18. What exists, and what to build next.

Rules for anything new: keep it a fun side project. Compute on read before
adding a cron, reuse an existing table before adding one, and add a dependency
only when a few lines can't do it.

## Shipped

| Area | What it does | Where |
| --- | --- | --- |
| Auth | Email OTP and password sign-in, onboarding with age check | `web/app/login`, `web/app/onboarding` |
| Log a drink | Catalog search, custom names, photo (camera or file), note, three-state rating | `web/app/log`, `POST /entries` |
| Drink catalog | Curated drinks, spirits and branded shots | `drinks` table, migrations |
| Bars | US-wide OSM bar search, nearby bars by location, menu chips from the menu agent | `api/src/bars`, `bars` (filled by `npm run bars:load`), `bar_menus` |
| Night outs | Group a night's drinks under a named night; invite friends into one shared timeline and tally | `web/app/nights/[id]`, `web/app/nights/new`, `night_outs`, `night_out_members` |
| Friends | Invite links, requests, unfriend, block | `web/app/friends`, `web/app/add/[code]` |
| Feed | Friends' drinks with reactions and comments | `web/app/feed.tsx`, `GET /feed` |
| Profile | Stats, photo grid, history search, avatar | `web/app/u/[username]` |
| Collection | Want to try, drink passport, friend picks, monthly bingo | `web/app/collection` |
| Leaderboard | Weekly board for friends, with opt-out | `web/app/board` |
| Recap | Weekly recap with a shareable image | `web/app/recap` |

## New features

Size: **S** is an evening, **M** is a weekend, **L** needs a plan doc first.

### Quick wins

**1. Drink ratings (S): shipped as a three-state rating**
`entries.rating` (1 not recommended, 2 meh, 3 recommended) replaces the
`recommended` boolean. Friend picks and the "Recommended" filters use 3. The
old column is dropped in a follow-up once production runs the new code.
Not built: prefilling the last rating when a known drink is picked.

**2. Achievements (S): shipped**
Six categories (Explorer, Bar hopper, Night owl, Regular, Social, Critic) on
six shared ranks, Novice to Grandmaster. Computed on read by
`GET /profiles/:id/achievements`; ladders and copy live in
`web/lib/achievements.ts`. The profile shows the section and a level (0 to 36),
and the log screen names each rank just reached. No table.
Spec: `docs/feature/achievements.md`, issue #96.

**3. Monthly drink bingo (S): shipped**
A 4×4 card of catalog drinks in the Bingo tab of `web/app/collection`, computed
on read by `GET /bingo`: the 16 catalog drinks with the lowest hash of
`user_id + month + drink_id` (`api/src/bingo.ts`). The month starts on the 1st
at 4am in the member's timezone, like the leaderboard. Logging a card drink,
by name, marks its square; a full row, column or diagonal shows "Bingo!".
No table.

**4. Pace and water on night outs (S)**
The night page shows drinks per hour and nudges a water after every few
alcoholic ones. `drinks.is_alcoholic` already exists, so logging a water is
just logging a non-alcoholic drink. Client-side only.

**5. Year in review (S): shipped**
The recap with a year window (`/recap?period=year`): top drink, top bar,
busiest night, new drinks tried. Reuses `recap.controller.ts` and the
`next/og` image route.

**6. Photo grid on profiles (S): shipped**
The member's drink photos on `/u/[username]`, newest first, 12 at a time, from
`GET /entries?photos=true`. Friends only; tapping one opens the full photo.

### Medium

**7. Shared night outs (M): built, not shipped**
Friends join one night: combined tally, everyone's drinks in one timeline.
A `night_out_members` table and the checks in `visibility.ts` (`nightFor`,
`assertCanSeeEntry`): members see each other's entries for that night even if
they aren't friends. The host starts it and invites friends; it closes by
itself after 8 hours. Spec: `docs/feature/shared-night-outs.md`.

**8. Comments on entries (M): built**
Comments under every entry card (`web/app/comments.tsx`,
`/entries/:id/comments`). Visibility follows the entry, a blocked pair don't
see each other's comments, and the author or the entry's owner can delete.
Not built: notifications, editing, paging past 200 comments.
On `dev` since PR #85; reaches `main` with the bars branch (`feat/us-bars`).
Shipping checklist: `docs/feature/comments.md`, issue #97.

**9. Head-to-head (M)**
Pick a friend and compare: total drinks, new drinks, bars, overlap in drinks
tried. Computed on read from `entries` for the two members.

**10. Bar passport (M)**
Bars you've logged at, with counts and first visit. Needs entries to store the
OSM bar id next to the free-text `location` (the picker already knows it).
A map view would need a new dependency (Leaflet); start with a list.
Not built. Spec: `docs/feature/bar-passport.md`, issue #98.

**11. Installable app (M)**
A web app manifest and icons so the site installs to the home screen.
Next.js supports `app/manifest.ts` with no new dependency. Offline logging is
a separate, larger job.

### Bigger bets

**12. Notifications (L)**
Web push for friend requests, reactions, comments, and "your friend started a
night out". Needs a service worker, a `push_subscriptions` table, VAPID keys
on Render, and the installable app (11) for iOS. This is the point where the
leaderboard and recap would move from compute-on-read to a cron.
Not built. Plan: `.claude/plans/notifications.md` (push only, no inbox, no
cron; includes the minimum of item 11), issue #86.

**13. Happy hours from the menu agent (L)**
Extend the bar menu agent to pull happy hour times and prices. Costs model
calls per bar and goes stale, so it needs a refresh policy before it's built.

**14. "What should I order here?" (L)**
After picking a bar, an agent suggests three drinks with a one-line reason
each. It reads the bar's menu (`bar_menus`), the member's history, their want
to try list and friend picks. Tools are read-only and bound to the verified
user id, so the model can't read anyone else's entries. Reuses the menu
agent's rules: daily cap per member, fixed-shape answer filtered before it's
shown, "none" when no key is configured. Only works for bars with a menu.

## Not doing

- **BAC or "safe to drive" estimates.** Easy to get wrong, and a wrong number
  is a liability. Pace and water (4) is as far as the app goes.
- **Public profiles or global leaderboards.** Everything is friend-gated and
  should stay that way.
- **Report queue.** Same call as F10: nobody reads it, so block covers it.

## Suggested order

1. Achievements (2): small, visible, no new table. Ratings (1) are shipped.
2. Pace/water (4): make nights out more fun. Bingo (3) is shipped.
3. Comments (8): already built, only needs to reach main.
4. Shared night outs (7): built, only needs to reach main.
5. Installable app (11), then notifications (12).
