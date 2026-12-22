import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, test, vi } from "vitest";
import LogPage from "@/app/log/page";

const api = vi.hoisted(() => vi.fn());
const ApiError = vi.hoisted(
  () =>
    class extends Error {
      constructor(message: string, readonly status: number) {
        super(message);
      }
    },
);
vi.mock("@/lib/api", () => ({ api, json: (body: unknown) => ({ body }), ApiError }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("night=n1"),
}));
vi.mock("@/app/ui/header", () => ({ default: () => null }));

test("?night= logs to that night, and keeps it for Log another", async () => {
  api.mockImplementation(async (path: string) => {
    if (path.startsWith("/night-outs")) {
      return [
        { id: "n1", name: "Friday", can_log: true },
        { id: "n2", name: "Closed one", can_log: false },
      ];
    }
    // the save refetches everything, this included
    if (path === "/me") return { id: "owner" };
    if (path.includes("/achievements")) throw new Error("not needed");
    return [];
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["me"], { id: "owner" });
  render(<QueryClientProvider client={client}><LogPage /></QueryClientProvider>);

  const posted = () =>
    api.mock.calls.filter(([path, init]) => path === "/entries" && init?.method === "POST");
  for (const round of [1, 2]) {
    await screen.findByText("Logging to Friday");
    fireEvent.change(screen.getByLabelText("What are you drinking?"), { target: { value: `Beer ${round}` } });
    fireEvent.click(await screen.findByRole("button", { name: /as written/ }));
    fireEvent.click(screen.getByRole("button", { name: "Log it" }));
    await vi.waitFor(() => expect(posted()).toHaveLength(round));
    expect(posted()[round - 1][1].body.night_out_id).toBe("n1");
    // Done goes back to the night, not home
    expect(screen.getByRole("link", { name: "Done" }).getAttribute("href")).toBe("/nights/n1");
    if (round === 1) {
      await vi.waitFor(() =>
        expect(screen.getByRole("button", { name: "Log another" })).toHaveProperty("disabled", false));
      fireEvent.click(screen.getByRole("button", { name: "Log another" }));
    }
  }
  // a closed night is not offered in the picker
  expect(screen.queryByText("Closed one")).toBeNull();
});

test("a 403 on save points at the Night out picker, but only with a night picked", async () => {
  api.mockClear();
  api.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (path === "/entries" && init?.method === "POST") throw new ApiError("You are not in this night out.", 403);
    if (path.startsWith("/night-outs")) return [{ id: "n1", name: "Friday", can_log: true }];
    if (path === "/me") return { id: "owner" };
    return [];
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["me"], { id: "owner" });
  render(<QueryClientProvider client={client}><LogPage /></QueryClientProvider>);

  await screen.findByText("Logging to Friday");
  fireEvent.change(screen.getByLabelText("What are you drinking?"), { target: { value: "Beer" } });
  fireEvent.click(await screen.findByRole("button", { name: /as written/ }));
  const hint = /Set Night out to None to save it without the night\./;
  fireEvent.click(screen.getByRole("button", { name: "Log it" }));
  expect((await screen.findByText(/You are not in this night out\./)).textContent).toMatch(hint);

  fireEvent.click(screen.getByRole("button", { name: /Add details/ }));
  fireEvent.change(screen.getByLabelText(/^Night out/), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Log it" }));
  await vi.waitFor(() =>
    expect(api.mock.calls.filter(([path, init]) => path === "/entries" && init?.method === "POST")).toHaveLength(2));
  await vi.waitFor(() => expect(screen.getByText(/You are not in this night out\./).textContent).not.toMatch(hint));
});
