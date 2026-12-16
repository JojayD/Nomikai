import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, test, vi } from "vitest";
import ProfileView, { type Profile } from "@/app/u/[username]/profile-view";
import type { EntryRowData } from "@/app/ui/entry-card";
import { ApiError, api } from "@/lib/api";

vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  api: vi.fn(),
}));

const profile: Profile = {
  id: "owner",
  username: "jo",
  avatar_url: null,
  avatar_src: null,
  user_code: "CODE",
  timezone: "America/Los_Angeles",
};
const photo = (n: number, url: string | null = `https://photos.test/${n}?token=1`): EntryRowData => ({
  id: `entry-${n}`,
  user_id: "owner",
  username: "jo",
  avatar_url: null,
  drink_name: `Drink ${n}`,
  night_out_id: null,
  night_out_name: null,
  location: null,
  photo_path: `owner/entry-${n}.jpg`,
  photo_url: url,
  note: null,
  rating: null,
  logged_at: "2026-10-01T00:00:00Z",
  reaction_count: 0,
  reacted_by_me: false,
});
const page = (from: number, count: number) => Array.from({ length: count }, (_, i) => photo(from + i));

beforeEach(() => {
  vi.mocked(api).mockReset();
});

/** `photos` answers the grid by offset; `history` answers the list below it. */
function mount({
  photos,
  history = () => [],
  viewerId = "owner",
  friendship = null,
}: {
  photos: (offset: number) => EntryRowData[];
  history?: () => EntryRowData[];
  viewerId?: string;
  friendship?: { id: string; requester_id: string; status: string } | null;
}) {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.startsWith("/entries?")) {
      const params = new URLSearchParams(path.split("?")[1]);
      return params.get("photos") === "true" ? photos(Number(params.get("offset"))) : history();
    }
    if (path.startsWith("/friendships/with/")) return friendship;
    if (path.startsWith("/profiles/")) return { total_entries: 1, unique_drinks: 1, nights_out: 0 };
    return [];
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ProfileView profile={profile} viewerId={viewerId} email={null} leaderboardOptIn />
    </QueryClientProvider>,
  );
  return client;
}

const photoCalls = () =>
  vi.mocked(api).mock.calls.map(([path]) => path).filter((path) => path.includes("photos=true"));
const grid = async () =>
  within((await screen.findByRole("heading", { name: "Photos" })).closest("section")!);
const src = (img: HTMLElement) => img.getAttribute("src");

test("shows tiles in API order, each opening its photo in a new tab", async () => {
  mount({ photos: () => [photo(2), photo(1)], history: () => [photo(2), photo(1)] });
  const links = (await grid()).getAllByRole("link");
  expect(links.map((a) => a.getAttribute("href"))).toEqual([photo(2).photo_url, photo(1).photo_url]);
  for (const link of links) {
    expect(link.getAttribute("target")).toBe("_blank");
    expect(within(link).getByRole("img").getAttribute("loading")).toBe("lazy");
  }
  expect((await grid()).getByRole("link", { name: /^Photo of Drink 2, .+ \(opens in a new tab\)$/ })).toBe(links[0]);
});

test("shows no Photos section when there are none", async () => {
  mount({ photos: () => [] });
  await screen.findByText("No drinks logged yet.");
  await waitFor(() => expect(photoCalls()).toHaveLength(1));
  expect(screen.queryByRole("heading", { name: "Photos" })).toBeNull();
});

test("loads the next page, and the history filters leave the grid alone", async () => {
  mount({ photos: (offset) => (offset ? page(13, 2) : page(1, 12)) });
  fireEvent.click(await screen.findByRole("button", { name: "Load more photos" }));
  await waitFor(async () => expect((await grid()).getAllByRole("link")).toHaveLength(14));
  expect(screen.queryByRole("button", { name: "Load more photos" })).toBeNull();
  const calls = photoCalls();
  expect(calls.map((path) => new URLSearchParams(path.split("?")[1]).get("offset"))).toEqual(["0", "12"]);

  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "gin" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Recommended only" }));
  await waitFor(() => expect(vi.mocked(api).mock.calls.some(([path]) =>
    path.includes("q=gin") && path.includes("recommended=true"))).toBe(true));
  expect(photoCalls()).toEqual(calls);
  expect((await grid()).getAllByRole("link")).toHaveLength(14);
});

