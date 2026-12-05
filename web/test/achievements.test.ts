import { expect, test } from "vitest";
import { CATEGORIES, type Counts, level, newRanks, rankOf } from "@/lib/achievements";

const LONG = CATEGORIES[0].thresholds;
const all = (n: number): Counts => ({ drinks: n, places: n, nights: n, weeks: n, friends: n, rated: n });

test("rankOf is the number of thresholds at or below the count", () => {
  expect(rankOf(0, LONG)).toBe(0);
  expect(rankOf(9, LONG)).toBe(2);
  expect(rankOf(10, LONG)).toBe(3);
  expect(rankOf(1000, LONG)).toBe(6);
});

test("level sums the six ranks", () => {
  expect(level(all(0))).toBe(0);
  expect(level(all(100))).toBe(36);
});

test("newRanks names each rank just reached", () => {
  const before = { ...all(0), drinks: 9 };
  expect(newRanks(before, { ...before, drinks: 10 })).toEqual([
    "Explorer: Mixologist. Ten different drinks.",
  ]);
  expect(newRanks(before, before)).toEqual([]);
  expect(newRanks(null, before)).toEqual([]);
  expect(newRanks([], before)).toEqual([]);
});
