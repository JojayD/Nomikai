import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import Avatar from "./ui/avatar";
import Icon, { type IconName } from "./ui/icons";
import StatCards from "./ui/stat-cards";
import { card, list, listItem, notice } from "./ui/styles";
import LandingCarousel from "./landing-carousel";
import "./landing.css";

// Everything on this page is staged: invented names and drinks, no API call.

const BOARD = [
  { username: "june", drinks: 9, nights: 3 },
  { username: "mika", drinks: 7, nights: 2 },
  { username: "theo", drinks: 5, nights: 4 },
  { username: "ana", drinks: 4, nights: 2 },
  { username: "sam", drinks: 3, nights: 1 },
  { username: "kai", drinks: 2, nights: 2 },
  { username: "noor", drinks: 1, nights: 1 },
];
const VIEWER = "sam";
// Gold, silver, bronze: the same colours as the podium on /board.
const MEDALS = ["#e6b422", "#bfc4ca", "#c97f4a"];

const PASSPORT = [
  ["Yuzu highball", "Logged 3× · first on Dec 5"],
  ["Shiso gimlet", "Logged 1× · first on Dec 12"],
  ["Hojicha latte", "Logged 2× · first on Nov 28"],
  ["Umeshu soda", "Logged 1× · first on Nov 21"],
  ["Paloma", "Logged 4× · first on Oct 30"],
  ["Negroni", "Logged 2× · first on Oct 11"],
];

const BINGO: [drink: string, marked?: boolean][] = [
  ["Negroni", true], ["Paloma", true], ["Yuzu highball", true], ["Mojito", true],
  ["Old fashioned"], ["Sake", true], ["Spritz"], ["Gimlet"],
  ["Espresso martini"], ["Margarita"], ["Umeshu soda", true], ["Daiquiri"],
  ["Whisky sour"], ["Hojicha latte", true], ["Sidecar"], ["Martini"],
];

const PILLARS = [
  ["Closer to your friends", "A friend’s drink in your feed is a reason to say something. Hearts, comments and saved picks keep the group talking between nights out."],
  ["A ritual you share", "The usual spot, the first round, the one new thing somebody orders. Nomikai keeps those small habits in one place for the whole group."],
  ["Time to slow down", "It’s about the hour at the table, not the count. A tea or a soda logs the same as a cocktail."],
];

const FEATURES: [icon: IconName, name: string, line: string][] = [
  ["night", "Night outs", "Group a night’s drinks under one name and invite friends into a shared timeline."],
  ["board", "Leaderboard", "A weekly board among friends, ranked on new drinks tried, not on how many."],
  ["medal", "Achievements", "Ranks from Novice to Grandmaster for trying new drinks, new bars and new company."],
  ["pin", "Bars", "Search bars across the US, find the ones nearby and see what’s on the menu."],
  ["recap", "Weekly recap", "Your week in a few numbers, with a card you can share."],
];

const STEPS = [
  ["Sign in with your email", "Enter your email and confirm you’re 21 or older."],
  ["Add a friend", "Send your invite link. They tap it and you’re connected."],
  ["Log your first drink", "Name it, rate it and add a photo if you like."],
];

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Brand() {
  return (
    <a className="brand" href="#top">
      <Image src="/icon-192.png" alt="" width={32} height={32} />
      NOMIKAI
    </a>
  );
}

/** One app screen inside the phone: the app's header, then the screen. */
function Screen({ kicker, children }: { kicker: string; children: ReactNode }) {
  return (
    <>
      <div className="app-header">
        <span className="app-title">NOMIKAI</span>
        <span className="kicker">{kicker}</span>
      </div>
      {children}
    </>
  );
}

