// Shared class strings for boxed elements, so a corner or border changes in one
// place. Radii are tokens in globals.css; which one to use is in docs/sizing.md.
// Buttons (.btn), inputs (.input) and posts (.entry-card) live in globals.css.

/** A bordered box around one thing: the picked drink, a photo that failed. */
export const box = "rounded-md border border-divider";

/** A card: the stats. */
export const card = "rounded-lg border border-divider";

/** A dropdown list and its rows. The padding keeps hover and focus inside the corners. */
export const list = "rounded-md border border-divider p-1";
export const listItem =
  "block w-full cursor-pointer rounded-sm px-2.5 py-2.5 text-left hover:bg-surface focus-visible:bg-surface";

/** A small tappable suggestion. */
export const chip =
  "rounded-sm border border-divider px-2.5 py-1 text-13 hover:bg-text/5 focus-visible:bg-text/5";

/** Good news in the accent colour: a new rank, bingo. */
export const notice = "rounded-md border border-accent px-3 py-2 text-13 text-accent";

/** A square photo tile. */
export const tile = "aspect-square w-full rounded-md";

/** A thin progress bar: the track, and the fill inside it. */
export const barTrack = "h-1 overflow-hidden rounded-sm bg-divider";
export const barFill = "h-full rounded-sm bg-accent";
