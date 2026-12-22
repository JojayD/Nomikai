# Shared night outs: time edge cases

## Goal

Fix the time-related bugs three read-only audits found in shared night outs
(API races, drink timestamps, stale web pages), each with a test that fails
without the fix. Product rules stay as decided unless a question below is
answered otherwise.

## Assumptions and open questions

Not bugs; each changes a rule, so nothing is built for these until answered.

1. **What starts a night's clock?** Today any member row does, so one invite
   that is declined ends the host's unlimited logging 16h after start.
   Option: count only `joined`/`left` rows (one line in `nightCanLog`).
2. **Invited but never tapped Join.** After close (or an early End night) they
   can never join or add late drinks. Option: let an existing invite be
   accepted during the 8h late window.
3. **Delete during the late window.** The host can delete the moment the night
   closes, while guests may still be adding forgotten drinks. Option: delete
   only after the late window. Current behaviour matches what was asked.
4. **Drink time vs the night.** A drink dated last week can be attached to
   tonight. Option: reject `logged_at` outside `started_at - 1h` to
   `closes_at`. This also blocks honest backdating.
5. **Edits after the late window.** A member can still change the time or the
   drink on a night entry forever (so a typo can be fixed). Option: freeze.
6. **Late drinks count as a second night.** "Add a drink you forgot" defaults
   the time to now, and stats bucket by `logged_at` on 4am-to-4am days.
   Option: default the form's time to the night's `closes_at` when it is
   closed.
7. **Remove after close.** The host can remove a member (and ungroup their
   drinks) from a night that closed long ago. Option: only while live or in
   the late window.

## Steps

1. **Late drink vs Delete night deadlock (500).** `assertCanLogTo` locks the
   member row then the insert's FK needs the night; `destroy` locks the night
   then cascades to member rows. Add `.for('share')` to the night select in
   `assertCanLogTo` so both lock the night first; the loser gets the existing
   403. File: `api/src/entries.controller.ts`.
   verify: new e2e loop racing guest log against host delete never returns
   5xx, and a host log losing the race returns 403, not the FK text.
2. **Future `logged_at`.** Extend `loggedAtFinite` to
   `isfinite(logged_at) and logged_at <= now() + interval '1 day'`.
   File: `api/src/entries.controller.ts`.
   verify: e2e create and update with a time next year return 400; now passes.
3. **Night drink list tie-breaker.** `orderBy(asc(loggedAt), asc(createdAt),
   asc(id))` in `entries()`. File: `api/src/night-outs.controller.ts`.
   verify: e2e logs two drinks with the same `logged_at`; order is stable and
   in creation order across repeated reads.
4. **Leave after close.** A joined member leaving a closed night becomes
   `left` and loses late drinks for good. Add `now() < closesAt` to `leave`
   (via `exists` on `night_outs`), 409 otherwise. File:
   `api/src/night-outs.controller.ts`.
   verify: e2e leave after End night returns 409 and the member can still log
   a late drink.
5. **Stale night page.** In `web/app/nights/[id]/page.tsx`: poll every 60s
   while closed but `can_log`; stop polling when the query has errored
   (deleted night); move `invalidateQueries()` to `onSettled` so a 409/404
   refreshes the buttons.
   verify: vitest: a failed action triggers a refetch; an errored query has
   no interval.
6. **Home strip.** Add `refetchInterval: 30_000` to the `tonight` query in
   `web/app/nights-strip.tsx`.
   verify: vitest with fake timers sees a second request after 30s.
7. **Log form when the night is gone.** On a 403 with a night selected,
   append "Set Night out to None to save it without the night." File:
   `web/app/log/page.tsx`.
   verify: vitest in `web/test/log-night.test.tsx` shows the hint on a 403.

## Test plan

Local only (`source .../scratchpad/local-env.sh` first; never hosted).

- `api/`: `npm run lint`, `npm run test`, `npm run build`, then with the API
  running `node test/night-outs.e2e.mjs` and `npm run test:e2e`.
- `web/`: `npm run lint`, `npx tsc --noEmit`, `npm test`.
- Browser: open a closed night within its late window, end/delete from a
  second user, confirm the page updates without a reload.

## Out of scope

- Anything under "Assumptions and open questions" until answered.
- Schema changes and migrations (none needed).
- Stats bucketing, timezone display, `/nights` paging (audited, no bug).
