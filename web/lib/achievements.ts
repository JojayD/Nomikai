// Ladders, rank names, copy and icons for achievements. The API only returns
// the six counts (GET /profiles/:id/achievements); everything else is here.

export const RANKS = ["Novice", "Apprentice", "Mixologist", "Expert", "Master", "Grandmaster"];

export type Counts = {
  drinks: number;
  places: number;
  nights: number;
  weeks: number;
  friends: number;
  rated: number;
};

export function isCounts(x: unknown): x is Counts {
  return typeof x === "object" && x !== null && typeof (x as Counts).drinks === "number";
}

const LONG = [1, 5, 10, 25, 50, 100];
const SHORT = [1, 2, 5, 10, 25, 50];

// SVG children on a 24×24 viewBox, drawn with a 1.75 round stroke.
type IconPart = ["path" | "circle" | "rect", Record<string, string | number>];

export type Category = {
  key: keyof Counts;
  name: string;
  thresholds: number[];
  one: string;
  many: string;
  short: string;
  hint: string;
  icon: IconPart[];
};

export const CATEGORIES: Category[] = [
  {
    key: "drinks",
    name: "Explorer",
    thresholds: LONG,
    one: "different drink",
    many: "different drinks",
    short: "drinks",
    hint: "Log your first drink",
    icon: [
      ["circle", { cx: 12, cy: 12, r: 9 }],
      ["path", { d: "M15.5 8.5l-2 5-5 2 2-5z" }],
    ],
  },
  {
    key: "places",
    name: "Bar hopper",
    thresholds: SHORT,
    one: "different place",
    many: "different places",
    short: "places",
    hint: "Log a drink with a place",
    icon: [
      ["path", { d: "M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z" }],
      ["circle", { cx: 12, cy: 10.5, r: 2.3 }],
    ],
  },
  {
    key: "nights",
    name: "Night owl",
    thresholds: LONG,
    one: "night out",
    many: "nights out",
    short: "nights",
    hint: "Log a drink on a night out",
    icon: [
      ["path", { d: "M19.5 14.2A8 8 0 1 1 9.8 4.5a6.3 6.3 0 0 0 9.7 9.7z" }],
      ["path", { d: "M17 3.5v3M15.5 5h3" }],
    ],
  },
  {
    key: "weeks",
    name: "Regular",
    thresholds: LONG,
    one: "week with a drink",
    many: "weeks with a drink",
    short: "weeks",
    hint: "Log a drink this week",
    icon: [
      ["rect", { x: 4, y: 5.5, width: 16, height: 14.5, rx: 2 }],
      ["path", { d: "M4 10h16M8.5 3.5v4M15.5 3.5v4M9 15l2 2 4-4" }],
    ],
  },
  {
    key: "friends",
    name: "Social",
    thresholds: SHORT,
    one: "friend",
    many: "friends",
    short: "friends",
    hint: "Add your first friend",
    // handshake: Lucide, ISC
    icon: [
      ["path", { d: "m11 17 2 2a1 1 0 1 0 3-3" }],
      ["path", { d: "m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4" }],
      ["path", { d: "m21 3 1 11h-2" }],
      ["path", { d: "M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3" }],
      ["path", { d: "M3 4h8" }],
    ],
  },
  {
    key: "rated",
    name: "Critic",
    thresholds: LONG,
    one: "drink rated",
    many: "drinks rated",
    short: "rated",
    hint: "Rate a drink",
    icon: [
      ["path", { d: "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z" }],
    ],
  },
];

/** 0 (locked) to 6: how many thresholds the count has reached. */
export function rankOf(count: number, thresholds: number[]) {
  return thresholds.filter((t) => t <= count).length;
}

/** Total ranks across the six categories, 0 to 36. */
export function level(counts: Counts) {
  return CATEGORIES.reduce((sum, c) => sum + rankOf(counts[c.key], c.thresholds), 0);
}

export function progressText(category: Category, count: number) {
  const rank = rankOf(count, category.thresholds);
  if (rank === 0) return category.hint;
  if (rank === RANKS.length) return "Top rank";
  return `${count} of ${category.thresholds[rank]} ${category.short} to ${RANKS[rank]}`;
}

const WORD: Record<number, string> = {
  1: "One",
  2: "Two",
  5: "Five",
  10: "Ten",
  25: "Twenty-five",
  50: "Fifty",
  100: "A hundred",
};

/** One line per category whose rank rose, e.g. "Explorer: Mixologist. Ten different drinks." */
export function newRanks(before: unknown, after: unknown): string[] {
  if (!isCounts(before) || !isCounts(after)) return [];
  return CATEGORIES.flatMap((c) => {
    const rank = rankOf(after[c.key], c.thresholds);
    if (rank <= rankOf(before[c.key], c.thresholds)) return [];
    const threshold = c.thresholds[rank - 1];
    return [`${c.name}: ${RANKS[rank - 1]}. ${WORD[threshold]} ${threshold === 1 ? c.one : c.many}.`];
  });
}
