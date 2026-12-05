# Bar passport

Status: not built. FEATURE_MAP item 10, size M.

## Objective

A list of the bars a member has logged drinks at, with how many drinks and the
first visit, next to the drink passport in the collection.

## The problem today

`entries.location` is free text. The bar picker (`web/app/log/bar-picker.tsx`)
knows the OSM bar id when a member picks a bar, but the log form only keeps the
name, so the same bar typed two ways counts as two places.

## How it works

1. **Store the bar id.** `entries` gets a nullable `bar_id text` (the OSM id,
   such as `node/123456`, the same value `bar_menus.bar_id` uses). No foreign
   key: `npm run bars:load` replaces the `bars` rows.
2. **Send it from the log form.** Picking a bar sets `bar_id`; typing in the
   field afterwards clears it. `POST /entries` and `PATCH /entries/:id` accept
   it. `location` keeps holding the display name.
3. **Read it.** `GET /passport/bars` in `api/src/collection.controller.ts`:
   entries of the signed-in member with a `bar_id`, grouped by it, returning
   name (latest `location`), drink count, first and last visit. Private, like
   the drink passport.
4. **Show it.** A "Bars" section on `web/app/collection`, as a list. No map.

## New additions

- Column `entries.bar_id` (Drizzle schema, generated migration copied to
  `supabase/migrations/`, hosted push by hand).
- One endpoint, `GET /passport/bars`; two changed (`POST`/`PATCH` entries).
- No dependency, no env var.
- e2e: log two entries at one bar id and one at another, expect two rows with
  counts 2 and 1.

## Open questions

- Old entries have no `bar_id`. Leave them out, or backfill where `location`
  matches exactly one bar name?
- Should typed places with no bar id (a friend's house) show in the passport?
- Can friends see your bar passport, or is it private like the drink one?
- Do night outs get a `bar_id` too, or only entries?

## Out of scope

A map view (needs Leaflet), check-ins without a drink, and bar pages.
