# Achievements: PRD

Status: built on feat/achievements, not yet merged. FEATURE_MAP item 2. Issue #96.

## Goal

Gamify the app: give members something to chase besides the weekly
leaderboard. Each achievement is a category with tiers, so there is always a
next one within reach, and the profile shows how far along you are.

## Principles

- **Reward variety, not volume.** Tiers count new drinks, new places and
  friends. There is no badge for total drinks logged, so nothing pushes
  anyone to drink more in a night.
- **Always a next step.** Every category shows the current tier and a progress
  bar to the next ("7 of 10 drinks").
- **One ladder.** Tiers follow the same shape everywhere, roughly doubling:
  **1, 5, 10, 25, 50, 100**. Categories where the numbers grow slowly use the
  shorter ladder **1, 2, 5, 10, 25, 50**.

## Categories

### v1

Theme: **mixologist ranks**. Every category climbs the same six ranks, so
"Master" means the same level everywhere:

**Novice → Apprentice → Mixologist → Expert → Master → Grandmaster**

Counts are all-time: nothing resets and there are no streaks to lose.

| Category | Counts | Novice | Apprentice | Mixologist | Expert | Master | Grandmaster |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Explorer** | distinct drinks tried | 1 | 5 | 10 | 25 | 50 | 100 |
| **Bar hopper** | distinct places | 1 | 2 | 5 | 10 | 25 | 50 |
| **Night owl** | distinct nights out | 1 | 5 | 10 | 25 | 50 | 100 |
| **Regular** | weeks with at least one drink, all time | 1 | 5 | 10 | 25 | 50 | 100 |
| **Social** | friends | 1 | 2 | 5 | 10 | 25 | 50 |
| **Critic** | drinks rated | 1 | 5 | 10 | 25 | 50 | 100 |

A badge reads as category plus rank: "Explorer: Master".

Six categories with six tiers each: 36 badges.

### Later, if v1 lands well

| Category | Counts | Tiers |
| --- | --- | --- |
| **Good taste** | drinks tried that a friend recommended first | 1, 2, 5, 10, 25, 50 |
| **Crowd pleaser** | hearts received on your drinks | 1, 5, 10, 25, 50, 100 |
| **Photographer** | drinks logged with a photo | 1, 5, 10, 25, 50, 100 |
| **Pacer** | non-alcoholic drinks logged | 1, 5, 10, 25, 50, 100 |
| **Wishlist** | "want to try" drinks you then logged | 1, 2, 5, 10, 25, 50 |

## What the member sees

- **Profile:** an "Achievements" section. One row per category: name, current
  tier, progress bar to the next tier. Categories at tier 0 are greyed out
  with what earns the first tier.
- **Level:** total tiers earned across categories (0 to 36), shown next to the
  username on the profile as "Level 12".
- **Unlock moment:** right after logging a drink, if a tier was just reached,
  a toast says "Explorer: Mixologist. Ten different drinks." No push, no feed post.
- **Friends:** friends see your achievements and level on your profile, with
  the same visibility as the rest of the profile.

## How it works

- Computed on read. No table, no cron, no stored "earned at" date.
- `GET /profiles/:id/achievements` in `api/src/profiles.controller.ts`, next to
  `stats`, behind `assertCanSee`. It returns one count per category:
  `{ drinks, places, nights, weeks, friends, rated }`.
- Tier ladders, names and copy live in one file in the web app
  (`web/lib/achievements.ts`). The tier is the highest threshold at or below
  the count. Changing a ladder is a web-only change.
- The unlock toast compares the counts before and after the log mutation
  (the query is invalidated on save), so it needs nothing server-side.
- Counting rules:
  - drinks: distinct non-empty `normalized_drink_name`, as `stats` does.
  - places: distinct trimmed, lowercased `entries.location`. Switches to
    `bar_id` once the bar passport ships.
  - nights: 4am-to-4am windows in the profile timezone, as `stats` does.
  - weeks: distinct ISO weeks with an entry, in the profile timezone. Not
    consecutive.
  - friends: accepted friendships.
  - rated: entries with a `rating`.

## New additions

- One endpoint. No table, migration, dependency or env var.
- `web/lib/achievements.ts`, a section in `profile-view.tsx`, a toast on the
  log page.
- Tests: one unit test for the tier function (count 9 is tier 5, count 10 is
  tier 10), one e2e case (a new user has all zeros, then `drinks: 1` after one
  entry).

## Decided

- Friends can see achievements.
- "Regular" is an all-time count of active weeks, not a streak.
- A tier can drop if entries are deleted, because nothing is stored.
- Tier names are mixologist ranks: six ranks shared by every category.
- The six v1 categories stay; the "later" ones are parked.
- Drawn icons, not emoji: one stroke icon per category, with the ring around
  it carrying the rank. Icon sheet: https://claude.ai/artifact/4QWZ6C82y3f7PjWUwHL2n2
  Explorer compass, Bar hopper map pin, Night owl crescent moon, Regular
  calendar with a check, Social handshake (Lucide path), Critic star.

## Out of scope

Push notifications for unlocks, a feed post when a friend unlocks something,
an achievements leaderboard, and one-off secret badges.
