import Link from "next/link";
import { redirect } from "next/navigation";
import { apiServer } from "@/lib/api-server";
import { type Recap, weekLabel, yearLabel } from "@/lib/recap";
import { createClient } from "@/lib/supabase/server";
import Header from "../header";
import ShareRecap from "./share-recap";

/**
 * F8: the current week's stats, or the year in review with ?period=year,
 * computed on read; /recap/image renders the shareable card.
 */
export default async function RecapPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const year = (await searchParams).period === "year";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const recap = await apiServer<Recap>(year ? "/recap?period=year" : "/recap");
  if (!recap?.username) redirect("/onboarding");

  const stats = [
    [recap.nights_out, "Nights out"],
    [recap.unique_drinks, "Unique drinks"],
    [recap.total_entries, "Entries"],
  ] as const;

  return (
    <main className="desktop-page recap-page flex flex-1 flex-col">
      <Header kicker={year ? "Year in review" : "Weekly recap"} />
      <div className="px-4 py-5">
        <h2 className="text-26 tracking-[-0.03em]">
          {year ? `${yearLabel(recap)} in review` : `Week of ${weekLabel(recap)}`}
        </h2>
        <div
          className="mt-4 grid grid-cols-3 rounded-sm border border-divider"
        >
          {stats.map(([n, label], i) => (
            <div
              key={label}
              className={`border-divider px-3.5 py-3 ${i < 2 ? "border-r" : ""}`}
            >
              <div className="text-26 font-extrabold tabular-nums">{n}</div>
              <div className="kicker">{label}</div>
            </div>
          ))}
        </div>
        {recap.most_reacted && (
          <p className="mt-3 text-13">
            Most loved: <b>{recap.most_reacted.drink_name}</b> ·{" "}
            {recap.most_reacted.reactions} ♥
          </p>
        )}
        {year && recap.total_entries > 0 && (
          <ul className="mt-3 flex flex-col gap-1 text-13">
            {recap.top_drink && (
              <li>
                Top drink: <b>{recap.top_drink.name}</b> · {recap.top_drink.count}×
              </li>
            )}
            {recap.top_bar && (
              <li>
                Top bar: <b>{recap.top_bar.name}</b> · {recap.top_bar.count} {recap.top_bar.count === 1 ? "drink" : "drinks"}
              </li>
            )}
            {recap.busiest_night && (
              <li>
                Busiest night:{" "}
                <b>
                  {new Date(recap.busiest_night.date).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    timeZone: "UTC",
                  })}
                </b>{" "}
                · {recap.busiest_night.count}{" "}
                {recap.busiest_night.count === 1 ? "drink" : "drinks"}
              </li>
            )}
            <li>
              New drinks tried: <b>{recap.new_drinks}</b>
            </li>
          </ul>
        )}
        {recap.total_entries === 0 ? (
          <p className="mt-4 text-13 opacity-70">
            Nothing logged yet this {year ? "year" : "week"} — the card fills in as you log.
          </p>
        ) : (
          <ShareRecap year={year} />
        )}
        <Link href={year ? "/recap" : "/recap?period=year"} className="kicker mt-5 block">
          {year ? "Weekly recap →" : "Year in review →"}
        </Link>
      </div>
    </main>
  );
}
