"use client";

import { useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { api } from "@/lib/api";
import Avatar from "../ui/avatar";

type BoardRow = {
  id: string;
  username: string;
  avatar_src: string | null;
  unique_drinks: number;
  nights_out: number;
};

// Podium places in rank order, so a screen reader hears 1, 2, 3. `order` puts
// first place in the middle on screen. Gold, silver and bronze are the same in
// light and dark, so the numeral on them is always the dark text colour.
// Past phone width the columns stop growing, so the stands stay about as wide
// as the avatars above them and the podium sits centred over its divider.
const PLACES = [
  { order: "order-2", medal: "#e6b422", step: "h-14 text-26 tracking-[-0.03em]" },
  { order: "order-1", medal: "#bfc4ca", step: "h-[38px] text-15" },
  { order: "order-3", medal: "#c97f4a", step: "h-[26px] text-15" },
];

/**
 * F9: ranked on exploration — unique drinks first, nights out second. The API
 * scopes rows to the viewer plus their opted-in mutual friends, so a solo (or
 * opted-out) viewer sees exactly one row: themselves.
 */
export default function Board({ viewerId }: { viewerId: string }) {
  const [window, setWindow] = useState<"week" | "month">("week");
  const board = useQuery({
    queryKey: ["leaderboard", window],
    queryFn: () => api<BoardRow[]>(`/leaderboard?window=${window}`),
  });
  const rows = board.data ?? [];
  const top = rows.length >= 3 ? rows.slice(0, 3) : [];

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex items-baseline gap-2 px-4 pt-4">
        {(["week", "month"] as const).map((w) => (
          <button
            key={w}
            className={`btn !mt-0 text-13 ${window === w ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setWindow(w)}
          >
            {w === "week" ? "This week" : "This month"}
          </button>
        ))}
        <Link href="/recap" className="kicker ml-auto">
          Weekly recap →
        </Link>
      </div>

      {board.isPending ? (
        <div className="kicker px-4 py-7">Loading…</div>
      ) : board.isError ? (
        <p
          className="px-4 py-7 text-13 font-semibold text-accent"
        >
          Could not load the leaderboard.
        </p>
      ) : (
        <div className="mt-4">
          {top.length > 0 && (
            <ol
              role="list"
              aria-label="Top three"
              className="mx-3 grid grid-cols-[1fr_1.15fr_1fr] items-end justify-center gap-1.5 border-b-2 border-divider min-[420px]:grid-cols-[7rem_8rem_7rem]"
            >
              {top.map((r, i) => (
                <li
                  key={r.id}
                  className={`${PLACES[i].order} flex min-w-0 flex-col items-center text-center text-12 leading-[1.35]`}
                  style={{ "--medal": PLACES[i].medal } as CSSProperties}
                >
                  {i === 0 && (
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="mb-2 text-[var(--medal)]"
                    >
                      <circle cx="12" cy="15" r="5.5" />
                      <path d="M9.2 10.3 6.5 3h3.8L12 6.6 13.7 3h3.8l-2.7 7.3" />
                    </svg>
                  )}
                  <span className="flex rounded-full ring-2 ring-[var(--medal)] ring-offset-2 ring-offset-bg">
                    <Avatar
                      src={r.avatar_src}
                      username={r.username}
                      size={i === 0 ? 14 : 11}
                    />
                  </span>
                  {r.id === viewerId && (
                    <span className="kicker mt-2 text-accent !opacity-100">
                      You
                    </span>
                  )}
                  <Link
                    href={`/u/${r.username}`}
                    className={`${r.id === viewerId ? "" : "mt-1.5"} max-w-full truncate text-13 font-extrabold !text-[inherit] no-underline`}
                  >
                    @{r.username}
                  </Link>
                  <span className="tabular-nums">
                    {r.unique_drinks} {r.unique_drinks === 1 ? "drink" : "drinks"}
                  </span>
                  <span className="tabular-nums opacity-70">
                    {r.nights_out} {r.nights_out === 1 ? "night" : "nights"}
                  </span>
                  <span
                    className={`${PLACES[i].step} mt-2 block w-[62%] rounded-t-md bg-[var(--medal)] pt-1.5 font-extrabold leading-none text-[#201e1d] tabular-nums`}
                  >
                    <span className="sr-only">Rank </span>
                    {i + 1}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {rows.slice(top.length).map((r, i) => (
            <div
              key={r.id}
              className={`flex items-center gap-3 border-b py-3 ${r.id === viewerId ? "mx-2 my-1 rounded-md border-transparent bg-divider px-2" : "border-divider px-4"}`}
            >
              <span className="w-6 shrink-0 text-15 font-extrabold tabular-nums">
                {i + top.length + 1}
              </span>
              <Avatar src={r.avatar_src} username={r.username} size={7} />
              <Link
                href={`/u/${r.username}`}
                className="mr-auto min-w-0 truncate text-13 font-extrabold !text-[inherit] no-underline"
              >
                @{r.username}
              </Link>
              <span className="shrink-0 text-13 tabular-nums">
                <b>{r.unique_drinks}</b> {r.unique_drinks === 1 ? "drink" : "drinks"}
              </span>
              <span className="shrink-0 text-13 tabular-nums opacity-70">
                {r.nights_out} {r.nights_out === 1 ? "night" : "nights"}
              </span>
            </div>
          ))}
          {rows.length === 1 && (
            <p className="px-4 py-4 text-13 opacity-70">
              Just you so far — add friends to have someone to beat, or check
              your leaderboard setting on your profile.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
