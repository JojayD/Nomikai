# Achievements

Status: not built. FEATURE_MAP item 2, size S.

## Objective

Badges on a member's profile that reward trying new drinks and going out, so
there is something to work towards besides the weekly leaderboard.

## Badges in v1

| Badge | Earned when |
| --- | --- |
| First drink | 1 entry |
| Explorer | 10 distinct drinks (`normalized_drink_name`) |
| Bar hopper | 5 distinct places (`entries.location`, trimmed and lowercased) |
| Regular | at least one entry in each of 4 consecutive weeks |
| Good taste | logged a drink a friend had already rated 3 (a friend pick) |

Locked badges are shown greyed out with what it takes to earn them.

## How it works

- Computed on read from `entries`, like the leaderboard. No table, no cron, no
  "earned at" date.
- `GET /profiles/:id/achievements` in `api/src/profiles.controller.ts`, next to
  `stats`. It calls `assertCanSee`, so visibility matches the profile. Returns
  `[{ key, earned }]`; names and descriptions live in the web app.
- Weeks use the profile timezone, the same way `stats` computes nights out.
- The profile (`web/app/u/[username]/profile-view.tsx`) shows a row of badges
  through `useQuery`.

## New additions

- One endpoint. No table, migration, dependency or env var.
- One case in `api/test/e2e.mjs`: a new user has no badges, then earns "First
  drink" after one entry.

## Open questions

- Are badges visible to friends, or only to the member?
- "Bar hopper" counts free-text places until the bar passport stores a bar id;
  "The Alley" and "the alley bar" count as two. Good enough for v1?
- Emoji or drawn icons for the badges?

## Out of scope

Notifications when a badge is earned (that is what would need a table),
progress bars, and badge tiers.
