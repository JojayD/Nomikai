import { Suspense } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, test, vi } from "vitest";
import NightOutPage from "@/app/nights/[id]/page";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({
  api,
  json: (body: unknown) => ({ body }),
  ApiError: class extends Error {},
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/ui/header", () => ({ default: () => null }));
vi.mock("@/app/ui/entry-card", () => ({
  default: ({ row }: { row: { drink_name: string; photo_url?: string } }) => (
    <div>
      {row.drink_name}
      {/* eslint-disable-next-line @next/next/no-img-element -- test stand-in */}
      {row.photo_url && <img alt={row.drink_name} src={row.photo_url} />}
    </div>
  ),
}));

const drink = (id: string, user_id: string, drink_name: string, token = "a") => ({
  id, user_id, drink_name, username: user_id, photo_path: `${user_id}/${id}.jpg`,
  photo_url: `http://files/${user_id}/${id}.jpg?token=${token}`,
});
let token = "a";
function serve(night: Record<string, unknown>) {
  api.mockImplementation(async (path: string) => {
    if (path === "/me") return { id: "me" };
    if (path === "/friendships") {
      return [{ requester_id: "me", addressee_id: "pal", status: "accepted",
        requester: { username: "me" }, addressee: { username: "pal" } }];
    }
    if (path.endsWith("/entries")) {
      return [drink("e1", "host", "Lager", token), drink("e2", "amy", "lager", token), drink("e3", "amy", "Stout", token)];
    }
    return {
      id: "n1", user_id: "host", name: "Friday", location: null,
      started_at: "2026-12-18T20:00:00Z", closes_at: "2026-12-19T04:00:00Z",
      phase: "live", can_log: false, host: { username: "host", avatar_src: null },
      members: [{ user_id: "amy", username: "amy", avatar_src: null, status: "joined" }],
      ...night,
    };
  });
}
async function show(night: Record<string, unknown>) {
  serve(night);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <Suspense><NightOutPage params={Promise.resolve({ id: "n1" })} /></Suspense>
      </QueryClientProvider>,
    );
  });
  await screen.findByText("Friday");
  return client;
}
const buttons = () =>
  [...screen.queryAllByRole("button"), ...screen.queryAllByRole("link")].map((b) => b.textContent).sort();

test.each([
  ["host", "live", true, ["End night", "Invite", "Log a drink here", "Remove"]],
  ["host", "closed", true, ["Add a drink you forgot", "Delete night", "Remove"]],
  ["host", "closed", false, ["Delete night", "Remove"]],
  ["joined", "live", true, ["Leave (I went home)", "Log a drink here"]],
  ["joined", "closed", true, ["Add a drink you forgot"]],
  ["left", "live", false, ["Rejoin"]],
  ["left", "closed", false, []],
  ["invited", "live", false, ["Accept", "Decline"]],
  ["invited", "closed", false, []],
  ["declined", "live", false, ["Join after all"]],
  ["friend", "live", false, []],
])("%s on a %s night (can_log %s) is offered %j", async (role, phase, can_log, expected) => {
  await show({ role, phase, can_log });
  if (role === "host" && phase === "live") await screen.findByText("@pal");
  expect(buttons()).toEqual(expected);
  expect(screen.getByRole("status").textContent).toMatch(phase === "live" ? /^Live until / : /^Closed$/);
  // people who have not answered see who is in, but no drinks
  const answered = role !== "invited" && role !== "declined";
  expect(!!screen.queryByText("Stout")).toBe(answered);
  expect(!!screen.queryByText("Join to see everyone’s drinks.")).toBe(!answered);
});

test("tallies drinks, different drinks and people from the rows", async () => {
  await show({ role: "joined" });
  await screen.findByText("Stout");
  const card = (label: string) => screen.getByText(label).previousElementSibling!.textContent;
  // Lager and lager are one drink
  expect([card("Drinks"), card("Different"), card("Drinking")]).toEqual(["3", "2", "2"]);
  expect(screen.getByText("Host · 1")).toBeDefined();
});

test("a refetch with a freshly signed URL does not change the photo src", async () => {
  token = "a";
  const client = await show({ role: "joined" });
  const src = () => screen.getByAltText<HTMLImageElement>("Stout").src;
  await screen.findByAltText("Stout");
  const first = src();
  token = "b";
  await act(() => client.refetchQueries({ queryKey: ["night-entries", "n1"] }));
  expect(api.mock.calls.filter(([p]) => String(p).endsWith("/entries")).length).toBeGreaterThan(1);
  expect(src()).toBe(first);
});

test("an older API without the shared fields still renders the night", async () => {
  await show({ role: undefined, phase: undefined, can_log: undefined, host: undefined, members: undefined });
  await screen.findByText("Stout");
  expect(buttons()).toEqual([]);
});

test("a refused action refetches the night", async () => {
  await show({ role: "joined", can_log: true });
  const loads = () => api.mock.calls.filter(([p]) => p === "/night-outs/n1").length;
  const before = loads();
  const serving = api.getMockImplementation()!;
  api.mockImplementation(async (path: string) => {
    if (path.endsWith("/leave")) throw new Error("This night out is closed.");
    return serving(path);
  });
  fireEvent.click(screen.getByRole("button", { name: "Leave (I went home)" }));
  fireEvent.click(screen.getByRole("button", { name: "Tap again to leave" }));
  expect((await screen.findByRole("alert")).textContent).toBe("This night out is closed.");
  await vi.waitFor(() => expect(loads()).toBeGreaterThan(before));
});

test("polls a live night fast, a closed one in its late window slowly, a failed one never", async () => {
  const client = await show({ role: "joined", phase: "closed", can_log: true });
  const every = (key: string) => {
    const query = client.getQueryCache().find({ queryKey: [key, "n1"] })!;
    const { refetchInterval } = query.observers[0].options;
    return typeof refetchInterval === "function" ? refetchInterval(query) : refetchInterval;
  };
  expect([every("night"), every("night-entries")]).toEqual([60_000, false]);

  serve({ role: "joined", phase: "closed", can_log: false });
  await act(() => client.refetchQueries({ queryKey: ["night", "n1"] }));
  expect(every("night")).toBe(false);

  // the host's own night with nobody in it stays open to them forever
  serve({ role: "host", phase: "closed", can_log: true, members: [] });
  await act(() => client.refetchQueries({ queryKey: ["night", "n1"] }));
  expect(every("night")).toBe(false);

  serve({ role: "joined", phase: "live" });
  await act(() => client.refetchQueries({ queryKey: ["night", "n1"] }));
  await vi.waitFor(() => expect([every("night"), every("night-entries")]).toEqual([15_000, 15_000]));

  // deleted under us: the last good page says live, but nothing polls
  api.mockRejectedValue(new Error("gone"));
  await act(() => client.refetchQueries({ queryKey: ["night", "n1"] }));
  await vi.waitFor(() => expect([every("night"), every("night-entries")]).toEqual([false, false]));
});
