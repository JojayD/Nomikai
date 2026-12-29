# Bar passport

Status: built on `feat/bar-passport`, not merged. FEATURE_MAP item 10, size M.

## Objective

A list of the bars a member has logged drinks at, with how many drinks and the
first visit, next to the drink passport in the collection.

## The problem it solves

`entries.location` is free text. The bar picker (`web/app/log/bar-picker.tsx`)
knows the OSM bar id when a member picks a bar, but the log form only kept the
name, so the same bar typed two ways counted as two places.

## How it works

1. **Store the bar id.** `entries` has a nullable `bar_id text` (the OSM id,
   such as `node/123456`, the same value `bar_menus.bar_id` uses). No foreign
   key: `npm run bars:load` replaces the `bars` rows.
2. **Send it from the log form.** Picking a bar sets `bar_id`; typing in the
   field afterwards clears it. `POST /entries` and `PATCH /entries/:id` accept
   it, and `GET /entries/:id` returns it so an edit keeps it. `location` keeps
   holding the display name.
3. **Read it.** `GET /collection/passport/bars` in
   `api/src/collection.controller.ts`: entries of the signed-in member with a
   `bar_id`, grouped by it, returning `bar_id`, `name` (latest `location`),
   `drinks`, `first_visit_at` and `last_visit_at`. Private, like the drink
   passport.
4. **Show it.** A "Bars" tab on `web/app/collection`, as a list. No map.

## What was added

- Column `entries.bar_id` and the check `entries_bar_id_check`: a `bar_id`
  needs a `location` (the passport names the bar by it) and is at most 40
  characters. Migration `20261228120000_entries_bar_id.sql` (Drizzle
  `0009_past_lilith.sql`).
- One endpoint, `GET /collection/passport/bars`; three changed (`POST`,
  `PATCH` and `GET /entries/:id`).
- No dependency, no env var.
- e2e (`api/test/e2e.mjs`, "bar passport"): two entries at one bar id and one
  at another give two rows with counts 2 and 1; a typed place is left out;
  another member sees nothing; clearing `bar_id` removes the bar.

## What is left

1. Push the hosted migration before the deploy:
   `supabase db push --db-url "$SUPABASE_DB_URL"`.
2. Ship it: `feat/bar-passport` into `dev`, test on staging, then into `main`.
3. Update `docs/FEATURE_MAP.md`: item 10 shipped.

## Decisions

- Old entries have no `bar_id` and are left out. No backfill.
- Typed places with no bar id (a friend's house) are not in the passport.
- The bar passport is private, like the drink one.
- Only entries get a `bar_id`, not night outs.

## Out of scope

A map view (needs Leaflet), check-ins without a drink, and bar pages.
