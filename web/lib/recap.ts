export type Recap = {
  username: string | null;
  timezone: string | null;
  period_start: string | null;
  total_entries: number;
  unique_drinks: number;
  nights_out: number;
  most_reacted: { drink_name: string; reactions: number } | null;
  // Only with ?period=year
  top_drink?: { name: string; count: number } | null;
  top_bar?: { name: string; count: number } | null;
  busiest_night?: { date: string; count: number } | null;
  new_drinks?: number;
};

export function weekLabel(recap: Recap) {
  if (!recap.period_start) return "";
  return new Date(recap.period_start).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: recap.timezone ?? undefined,
  });
}

export function yearLabel(recap: Recap) {
  if (!recap.period_start) return "";
  return new Date(recap.period_start).toLocaleDateString("en-US", {
    year: "numeric",
    timeZone: recap.timezone ?? undefined,
  });
}
