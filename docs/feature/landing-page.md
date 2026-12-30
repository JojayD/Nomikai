# Public landing page

Status: built, in review. FEATURE_MAP item 15, size M. Issue #91.

## Objective

A signed-out visitor sees what Nomikai is before they see an email field. One
public page at `/`, simple enough to read in ten seconds, with one button:
get started.

## The problem before

- `web/middleware.ts` treated only `/login` and `/auth` as public and
  redirected everything else to `/login`.
- `web/app/page.tsx` was the signed-in feed and redirected when there was no
  user.
- The only description of the app was the meta description in
  `web/app/layout.tsx`. There were no Open Graph tags, so a pasted link had no
  preview.

## Design direction

Two references, one thing taken from each:

| Reference | Keep | Leave |
| --- | --- | --- |
| beliapp.com | One sentence per idea, a phone beside the headline, lots of empty space, three verbs (track, share, discover) each with one screen | The bare text nav, app store badges (Nomikai is a web app) |
| overboardsports.com | The structure: sticky header with one button, a phone beside the headline, feature rows with a small icon each, numbered "how it works" steps | The colours, gradients, all-caps shouting, marquee ticker, testimonials |

So: Beli's restraint, Overboard's sections, Nomikai's own look.

- **Colour.** The app's tokens only (`web/app/globals.css`): off-white
  `--color-bg`, ink `--color-text`, white cards. The red `--color-accent` is
  for the primary button and small marks, never a background or gradient.
  The one exception is the podium, which uses gold, silver and bronze, the
  same as `/board`.
- **Type.** Archivo, headings at weight 800, the existing scale (44 for the
  hero on desktop, 32 on phones). Sentence case. `.kicker` for small labels.
- **Shape.** The existing radii (12 for buttons and boxes, 16 for cards) and
  2px dividers. The phone frame is the only thing with a shadow.
- **Dark mode.** Follows `prefers-color-scheme`, like the app. The phone frame
  stays black and metal in both; only its screen changes.
- **Tone.** Friends and variety, not volume. Nothing on the page pushes anyone
  to drink more, the same rule the achievements follow.

## Page sections

1. **Header.** Wordmark with the app icon on the left, "Sign in" and a primary
   "Get started" on the right. Sticky. "Sign in" is hidden on phones.
2. **Hero.** One headline, one supporting line, "Get started" to `/login` and
   "How it works" to that section. Beside it, a phone with four app screens to
   swipe through: leaderboard (shown first), friends feed, passport, weekly
   recap.
3. **Mission.** "The drink is the excuse. The people are the point." and three
   short pillars: closer to your friends, a ritual you share, time to slow
   down.
4. **Three ideas.** Log it, share it, collect it. One short line and one
   staged piece of the app each: the log form, a post with comments, a bingo
   card.
5. **Feature rows.** Icon, name, one line: night outs, leaderboard,
   achievements, bars, weekly recap.
6. **How it works.** Three numbered steps: sign in with your email, add a
   friend, log your first drink.
7. **Closing.** A short headline with the same button, and a note that it
   installs to the home screen.
8. **Footer.** Sign in, what the name means, and the 21+ and drink responsibly
   line that onboarding already asks members to attest to.

## The phone

- **Frame.** Drawn in CSS to look like a current iPhone: black bezel, metal
  edge, side buttons, a status bar with the island, and a home bar. No image
  file, so it stays sharp at any size.
- **Screens.** A sideways scroller with scroll snapping, so a swipe works
  without script. Arrow buttons, dots and the left and right arrow keys move
  it, and it wraps around. It moves on by itself every four seconds until the
  visitor touches, clicks or tabs into it, and stays still for anyone who asked
  for reduced motion.
- **Leaderboard screen.** A top-three podium: gold, silver and bronze stands
  with a ring in the same colour around each avatar and a medal above first
  place, then ranks 4 and below as rows with the viewer's row highlighted.
- **Staged data.** Invented first names and drinks. Usernames are shown plain,
  with no `@`, as everywhere in the app.
- **Photos.** The photo slots are grey placeholder tiles. Real drink photos
  (no faces, not taken from members) are still to come.

## Components and icons

Reuse before adding. The page uses the app's classes (`.btn`, `.btn-primary`,
`.btn-secondary`, `.kicker`, `.input`, `.entry-card`), the class strings in
`web/app/ui/styles.ts` (card, list, notice) and two real components inside the
staged screens (`avatar`, `stat-cards`). The feed post, the podium and the
bingo card are staged copies, because the real ones fetch data and size
themselves to the window, not to a phone frame.

New pieces, all plain CSS and inline SVG, no dependency:

- **Phone frame and carousel** (`landing-carousel.tsx`), the one client
  component on the page.
- **Icon set** (`ui/icons.tsx`): six line icons on a 24px grid with round
  caps, `currentColor`: medal, glass, night out, leaderboard, bars, recap.
- **Styles** in `landing.css`, every rule scoped to `.landing`.

## How it works

1. `web/middleware.ts` treats `/` and `/og` as public. Every other page still
   redirects a signed-out visitor to `/login`, invite links included.
2. `web/app/page.tsx` renders the landing page when there is no user;
   signed-in members still get the feed at the same URL.
3. The landing page is a server component with no data fetching, so no API
   change.
4. The root layout's phone-width column and desktop nav rail are switched off
   for this page in `globals.css` (`.app-shell:has(.landing)`).
5. `web/app/desktop-nav.tsx` asks for the profile only when the session cookie
   is present, so the landing page makes no API request.
6. Open Graph and Twitter tags come from `generateMetadata` in `page.tsx`.
   Share images need a full URL and the site's address is not configured
   anywhere, so it is read from the request's host. The image itself is
   `web/app/og/route.tsx`, a `next/og` route made once at build time.

## Files

- New: `web/app/landing.tsx`, `web/app/landing-carousel.tsx`,
  `web/app/landing.css`, `web/app/ui/icons.tsx`, `web/app/og/route.tsx`,
  `web/test/landing.test.tsx`.
- Changed: `web/middleware.ts`, `web/app/page.tsx`, `web/app/globals.css`,
  `web/app/desktop-nav.tsx`, `web/test/desktop-nav.test.tsx`.
- No dependency, no table, no endpoint, no env var.

## Checks

At 375px and 1280px, light and dark, signed out and signed in: no sideways
overflow, the header sticks, "How it works" lands under it, the phone's
buttons, dots and arrow keys work, the page makes no API request, a member
still gets the feed and the nav rail, `/login` and invite links behave as
before.

## Decisions

- **Where it lives.** At `/` for signed-out visitors, not a separate
  `/welcome`.
- **Screens.** Built from app pieces with staged data, not screenshots of real
  members.
- **Invite links.** `/add/...` keeps going to login for now.
- **Age copy.** A footer line only.

## Out of scope

App store badges, testimonials, a blog, analytics, an invite page with the
inviter's name, and animation beyond hover states and the phone's own
scrolling.
