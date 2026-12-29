import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import Landing from "@/app/landing";

vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- a stand-in for next/image
  default: (props: React.ComponentProps<"img">) => <img {...props} />,
}));

test("the landing page sends visitors to sign in and shows no @ usernames", () => {
  const { container } = render(<Landing />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Keep track of what you drink, together.",
  );
  const start = screen.getAllByRole("link", { name: "Get started" });
  expect(start).toHaveLength(3);
  for (const link of start) expect(link.getAttribute("href")).toBe("/login");
  expect(container.textContent).not.toContain("@");
  expect(container.textContent).toContain("For people 21 and older. Please drink responsibly.");
});
