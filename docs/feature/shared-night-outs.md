# Shared night outs

Status: built, not shipped. FEATURE_MAP item 7, size M.
Build plan: `.claude/plans/shared-night-outs.md`.
Decisions below were confirmed on 2026-12-17.

## Objective

A night out that friends share while it happens. The host starts it and invites
friends. Everyone in it sees one shared timeline and tally of that night's
drinks, and it closes by itself.

## Phases

| Phase | When | What people can do |
| --- | --- | --- |
| Live | From the start until it closes | Invite, accept, decline, leave, log drinks to the night |
| Closed | 8 hours after the start, or when the host ends it | Look back, react, comment |

The phase is worked out from `started_at` and `ended_at` every time it is read,
using the server's clock. No cron: nothing has to run for a night to close.

## Rules

1. **Start.** A night starts the moment the host creates it. It can't be
   scheduled for later in this version.
2. **Close.** 8 hours after the start. The host can end it sooner. It can't be
   extended or reopened.
3. **Late drinks.** For 8 hours after closing, members can still add a drink
   they forgot. A night from 8pm to 4am takes late drinks until noon.
4. **Joining.** Only the host invites, and only their own friends. People can
   join while it is live, not after it closes.
5. **Declining is not final.** It hides the invite. The person can still open
   the night and join until it closes. Someone the host removed can't rejoin by
   themselves, but the host can invite them again.
6. **Leaving means "I went home".** Their drinks stay. They can still look,
   react and comment, including on drinks logged after they left, but can't
   log. They can rejoin until the night closes.
7. **Removing someone** takes their drinks off the night. The drinks stay in
   their own history.
8. **The host can't leave**, only end the night. Ending keeps everything in
   history. Once it is closed the host can delete it, which wipes the night
   and every drink logged to it, for everyone.
9. **Nights made from the log form** with nobody invited work as they do today,
   with no time limit. The clock starts to matter once someone is invited.

## Who sees what

| Viewer | Night, place, time | Member list | Drinks |
| --- | --- | --- | --- |
| Host, joined, left | Yes | Yes | Everyone's, for that night only |
| Invited, declined | Yes | Who is in | The page shows none until they join |
| Host's friend, not in it | Yes | No | Only their own friends', as today |
| Anyone else | No | No | No |

Two people who blocked each other never see each other's names, drinks or
comments in the night. A block with the host removes access to it.

## Abuse

- **Faked IP addresses.** An IP never decides who gets in. Every request needs a
  signed-in account, and joining needs an invite from the host, so there is no
  code to guess, leak or flood with bots as there is in Kahoot.
- **Rate limits do use the IP.** `TRUST_PROXY` on Render must equal the number
  of proxies in front of the API. Too high lets a client fake its address and
  dodge the limits; unset puts every member in one shared bucket. Check it
  before shipping, because the night page polls.
- **Faked clocks.** Phases use the server's time, so changing the phone's clock
  doesn't reopen a night.
- **Made-up drinks, times or places.** Not prevented, the same as everywhere
  else in the app. Members type these in, and the crowd is friends only.

## Doesn't make sense to add

- **Scheduling a night ahead.** Without push notifications an invite to
  Friday's night is only seen when someone opens the app. Revisit with item 12.
- **Join codes or QR.** They bring back the problems above for people the host
  could simply invite. Add them if friending first turns out to be too slow.
- **GPS checks** that people are at the bar. Easy to fake and invasive.
- **Blocking by IP.** People at one bar share its Wi-Fi address.
- **Text-only posts.** A drink already carries a photo, note, reactions and
  comments.
- **Push notifications.** Separate feature: item 12, issue #86. Until then an
  invite is only seen when someone opens the app.
