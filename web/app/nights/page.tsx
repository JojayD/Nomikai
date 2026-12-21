"use client";

import Link from "next/link";
import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import Header from "../ui/header";

const PAGE_SIZE = 20;

type Night = {
  id: string;
  name: string;
  started_at: string;
  phase: "live" | "closed";
  hosted: boolean;
};
type Cursor = { before_started_at: string; before_id: string } | null;

// Every night I hosted or joined. A closed one I hosted can be deleted from its page.
export default function NightsPage() {
  const nights = useInfiniteQuery({
    queryKey: ["night-outs", "all"],
    queryFn: ({ pageParam }: { pageParam: Cursor }) =>
      api<Night[]>(
        `/night-outs?${new URLSearchParams({
          limit: String(PAGE_SIZE),
          ...pageParam,
        })}`
      ),
    initialPageParam: null as Cursor,
    getNextPageParam: (last): Cursor =>
      last.length < PAGE_SIZE
        ? null
        : {
            before_started_at: last[last.length - 1].started_at,
            before_id: last[last.length - 1].id,
          },
  });
  const rows = nights.data?.pages.flat() ?? [];

  return (
    <main className="desktop-page night-page flex flex-1 flex-col">
      <Header kicker="Night outs" />
      {nights.isPending ? (
        <div className="kicker px-4 py-7">Loading…</div>
      ) : nights.isError ? (
        <p role="alert" className="px-4 py-7 text-13 font-semibold text-accent">
          Could not load your night outs.
        </p>
      ) : (
        rows.length === 0 && (
          <p className="px-4 py-5 text-13 opacity-70">No night outs yet.</p>
        )
      )}
      {rows.map((n) => (
        <Link
          key={n.id}
          href={`/nights/${n.id}`}
          className="block border-b border-divider px-4 py-3 text-13 lg:px-0"
        >
          <span className="font-bold">{n.name}</span>
          <span className="block opacity-70">
            {new Date(n.started_at).toLocaleDateString([], {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}{" "}
            · {n.phase === "live" ? "Live" : "Closed"}
            {n.hosted && " · Hosted by you"}
          </span>
        </Link>
      ))}
      {nights.hasNextPage && (
        <div className="px-4 py-5">
          <button
            className="btn btn-secondary btn-block"
            disabled={nights.isFetchingNextPage}
            onClick={() => nights.fetchNextPage()}
          >
            {nights.isFetchingNextPage ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </main>
  );
}
