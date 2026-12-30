"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * The hero phone: a sideways scroller with scroll snapping, so a swipe works
 * with no script. The buttons, dots and arrow keys only move the scroller.
 * It moves on by itself every few seconds until the visitor touches it.
 */
export default function LandingCarousel({
  screens,
}: {
  screens: { name: string; body: ReactNode }[];
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0);
  const [auto, setAuto] = useState(true);

  const go = (i: number) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({
      left: ((i + screens.length) % screens.length) * el.clientWidth,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  };

  // No dependency list: each render (a new screen shown, or auto switched off)
  // restarts the wait, so a screen always gets its full four seconds.
  useEffect(() => {
    if (!auto || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setTimeout(() => go(shown + 1), 4000);
    return () => clearTimeout(id);
  });

  return (
    <div
      className="carousel"
      // Any touch, click or keyboard focus hands control to the visitor for good.
      onPointerDown={() => setAuto(false)}
      onFocus={() => setAuto(false)}
      role="group"
      aria-roledescription="carousel"
      aria-label="Screens from the app"
    >
      <div className="phone">
        <div className="phone-status" aria-hidden="true">
          <b className="tabular-nums">9:41</b>
          <i className="island" />
          <svg width="46" height="12" viewBox="0 0 46 12" fill="currentColor">
            <rect x="0" y="8" width="3" height="4" rx="1" />
            <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
            <rect x="10" y="3" width="3" height="9" rx="1" />
            <rect x="15" y="0" width="3" height="12" rx="1" />
            <rect x="23.5" y="0.5" width="19" height="11" rx="3.5" fill="none" stroke="currentColor" opacity="0.5" />
            <rect x="25" y="2" width="16" height="8" rx="2" />
            <rect x="44" y="4" width="2" height="4" rx="1" opacity="0.5" />
          </svg>
        </div>
        <div
          ref={scroller}
          className="phone-screen"
          tabIndex={0}
          aria-label="App screens. Swipe, or use the left and right arrow keys."
          onScroll={(e) =>
            setShown(
              // Clamped: a bounce past either end must not pick a missing screen.
              Math.min(
                screens.length - 1,
                Math.max(0, Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth)),
              ),
            )
          }
          onKeyDown={(e) => {
            const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
            if (!step) return;
            e.preventDefault();
            go(shown + step);
          }}
        >
          {screens.map((screen, i) => (
            <div
              key={screen.name}
              className="slide"
              role="group"
              aria-roledescription="slide"
              aria-label={`${screen.name}, ${i + 1} of ${screens.length}`}
            >
              {/* Staged screens: nothing in them can be tabbed to or pressed. */}
              <div inert>{screen.body}</div>
            </div>
          ))}
        </div>
        <i className="phone-home" aria-hidden="true" />
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn btn-md btn-secondary"
          aria-label="Previous screen"
          onClick={() => go(shown - 1)}
        >
          ←
        </button>
        <div className="flex">
          {screens.map((screen, i) => (
            <button
              key={screen.name}
              type="button"
              className="dot"
              aria-label={`Show ${screen.name.toLowerCase()}`}
              aria-current={i === shown}
              onClick={() => go(i)}
            />
          ))}
        </div>
        <button
          type="button"
          className="btn btn-md btn-secondary"
          aria-label="Next screen"
          onClick={() => go(shown + 1)}
        >
          →
        </button>
      </div>
      <p className="small" aria-live={auto ? "off" : "polite"}>
        {screens[shown].name}
      </p>
    </div>
  );
}
