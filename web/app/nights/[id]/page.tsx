"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, json } from "@/lib/api";
import Header from "../../ui/header";
import Avatar from "../../ui/avatar";
import StatCards from "../../ui/stat-cards";
import EntryCard, { type EntryRowData } from "../../ui/entry-card";
import { clock } from "../../nights-strip";

type Role = "host" | "joined" | "left" | "invited" | "declined" | "friend";
type Member = {
  user_id: string;
  username: string;
  avatar_src: string | null;
  status: "invited" | "joined" | "left" | "declined" | "removed";
};
// Web and API deploy separately, so everything the shared night added is optional.
type NightOut = {
  id: string;
  user_id: string;
  name: string;
  location: string | null;
  started_at: string;
  closes_at?: string;
  phase?: "live" | "closed";
  can_log?: boolean;
  role?: Role;
  host?: { username: string; avatar_src: string | null };
  members?: Member[];
};
type Friendship = {
  requester_id: string;
  addressee_id: string;
  status: string;
  requester: { username: string };
  addressee: { username: string };
};

const STATUS: Record<Member["status"], string> = {
  joined: "",
  invited: "Invited",
  left: "Left",
  declined: "Not coming",
  removed: "Removed",
};

// Every poll signs fresh photo URLs, which would download each photo again.
// Keep the first URL per file for 45 minutes; signatures last an hour.
const KEEP = 45 * 60_000;
const firstUrl = new Map<string, { url: string; at: number }>();
function steady<T extends string | null | undefined>(url: T): T {
  if (!url) return url;
  const file = url.split("?")[0];
  const hit = firstUrl.get(file);
  if (hit && Date.now() - hit.at < KEEP) return hit.url as T;
  firstUrl.set(file, { url, at: Date.now() });
  return url;
}

