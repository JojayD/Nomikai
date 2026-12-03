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

1. Get it onto `main` (never `dev` into `main`). The `feat/comments` branch is
   gone from the remote, so cut a new branch off `main` and cherry-pick the
   comments commit from PR #85 (37626df), then PR that into `main`.
2. Push the hosted migration before the deploy:
   `supabase db push --db-url "$SUPABASE_DB_URL"`.
3. Drizzle index 6 is claimed by comments, by bars (`feat/us-bars`) and by the
   notifications plan. Whichever merges second regenerates its own `0006`
   files with `npm run db:generate`.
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