test("a failed first load offers a retry", async () => {
  let fail = true;
  mount({
    photos: () => {
      if (fail) throw new Error("offline");
      return [photo(1)];
    },
  });
  expect(await screen.findByText("Could not load photos.")).toBeDefined();
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry photos" }));
  expect(await (await grid()).findByRole("link")).toBeDefined();
  expect(screen.queryByText("Could not load photos.")).toBeNull();
});

test("a failed next page keeps the tiles and the button retries it", async () => {
  let fail = true;
  mount({
    photos: (offset) => {
      if (!offset) return page(1, 12);
      if (fail) throw new Error("offline");
      return page(13, 1);
    },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Load more photos" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Could not load more photos."));
  expect((await grid()).getAllByRole("link")).toHaveLength(12);
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "Load more photos" }));
  await waitFor(async () => expect((await grid()).getAllByRole("link")).toHaveLength(13));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a failed background refresh keeps the tiles and says nothing", async () => {
  let fail = false;
  const client = mount({
    photos: () => {
      if (fail) throw new Error("offline");
      return [photo(1)];
    },
  });
  await grid();
  fail = true;
  await act(() => client.invalidateQueries());
  expect((await grid()).getAllByRole("link")).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a 403 on the photo request alone hides the grid and the history until access is retried", async () => {
  let denied = false;
  const client = mount({
    viewerId: "viewer",
    friendship: { id: "f", requester_id: "viewer", status: "accepted" },
    photos: () => {
      if (denied) throw new ApiError("Forbidden", 403);
      return [photo(1)];
    },
    history: () => [photo(1)],
  });
  await grid();
  await screen.findByText("Drink 1");
  denied = true;
  await act(() => client.invalidateQueries());
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/no longer have access/i));
  expect(screen.queryByRole("heading", { name: "Photos" })).toBeNull();
  expect(screen.queryByText("Drink 1")).toBeNull();
  denied = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry access" }));
  expect(await screen.findByText("Drink 1")).toBeDefined();
  expect((await grid()).getAllByRole("link")).toHaveLength(1);
});

test.each([
  ["stranger", null],
  ["pending viewer", { id: "f", requester_id: "viewer", status: "pending" }],
])("a %s triggers no photo request", async (_who, friendship) => {
  mount({ viewerId: "viewer", friendship, photos: () => [photo(1)] });
  await screen.findByRole("button", { name: friendship ? /request sent/i : "Add friend" });
  await waitFor(() => expect(screen.getByRole("button", { name: /block/i })).toBeDefined());
  expect(photoCalls()).toHaveLength(0);
});

test("re-signed URLs replace only the images that had not loaded", async () => {
  let token = 1;
  const url = (n: number) => `https://photos.test/${n}?token=${token}`;
  const client = mount({
    photos: () => [photo(1, url(1)), photo(2, url(2)), photo(3, token === 1 ? null : url(3))],
  });
  const [loaded, errored] = (await grid()).getAllByRole("img");
  fireEvent.load(loaded);
  fireEvent.error(errored);
  // Tiles 2 (errored) and 3 (never signed) are text, not links.
  expect((await grid()).getAllByText("Photo unavailable")).toHaveLength(2);
  expect((await grid()).getAllByRole("link")).toHaveLength(1);

  token = 2;
  await act(() => client.invalidateQueries());
  await waitFor(async () => expect((await grid()).getAllByRole("img")).toHaveLength(3));
  expect((await grid()).getAllByRole("img").map(src)).toEqual(["https://photos.test/1?token=1", url(2), url(3)]);
  expect((await grid()).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([url(1), url(2), url(3)]);
});