export default function NightOutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  // "tap again" guard for the buttons that can't be undone
  const [armed, setArmed] = useState<string | null>(null);

  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api<{ id: string }>("/me"),
    staleTime: Infinity,
  });
  const viewerId = me.data?.id ?? null;

  const night = useQuery({
    queryKey: ["night", id],
    queryFn: async () => {
      const n = await api<NightOut>(`/night-outs/${id}`);
      return {
        ...n,
        host: n.host && { ...n.host, avatar_src: steady(n.host.avatar_src) },
        members: n.members?.map((m) => ({
          ...m,
          avatar_src: steady(m.avatar_src),
        })),
      };
    },
    retry: false,
    // phase comes from the server's clock, never the phone's. A closed night
    // is still watched while late drinks are open; a failed one (deleted) is not.
    // A night with nobody else in it can be logged to forever, so it is not either.
    refetchInterval: (q) =>
      q.state.error
        ? false
        : q.state.data?.phase === "live"
          ? 15_000
          : q.state.data?.can_log && q.state.data.members?.length
            ? 60_000
            : false,
  });
  const live = night.data?.phase === "live";

  const entries = useQuery({
    queryKey: ["night-entries", id],
    // The API decides which drinks this viewer may see and signs the photo
    // URLs. The label is already the page heading, so it is dropped.
    queryFn: async () =>
      (await api<EntryRowData[]>(`/night-outs/${id}/entries`)).map((r) => ({
        ...r,
        night_out_name: null,
        photo_url: steady(r.photo_url),
        avatar_src: steady(r.avatar_src),
      })),
    refetchInterval: live && !night.error ? 15_000 : false,
  });

  const role = night.data?.role;
  const friendships = useQuery({
    queryKey: ["friendships"],
    enabled: role === "host" && live,
    queryFn: () => api<Friendship[]>("/friendships"),
  });

  const act = useMutation({
    mutationFn: (call: { path: string; method: string; body?: unknown }) =>
      api(`/night-outs/${id}${call.path}`, {
        method: call.method,
        ...(call.body ? json(call.body) : {}),
      }),
    onSuccess: (_d, call) => {
      setArmed(null);
      if (call.method === "DELETE" && !call.path) router.push("/");
    },
    // A refused action means the page was stale (the night closed, say).
    onSettled: (_d, error, call) => {
      if (!error && call.method === "DELETE" && !call.path) return;
      queryClient.invalidateQueries();
    },
  });
  const post = (path: string, body?: unknown) =>
    act.mutate({ path, method: "POST", body });
  const twice = (key: string, run: () => void) =>
    armed === key ? run() : setArmed(key);

  // A failed poll keeps the last good page; a 403 or 404 means it is gone for us.
  const gone =
    night.error instanceof ApiError && [403, 404].includes(night.error.status);

  if (night.isPending) {
    return (
      <main className="desktop-page night-page flex flex-1 flex-col">
        <Header kicker="Night out" />
        <div className="kicker px-4 py-7">Loading…</div>
      </main>
    );
  }
  if (!night.data || gone) {
    return (
      <main className="desktop-page night-page flex flex-1 flex-col">
        <Header kicker="Night out" />
        <p className="px-4 py-7 text-13 font-semibold text-accent">
          Could not load that night out.
        </p>
      </main>
    );
  }

  const n = night.data;
  const members = n.members ?? [];
  const rows = entries.data ?? [];
  const answered = role !== "invited" && role !== "declined";
  const drinksBy = (userId: string) =>
    rows.filter((r) => r.user_id === userId).length;
  const invitable =
    friendships.data
      ?.filter((f) => f.status === "accepted")
      .map((f) =>
        f.requester_id === viewerId
          ? { id: f.addressee_id, username: f.addressee.username }
          : { id: f.requester_id, username: f.requester.username }
      )
      .filter((f) => !members.some((m) => m.user_id === f.id)) ?? [];

  return (
    <main className="desktop-page night-page flex flex-1 flex-col">
      <Header kicker="Night out" />
      <div className="px-4 py-5">
        <h2 className="text-26 tracking-[-0.03em]">{n.name}</h2>
        <div className="mt-1 text-13 opacity-70">
          {new Date(n.started_at).toLocaleDateString()}
          {n.location && ` · ${n.location}`}
        </div>
        {n.phase && (
          <div className="kicker mt-2" role="status">
            {live && n.closes_at ? `Live until ${clock(n.closes_at)}` : "Closed"}
          </div>
        )}

        {role === "invited" && live && (
          <div className="mt-4 flex gap-2">
            <button
              className="btn btn-primary"
              disabled={act.isPending}
              onClick={() => post("/join")}
            >
              Accept
            </button>
            <button
              className="btn btn-secondary"
              disabled={act.isPending}
              onClick={() => post("/leave")}
            >
              Decline
            </button>
          </div>
        )}
        {(role === "declined" || role === "left") && live && (
          <button
            className="btn btn-primary mt-4"
            disabled={act.isPending}
            onClick={() => post("/join")}
          >
            {role === "left" ? "Rejoin" : "Join after all"}
          </button>
        )}
        {n.can_log && (
          <Link
            href={`/log?night=${n.id}`}
            className="btn btn-primary btn-block mt-4"
          >
            {live ? "Log a drink here" : "Add a drink you forgot"}
          </Link>
        )}
        {act.error && (
          <p role="alert" className="mt-3 text-13 font-semibold text-accent">
            {act.error.message}
          </p>
        )}

        {answered && rows.length > 0 && (
          <StatCards
            stats={[
              [rows.length, "Drinks"],
              [
                new Set(rows.map((r) => r.drink_name.toLowerCase())).size,
                "Different",
              ],
              [new Set(rows.map((r) => r.user_id)).size, "Drinking"],
            ]}
          />
        )}

        {n.host && (
          <>
            <div className="kicker mt-6 mb-2">Who’s in</div>
            <div className="flex items-center gap-2 py-1.5">
              <Avatar
                src={n.host.avatar_src}
                username={n.host.username}
                size={7}
              />
              <span className="mr-auto font-extrabold">
                @{n.host.username}
              </span>
              <span className="kicker">
                Host{answered ? ` · ${drinksBy(n.user_id)}` : ""}
              </span>
            </div>
            {members.map((m) => (
              <div key={m.user_id} className="flex items-center gap-2 py-1.5">
                <Avatar src={m.avatar_src} username={m.username} size={7} />
                <span className="mr-auto font-extrabold">@{m.username}</span>
                <span className="kicker">
                  {[
                    STATUS[m.status],
                    answered && (m.status === "joined" || m.status === "left")
                      ? String(drinksBy(m.user_id))
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {role === "host" && m.status === "removed" && live && (
                  <button
                    className="btn btn-sm btn-secondary !mt-0"
                    disabled={act.isPending}
                    onClick={() => post("/members", { user_id: m.user_id })}
                  >
                    Invite again
                  </button>
                )}
                {role === "host" &&
                  m.status !== "removed" &&
                  m.status !== "declined" && (
                    <button
                      className="btn btn-sm btn-secondary !mt-0"
                      disabled={act.isPending}
                      onClick={() =>
                        twice(m.user_id, () =>
                          act.mutate({
                            path: `/members/${m.user_id}`,
                            method: "DELETE",
                          })
                        )
                      }
                    >
                      {armed === m.user_id ? "Tap again to remove" : "Remove"}
                    </button>
                  )}
              </div>
            ))}
          </>
        )}

        {role === "host" && live && (
          <>
            <div className="kicker mt-6 mb-2">Invite friends</div>
            {friendships.isSuccess && invitable.length === 0 && (
              <p className="text-13 opacity-70">
                Everyone you’re friends with is already here.
              </p>
            )}
            {invitable.map((f) => (
              <div key={f.id} className="flex items-center gap-2 py-1.5">
                <span className="mr-auto font-extrabold">@{f.username}</span>
                <button
                  className="btn btn-sm btn-secondary !mt-0"
                  disabled={act.isPending}
                  onClick={() => post("/members", { user_id: f.id })}
                >
                  Invite
                </button>
              </div>
            ))}
          </>
        )}
      </div>

      {answered ? (
        <>
          {/* A block, so the card margins collapse as they do in the feed. */}
          <div>
            {rows.map((r) => (
              <EntryCard
                key={r.id}
                row={r}
                showAuthor
                editHref={
                  r.user_id === viewerId ? `/log?id=${r.id}` : undefined
                }
              />
            ))}
          </div>
          {entries.isSuccess && !rows.length && (
            <p className="px-4 text-13 opacity-70">
              No entries in this night out.
            </p>
          )}
        </>
      ) : (
        <p className="px-4 text-13 opacity-70">
          Join to see everyone’s drinks.
        </p>
      )}

      <div className="px-4 py-5">
        {role === "joined" && live && (
          <button
            className="btn btn-secondary btn-block"
            disabled={act.isPending}
            onClick={() => twice("leave", () => post("/leave"))}
          >
            {armed === "leave" ? "Tap again to leave" : "Leave (I went home)"}
          </button>
        )}
        {role === "host" && live && (
          <button
            className="btn btn-secondary btn-block"
            disabled={act.isPending}
            onClick={() => twice("end", () => post("/end"))}
          >
            {armed === "end" ? "Tap again to end the night" : "End night"}
          </button>
        )}
        {role === "host" && !live && (
          <button
            className="btn btn-md btn-block !border-accent !text-accent"
            disabled={act.isPending}
            onClick={() =>
              twice("delete", () => act.mutate({ path: "", method: "DELETE" }))
            }
          >
            {armed === "delete"
              ? "Tap again to delete the night and everyone’s drinks"
              : "Delete night"}
          </button>
        )}
      </div>
    </main>
  );
}
