# Rounded corners and shared styles

Approved from the review page "Nomikai rounded corners" at the 12px level. Branch `feat/rounded-style`, on top of `feat/profile-photo-grid` and `feat/rounded-corners`.

## Goal
Every boxed element has rounded corners that come from one token and one shared class or component. No component writes its own radius or border.

## Rules
| Token | Value | Used by |
| --- | --- | --- |
| `sm` | 8px | chips, bingo squares, hover tints, nav links |
| `md` | 12px | buttons, inputs, photos, photo tiles, lists, boxes, notices, own leaderboard row |
| `lg` | 16px | cards: posts, stats, login |
| `full` | 50% | avatars, badges |

Posts are the same bordered card on every page. The camera and the recap share image do not change.

## Shared pieces (done first, in `web/app/ui/`)
`styles.ts` (box, card, list, listItem, chip, notice, tile, barTrack, barFill), Avatar, Photo, Header, EntryCard, Comments, SaveDrink, StatCards. Button, input and post rules stay in `globals.css`.

## Page work, one agent each, no shared files
- **A, profile side:** `u/[username]/*`, `board/*`, `nights/*`, `recap/page.tsx`, `feed.tsx`, `page.tsx`, `desktop-nav.tsx`
- **B, logging side:** `log/*` (not the camera), `collection/*`
- **C, account side and docs:** `login/*`, `onboarding/*`, `friends/*`, `add/*`, `account-panel.tsx`, `docs/sizing.md`, `docs/sizing-desktop.md`

## Check
Lint, types and tests in `web/`; one independent review of the diff; every page at 375px and 1280px, light and dark.