/** A post as the feed shows it. A photo is a grey tile until real ones exist. */
function Entry({
  username,
  when,
  drink,
  verdict,
  where,
  note,
  photo,
  hearts,
  reacted,
  comments,
  children,
}: {
  username: string;
  when: string;
  drink: string;
  verdict: string;
  where: string;
  note?: string;
  photo?: boolean;
  hearts: number;
  reacted?: boolean;
  comments: string;
  children?: ReactNode;
}) {
  return (
    <div className="entry-card">
      <div className="flex items-baseline gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-13 font-extrabold">
          <Avatar src={null} username={username} size={5} />
          {username}
        </span>
        <span className="kicker ml-auto shrink-0">{when}</span>
      </div>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className="text-20 font-extrabold tracking-[-0.02em]">{drink}</span>
        <span className="kicker">{verdict}</span>
      </div>
      <div className="mt-0.5 text-13 opacity-70">{where}</div>
      {note && <p className="entry-note">{note}</p>}
      {photo && (
        <div className="entry-photo ph mt-2">
          <Icon name="glass" size={56} />
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-13 font-semibold tabular-nums">
        <span className={reacted ? "text-accent" : undefined}>
          {reacted ? "♥" : "♡"} {hearts}
        </span>
        <span className="text-12 font-extrabold text-accent">+ Want to try</span>
        <span>{comments}</span>
      </div>
      {children}
    </div>
  );
}

const SCREENS = [
  {
    name: "Leaderboard",
    body: (
      <Screen kicker="Leaderboard">
        <p className="kicker px-4 pt-3.5">This week</p>
        <ol className="podium">
          {BOARD.slice(0, 3).map((row, i) => (
            <li
              key={row.username}
              className={`pod pod-${i + 1}`}
              style={{ "--medal": MEDALS[i] } as CSSProperties}
            >
              {i === 0 && (
                <span className="pod-mark">
                  <Icon name="medal" size={20} strokeWidth={2} />
                </span>
              )}
              <span className="pod-ring">
                <Avatar src={null} username={row.username} size={i === 0 ? 14 : 11} />
              </span>
              <b>{row.username}</b>
              <span className="tabular-nums">{count(row.drinks, "drink")}</span>
              <span className="tabular-nums opacity-70">{count(row.nights, "night")}</span>
              <span className="pod-step tabular-nums">{i + 1}</span>
            </li>
          ))}
        </ol>
        {BOARD.slice(3).map((row, i) => (
          <div
            key={row.username}
            className={`board-row${row.username === VIEWER ? " me" : ""}`}
          >
            <span className="w-4 text-15 font-extrabold tabular-nums">{i + 4}</span>
            <Avatar src={null} username={row.username} size={7} />
            <span className="mr-auto font-extrabold">{row.username}</span>
            <span className="tabular-nums">
              <b>{row.drinks}</b> {row.drinks === 1 ? "drink" : "drinks"}
            </span>
            <span className="tabular-nums opacity-70">{count(row.nights, "night")}</span>
          </div>
        ))}
      </Screen>
    ),
  },
  {
    name: "Friends feed",
    body: (
      <Screen kicker="Friends">
        <Entry
          username="mika"
          when="2 hours ago"
          drink="Yuzu highball"
          verdict="rec’d"
          where="Friday downtown · Low Tide"
          note="Bright, not too sweet. Order it tall."
          photo
          hearts={4}
          reacted
          comments="2 comments"
        />
        <Entry
          username="theo"
          when="yesterday"
          drink="Hojicha latte"
          verdict="meh"
          where="Kissa Nine"
          hearts={1}
          comments="Comment"
        />
      </Screen>
    ),
  },
  {
    name: "Passport",
    body: (
      <Screen kicker="Your collection">
        <div className="px-4 pt-3.5">
          <p className="screen-title">Passport</p>
          <div className="input mt-2.5 opacity-60">Find a drink</div>
        </div>
        {PASSPORT.map(([drink, logged]) => (
          <div key={drink} className="stamp">
            <b>{drink}</b>
            <span className="kicker">{logged}</span>
          </div>
        ))}
      </Screen>
    ),
  },
  {
    name: "Weekly recap",
    body: (
      <Screen kicker="Weekly recap">
        <div className="px-4 pt-3.5">
          <p className="screen-title">Week of Dec 21</p>
          <StatCards stats={[[7, "Drinks"], [5, "Unique"], [2, "Nights"]]} />
          <p className="mt-3 text-13">
            Most loved: <b>Yuzu highball</b> · 4 ♥
          </p>
          <div className="ph mt-3 aspect-[4/3] rounded-md">
            <Icon name="recap" size={56} />
          </div>
          <div className="btn btn-secondary mt-3 w-full">Share recap</div>
        </div>
      </Screen>
    ),
  },
];

/** One of the three ideas: a line of copy beside a staged piece of the app. */
function Idea({
  title,
  line,
  shows,
  children,
}: {
  title: string;
  line: string;
  shows: string; // what the staged piece shows, for screen readers
  children: ReactNode;
}) {
  return (
    <div className="idea">
      <div className="flex flex-col gap-2">
        <h3 className="h-item">{title}</h3>
        <p className="lede">{line}</p>
      </div>
      <div className="idea-shot" role="img" aria-label={shows}>
        <div className="shot" inert>
          {children}
        </div>
      </div>
    </div>
  );
}

/** The public page a signed-out visitor gets at "/". */
export default function Landing() {
  return (
    <div className="landing" id="top">
      <header className="site-header">
        <Brand />
        <Link href="/login" className="btn btn-md btn-secondary only-wide">
          Sign in
        </Link>
        <Link href="/login" className="btn btn-md btn-primary">
          Get started
        </Link>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">Nomikai · 飲み会 · drinking party</p>
            <h1 className="h-hero">Keep track of what you drink, together.</h1>
            <p className="lede lg">
              Nomikai is a drink diary you share with friends. Log a drink in a
              few taps, see what everyone else is trying, and remember the ones
              worth ordering again.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link href="/login" className="btn btn-primary">
                Get started
              </Link>
              <a href="#how" className="btn btn-secondary">
                How it works
              </a>
            </div>
            <p className="small">
              Works in your browser. Add it to your home screen to keep it handy.
            </p>
          </div>
          <div className="flex min-w-0 justify-center">
            <LandingCarousel screens={SCREENS} />
          </div>
        </section>

        <section className="section mission" id="why">
          <div className="section-head">
            <p className="eyebrow">Why we made it</p>
            <h2 className="h-sec mission-line">
              The drink is the excuse. The people are the point.
            </h2>
            <p className="lede lg">
              A nomikai is an evening around a table with people you like. We
              made the app to give that evening a little more shape: something
              to share, and something to look back on.
            </p>
          </div>
          <div className="pillars">
            {PILLARS.map(([title, line]) => (
              <div key={title} className="pillar">
                <h3 className="h-item">{title}</h3>
                <p>{line}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="section" id="what">
          <div className="section-head">
            <h2 className="h-sec">What you do with it</h2>
          </div>
          <div className="ideas">
            <Idea
              title="Log it"
              line="Pick the drink, the place and whether you’d order it again. It takes a few taps."
              shows="Logging a drink: searching for yuzu and choosing whether to recommend it"
            >
              <div className="flex flex-col gap-3">
                <div className="field">
                  <label>What are you drinking?</label>
                  <div className="input focus">yuz</div>
                  <div className={`${list} mt-1`}>
                    <div className={`${listItem} bg-surface`}>
                      Yuzu highball <span className="kicker ml-2">logged 2×</span>
                    </div>
                    <div className={listItem}>Yuzu sour</div>
                    <div className={listItem}>
                      Yuzu soda <span className="kicker ml-2">zero proof</span>
                    </div>
                    <div className={listItem}>Log “yuz” as written</div>
                  </div>
                </div>
                <div className="field">
                  <label>Recommend it?</label>
                  <div className="flex gap-2">
                    <span className="btn btn-md btn-primary flex-1">Yes</span>
                    <span className="btn btn-md btn-secondary flex-1">Meh</span>
                    <span className="btn btn-md btn-secondary flex-1">No</span>
                  </div>
                </div>
              </div>
            </Idea>
            <Idea
              title="Share it"
              line="Your friends’ drinks land in one feed. Leave a heart or a comment, and save the ones you want to try."
              shows="A friend’s drink in the feed, with hearts and two comments"
            >
              <Entry
                username="june"
                when="3 hours ago"
                drink="Shiso gimlet"
                verdict="rec’d"
                where="Corner Standard"
                note="Herbal and sharp. Would order again."
                hearts={6}
                reacted
                comments="2 comments"
              >
                <ul className="mt-2 border-t border-divider pt-2 text-[14px]">
                  <li className="py-1">
                    <b>sam</b> adding this to my list
                  </li>
                  <li className="py-1">
                    <b>ana</b> told you it was good
                  </li>
                </ul>
              </Entry>
            </Idea>
            <Idea
              title="Collect it"
              line="Every new drink goes in your passport, and a fresh bingo card each month nudges you off your usual order."
              shows="A monthly bingo card with seven drinks marked"
            >
              <div className="flex flex-col gap-3">
                <p className="kicker">December 2026</p>
                <p className={notice}>Bingo!</p>
                <ul className="bingo">
                  {BINGO.map(([drink, marked]) => (
                    <li key={drink} className={marked ? "bg-divider" : undefined}>
                      {marked && "✓ "}
                      {drink}
                    </li>
                  ))}
                </ul>
              </div>
            </Idea>
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <h2 className="h-sec">More once you’re in</h2>
          </div>
          <div>
            {FEATURES.map(([icon, name, line]) => (
              <div key={name} className="feat-row">
                <Icon name={icon} size={40} />
                <h3 className="h-item">{name}</h3>
                <p>{line}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="section" id="how">
          <div className="section-head">
            <h2 className="h-sec">How it works</h2>
          </div>
          <ol className="steps">
            {STEPS.map(([title, line], i) => (
              <li key={title} className="step">
                <span className="step-dot tabular-nums" aria-hidden="true">
                  {i + 1}
                </span>
                <h3 className="h-item">{title}</h3>
                <p>{line}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="section !pt-0">
          <div className={`${card} closing`}>
            <h2 className="h-sec">Start your drink diary.</h2>
            <p className="lede">
              It installs to your home screen like an app, and it’s better with
              a friend or two.
            </p>
            <Link href="/login" className="btn btn-primary">
              Get started
            </Link>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Brand />
          <Link href="/login">Sign in</Link>
          <a href="#how">How it works</a>
        </div>
        <p>Nomikai (飲み会) is Japanese for a drinking party.</p>
        <p>For people 21 and older. Please drink responsibly.</p>
      </footer>
    </div>
  );
}
