"use client";

import { createElement, useState, type CSSProperties } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { ApiError, api, json } from "@/lib/api";
import { CATEGORIES, RANKS, type Counts, isCounts, level, progressText, rankOf } from "@/lib/achievements";
import EntryCard, { type EntryRowData } from "../../entry-card";
import AccountPanel from "../../account-panel";
import Avatar from "../../avatar";
import PhotoGrid from "./photo-grid";

const PAGE_SIZE = 30;

// Badge ring by rank, 0 (locked) to 6 (Grandmaster). The ring carries the rank.
const TINT = "color-mix(in srgb, var(--color-accent) 12%, transparent)";
const RING_1 = "0 0 0 2px var(--color-bg), 0 0 0 3.5px var(--color-accent)";
const RING_2 = `${RING_1}, 0 0 0 5.5px var(--color-bg), 0 0 0 7px var(--color-accent)`;
const BADGES: { ring: string; icon?: string; style?: CSSProperties }[] = [
  { ring: "border border-dashed border-divider", icon: "opacity-40" },
  { ring: "border border-divider", icon: "opacity-60" },
  { ring: "border border-current" },
  { ring: "border border-accent text-accent" },
  { ring: "border border-accent text-accent", style: { background: TINT, boxShadow: RING_1 } },
  { ring: "bg-accent text-bg" },
  { ring: "bg-accent text-bg", style: { boxShadow: RING_2 } },
];

export type Profile = {
  id: string;
  username: string;
  avatar_url: string | null;
  avatar_src: string | null; // signed by the API
  user_code: string;
  timezone: string;
};

