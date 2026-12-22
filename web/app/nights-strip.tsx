"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

type Invite = { id: string; name: string; host_username: string };
type Night = {
  id: string;
  name: string;
  closes_at?: string;
  phase?: "live" | "closed";
  can_log?: boolean;
};

const row =
  "block border-b border-divider px-4 py-3 text-13 font-bold lg:px-0";

export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// Shared night outs on the home page: start one, answer an invite, get back to
// tonight's. Sits outside Feed, which returns early when it is empty.
export default function NightsStrip() {
  // No push notifications yet, so an invite is found by looking.
  const invites = useQuery({
    queryKey: ["night-outs", "invites"],
    queryFn: () => api<Invite[]>("/night-outs/invites"),
    refetchInterval: 30_000,
  });
  const tonight = useQuery({
    queryKey: ["night-outs", "tonight"],
    queryFn: () =>
      api<Night[]>(
        `/night-outs?since=${encodeURIComponent(
          new Date(Date.now() - 24 * 3_600_000).toISOString()
        )}`
      ),
    refetchInterval: 30_000,
  });

  return (
    <>
      <Link href="/nights/new" className={row}>
        Start a night out · Invite friends, one shared tally
      </Link>
      <Link href="/nights" className={row}>
        Your night outs
      </Link>
      {invites.data?.map((i) => (
        <Link key={i.id} href={`/nights/${i.id}`} className={`${row} text-accent`}>
          @{i.host_username} invited you · {i.name}
        </Link>
      ))}
      {tonight.data
        ?.filter((n) => n.phase === "live" || (n.phase && n.can_log))
        .map((n) => (
          <Link key={n.id} href={`/nights/${n.id}`} className={row}>
            {n.name} ·{" "}
            {n.phase === "live" && n.closes_at
              ? `Live until ${clock(n.closes_at)}`
              : "Closed"}
          </Link>
        ))}
    </>
  );
}
