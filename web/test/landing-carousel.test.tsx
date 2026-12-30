import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import LandingCarousel from "@/app/landing-carousel";

const screens = ["Leaderboard", "Feed", "Passport"].map((name) => ({ name, body: name }));
const scrollTo = vi.fn();
const show = (reducedMotion = false) => {
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  render(<LandingCarousel screens={screens} />);
};

beforeEach(() => {
  vi.useFakeTimers();
  scrollTo.mockReset();
  Element.prototype.scrollTo = scrollTo;
});
afterEach(() => {
  vi.useRealTimers();
});

test("moves on by itself until the visitor touches it", () => {
  show();
  vi.advanceTimersByTime(4000);
  expect(scrollTo).toHaveBeenCalledTimes(1);

  fireEvent.pointerDown(screen.getByRole("button", { name: "Next screen" }));
  vi.advanceTimersByTime(20000);
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

test("stays still for a visitor who asked for less motion", () => {
  show(true);
  vi.advanceTimersByTime(20000);
  expect(scrollTo).not.toHaveBeenCalled();
});
