# Comments on entries

Status: built and merged to `dev` (PR #85, 2026-11-25). Not on `main`.
FEATURE_MAP item 8, size M.

## Objective

Friends can leave a short comment under a drink in the feed.

## What exists on dev

- `comments` table (`supabase/migrations/20261125120000_comments.sql`): entry,
  author, body of 1 to 280 characters, cascade delete with the entry or the
  author's profile. RLS on, no policies (API-only).
- `api/src/comments.controller.ts`: `GET`, `POST` (15 per minute) and
  `DELETE /entries/:id/comments`.
- `web/app/comments.tsx` on feed cards, with `web/test/comments.test.tsx`.

## What is left

1. Get it onto `main` (never `dev` into `main`). The comments branch is merged
   into `feat/us-bars`, so it reaches `main` when that branch does.
2. Push the hosted migration before the deploy:
   `supabase db push --db-url "$SUPABASE_DB_URL"`.
3. Drizzle: comments keeps index 6; bars was regenerated as 7 on
   `feat/us-bars`. The notifications plan takes the next free index.
4. Click through on staging: comment, delete your own, a blocked member sees
   nothing, a non-friend gets a 404.
5. Update `docs/FEATURE_MAP.md`: item 8 shipped.

## Open questions

- Was the comments migration already pushed to hosted? Check with
  `supabase migration list --db-url "$SUPABASE_DB_URL"`.
- Can the entry owner delete other people's comments on their entry?

## Out of scope

Replies and threads, editing a comment, mentions, and comment notifications
(tracked in the notifications issue, #86).
