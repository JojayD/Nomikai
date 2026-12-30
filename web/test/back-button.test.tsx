import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import BackButton from "@/app/ui/back-button";

const nav = vi.hoisted(() => ({ pathname: "/board", back: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ back: nav.back, push: nav.push }),
}));
beforeEach(() => {
  nav.pathname = "/board";
  nav.back.mockReset();
  nav.push.mockReset();
});

test("the feed has no back button", () => {
  nav.pathname = "/";
  render(<BackButton />);
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
});

test("back goes home when there is no history, and back one page when there is", () => {
  render(<BackButton />);
  const button = screen.getByRole("button", { name: "Back" });

  vi.spyOn(window.history, "length", "get").mockReturnValue(1);
  fireEvent.click(button);
  expect(nav.push).toHaveBeenCalledWith("/");
  expect(nav.back).not.toHaveBeenCalled();

  vi.spyOn(window.history, "length", "get").mockReturnValue(3);
  fireEvent.click(button);
  expect(nav.back).toHaveBeenCalledTimes(1);
});