export default function ProfileView({
  profile,
  viewerId,
  email,
  leaderboardOptIn,
}: {
  profile: Profile;
  viewerId: string;
  email: string | null; // non-null only on the own profile
  leaderboardOptIn: boolean;
}) {
  const own = profile.id === viewerId;
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [searchError, setSearchError] = useState(false);
  const [submittedQ, setSubmittedQ] = useState("");
  const [recommendedOnly, setRecommendedOnly] = useState(false);
  const [accessDenial, setAccessDenial] = useState<{
    viewerId: string;
    profileId: string;
    status: number;
  } | null>(null);

  const friendship = useQuery({
    queryKey: ["friendship", profile.id],
    enabled: !own,
    queryFn: () =>
      api<{ id: string; requester_id: string; status: string } | null>(
        `/friendships/with/${profile.id}`
      ),
  });

  // F10: block state; blocking dissolved any friendship server-side.
  const blocks = useQuery({
    queryKey: ["blocks"],
    enabled: !own,
    queryFn: () => api<{ blocked_id: string }[]>("/blocks"),
  });
  const blocked = !!blocks.data?.some((b) => b.blocked_id === profile.id);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const toggleBlock = useMutation({
    mutationFn: () =>
      blocked
        ? api(`/blocks/${profile.id}`, { method: "DELETE" })
        : api("/blocks", { method: "POST", ...json({ blocked_id: profile.id }) }),
    onSuccess: () => {
      setConfirmBlock(false);
      queryClient.invalidateQueries();
    },
  });
  const state = own
    ? "self"
    : friendship.data == null
      ? "none"
      : friendship.data.status === "accepted"
        ? "friends"
        : friendship.data.requester_id === viewerId
          ? "pending-out"
          : "pending-in";
  const canSee = own || state === "friends";

  const stats = useQuery({
    queryKey: ["stats", profile.id],
    enabled: canSee,
    queryFn: () =>
      api<{
        total_entries: number;
        unique_drinks: number;
        nights_out: number;
      }>(`/profiles/${profile.id}/stats`),
  });

  const achievements = useQuery({
    queryKey: ["achievements", profile.id],
    enabled: canSee,
    queryFn: () => api<Counts>(`/profiles/${profile.id}/achievements`),
  });
  // canSee: a disabled query keeps its cached data, so gate it here
  const counts =
    canSee && isCounts(achievements.data) ? achievements.data : null;

  // The API orders, gates on friendship, and signs the photo URLs.
  const fetchEntries = (params: Record<string, string>, signal: AbortSignal) =>
    api<EntryRowData[]>(
      `/entries?${new URLSearchParams({ user_id: profile.id, ...params })}`,
      { signal }
    ).catch((error) => {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        // Other filter results must not reappear after this view remounts.
        queryClient.removeQueries({
          queryKey: ["entries", viewerId, profile.id],
          type: "inactive",
        });
        setAccessDenial({ viewerId, profileId: profile.id, status: error.status });
      }
      throw error;
    });

  const entries = useInfiniteQuery({
    queryKey: ["entries", viewerId, profile.id, submittedQ, recommendedOnly],
    enabled: canSee,
    retry: false,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      fetchEntries(
        {
          limit: String(PAGE_SIZE),
          offset: String(pageParam),
          ...(submittedQ && { q: submittedQ }),
          ...(recommendedOnly && { recommended: "true" }),
        },
        signal
      ),
    getNextPageParam: (last, _all, lastOffset) =>
      last.length < PAGE_SIZE ? null : lastOffset + PAGE_SIZE,
  });

  // Send / accept / withdraw all land here; visibility changes with them,
  // so refetch everything rather than tracking which keys are affected.
  const sendRequest = useMutation({
    mutationFn: () =>
      api("/friendships", {
        method: "POST",
        ...json({ addressee_id: profile.id }),
      }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const accept = useMutation({
    mutationFn: () =>
      api(`/friendships/${friendship.data!.id}`, { method: "PATCH" }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const withdraw = useMutation({
    mutationFn: () =>
      api(`/friendships/${friendship.data!.id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries(),
  });

  const busy = sendRequest.isPending || accept.isPending || withdraw.isPending;
  // Only the latest action's error: an old one must not outlive a later success.
  const failure = [sendRequest, accept, withdraw].reduce((latest, m) =>
    m.submittedAt > latest.submittedAt ? m : latest
  ).error;
  const deniedStatus = entries.error instanceof ApiError &&
    (entries.error.status === 401 || entries.error.status === 403)
    ? entries.error.status
    : null;
  const accessStatus = deniedStatus ??
    (accessDenial?.viewerId === viewerId && accessDenial.profileId === profile.id
      ? accessDenial.status
      : null);
  const accessDenied = accessStatus !== null;
  const filtered = !!submittedQ || recommendedOnly;

  return (
    <div className="profile-layout contents">
      <div className="profile-overview px-4 py-5">
        <div className="flex items-center gap-3">
          <Avatar src={profile.avatar_src} username={profile.username} size={14} />
          <div>
            <h2 className="text-26 tracking-[-0.03em]">
              @{profile.username}
            </h2>
            {state === "friends" && <span className="kicker">Friends</span>}
            {counts && (
              <span className={`kicker ${state === "friends" ? "ml-2" : ""}`}>
                Level {level(counts)}
              </span>
            )}
          </div>
        </div>

        {!own && state !== "friends" && !blocked && (
          <div className="mt-4">
            {state === "none" && (
              <button
                className="btn btn-primary btn-block !mt-0"
                disabled={busy || friendship.isPending}
                onClick={() => sendRequest.mutate()}
              >
                Add friend
              </button>
            )}
            {state === "pending-out" && (
              <button
                className="btn btn-secondary btn-block !mt-0"
                disabled={busy}
                onClick={() => withdraw.mutate()}
              >
                Request sent · tap to cancel
              </button>
            )}
            {state === "pending-in" && (
              <>
                <button
                  className="btn btn-primary btn-block !mt-0"
                  disabled={busy}
                  onClick={() => accept.mutate()}
                >
                  Accept friend request
                </button>
                <button
                  className="btn btn-secondary btn-block"
                  disabled={busy}
                  onClick={() => withdraw.mutate()}
                >
                  Decline
                </button>
              </>
            )}
            {failure && (
              <p role="alert" className="mt-3 text-13 font-semibold text-accent">
                {failure instanceof ApiError && failure.code === "23505"
                  ? "Already friends, or a request is pending."
                  : failure.message}
              </p>
            )}
            <p className="mt-3 text-13 opacity-70">
              Drinks and stats are visible to friends only.
            </p>
          </div>
        )}

        {!own && !blocks.isPending && (
          <div className="mt-4">
            {blocked && (
              <p className="mb-2 text-13 opacity-70">
                Blocked — you can&apos;t see each other&apos;s drinks, and
                neither of you can send a friend request.
              </p>
            )}
            <button
              className="btn btn-ghost !mt-0 text-13"
              disabled={toggleBlock.isPending}
              onClick={() => {
                if (blocked || confirmBlock) return toggleBlock.mutate();
                setConfirmBlock(true);
              }}
            >
              {blocked
                ? "Unblock"
                : confirmBlock
                  ? "Tap again to block & unfriend"
                  : `Block @${profile.username}`}
            </button>
          </div>
        )}

        {canSee && stats.data && (
          <div
            className="mt-4 grid grid-cols-3 rounded-sm border border-divider"
          >
            {(
              [
                [stats.data.total_entries, "Entries"],
                [stats.data.unique_drinks, "Unique drinks"],
                [stats.data.nights_out, "Nights out"],
              ] as const
            ).map(([n, label], i) => (
              <div
                key={label}
                className={`border-divider px-3.5 py-3 ${i < 2 ? "border-r" : ""}`}
              >
                <div className="font-extrabold text-26 tabular-nums">
                  {n}
                </div>
                <div className="kicker">{label}</div>
              </div>
            ))}
          </div>
        )}

        {counts && (
          <section className="mt-6">
            <h3 className="kicker">Achievements</h3>
            {CATEGORIES.map((c) => {
              const count = counts[c.key];
              const rank = rankOf(count, c.thresholds);
              const badge = BADGES[rank];
              const next = c.thresholds[rank];
              return (
                <div
                  key={c.key}
                  className={`mt-4 flex items-center gap-3 ${rank === 0 ? "opacity-55" : ""}`}
                >
                  <div className="flex w-15 shrink-0 flex-col items-center">
                    <div
                      className={`flex size-11 items-center justify-center rounded-full ${badge.ring}`}
                      style={badge.style}
                    >
                      <svg
                        className={`size-5.5 ${badge.icon ?? ""}`}
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        {c.icon.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
                      </svg>
                    </div>
                    <div className="mt-2.5 flex gap-1" role="img" aria-label={`Rank ${rank} of 6`}>
                      {RANKS.map((name, i) => (
                        <span
                          key={name}
                          className={`size-1 rounded-full ${i < rank ? "bg-current" : "border border-divider"}`}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-extrabold">
                      {rank ? `${c.name}: ${RANKS[rank - 1]}` : c.name}
                    </div>
                    <div className="text-13">{progressText(c, count)}</div>
                    <div className="mt-1.5 h-1 bg-divider">
                      <div
                        className="h-full bg-accent"
                        style={{ width: `${next ? Math.min(100, (count / next) * 100) : 100}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </div>

      {canSee && (
        <div className="profile-history" aria-busy={entries.isFetching}>
          {!accessDenied && (
            <PhotoGrid viewerId={viewerId} profileId={profile.id} fetchEntries={fetchEntries} />
          )}
          <form
            className="border-b border-divider px-4 py-4"
            onSubmit={(event) => {
              event.preventDefault();
              const q = search.trim();
              if ([...q].length > 120) {
                setSearchError(true);
                return;
              }
              setSearchError(false);
              setSubmittedQ(q);
            }}
          >
            <label className="kicker" htmlFor="profile-history-search">Search drink history</label>
            <div className="mt-2 flex gap-2">
              <input
                id="profile-history-search"
                className="input min-w-0 flex-1"
                type="search"
                value={search}
                aria-invalid={searchError}
                aria-describedby={searchError ? "profile-history-search-error" : undefined}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setSearchError(false);
                }}
                placeholder="Drink, place, note, or night"
              />
              <button type="submit" className="btn btn-secondary !mt-0">Search</button>
            </div>
            {searchError && <p id="profile-history-search-error" role="alert" className="mt-2 text-13">Search must be 120 characters or fewer.</p>}
            <div className="mt-3 flex items-center justify-between gap-3 text-13">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={recommendedOnly}
                  onChange={(event) => setRecommendedOnly(event.target.checked)}
                />
                Recommended only
              </label>
              {(filtered || search) && (
                <button
                  type="button"
                  className="btn btn-ghost !mt-0 text-13"
                  onClick={() => {
                    setSearch("");
                    setSearchError(false);
                    setSubmittedQ("");
                    setRecommendedOnly(false);
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          </form>
          {entries.isPending && !accessDenied && <p role="status" className="px-4 py-7 text-13">Loading drink history…</p>}
          {((entries.isError && !entries.data) || accessDenied) && (
            <div role="alert" className="px-4 py-4 text-13">
              {accessDenied ? (
                <>
                  <p>{accessStatus === 401
                    ? "Your session expired. Sign in to view drink history."
                    : "You no longer have access to this drink history."}</p>
                  {accessStatus === 403 && <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={entries.isFetching}
                    onClick={async () => {
                      const result = await entries.refetch();
                      if (result.isSuccess) setAccessDenial(null);
                    }}
                  >
                    Retry access
                  </button>}
                  <Link className="btn btn-secondary" href={accessStatus === 401 ? "/login" : "/friends"}>
                    {accessStatus === 401 ? "Sign in" : "View friends"}
                  </Link>
                </>
              ) : (
                <>
                  <p>Could not load drink history.</p>
                  <button type="button" className="btn btn-secondary" disabled={entries.isFetching} onClick={() => entries.refetch()}>
                    {entries.isFetching ? "Retrying…" : "Retry"}
                  </button>
                </>
              )}
            </div>
          )}
          {entries.isError && entries.data && !accessDenied && (
            <div role="alert" className="px-4 py-4 text-13">
              <p>{entries.isFetchNextPageError
                ? "Could not load more drinks. Your earlier results are still here."
                : "Could not refresh drink history. Showing saved results."}</p>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={entries.isFetching}
                onClick={() => entries.isFetchNextPageError
                  ? entries.fetchNextPage()
                  : entries.refetch()}
              >
                {entries.isFetching ? "Retrying…" : "Retry"}
              </button>
            </div>
          )}
          {entries.isSuccess && !accessDenied && !entries.data.pages.some(page => page.length > 0) && (
            <p className="px-4 py-7 text-13">{filtered ? "No drinks match these filters." : "No drinks logged yet."}</p>
          )}
          {!accessDenied && entries.data?.pages.flat().map((r) => (
            <EntryCard
              key={r.id}
              row={r}
              editHref={own ? `/log?id=${r.id}` : undefined}
              nightHref={
                own && r.night_out_id ? `/nights/${r.night_out_id}` : undefined
              }
            />
          ))}
          {!accessDenied && entries.hasNextPage && !entries.isFetchNextPageError && (
            <div className="px-4 py-3">
              <button
                className="btn btn-secondary btn-block !mt-0"
                disabled={entries.isFetchingNextPage}
                onClick={() => entries.fetchNextPage()}
              >
                {entries.isFetchingNextPage ? "Loading…" : "Load more"}
              </button>
            </div>
          )}
        </div>
      )}

      {own && email !== null && (
        <AccountPanel
          username={profile.username}
          userCode={profile.user_code}
          timezone={profile.timezone}
          email={email}
          avatarUrl={profile.avatar_url}
          leaderboardOptIn={leaderboardOptIn}
        />
      )}
    </div>
  );
}
