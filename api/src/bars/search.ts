import { and, between, eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { bars } from '../db/schema';

export type Bar = typeof bars.$inferSelect;

export async function barById(db: Db, id: string): Promise<Bar | undefined> {
  const [bar] = await db.select().from(bars).where(eq(bars.id, id));
  return bar;
}

// ponytail: sequential scan per keystroke; add a pg_trgm GIN index if it
// gets slow.
export async function searchBars(db: Db, query: string): Promise<Bar[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  // Joining the aliases means the exact rank only works for single-alias bars.
  const fields = [
    sql`lower(${bars.name})`,
    sql`lower(array_to_string(${bars.aliases}, ' '))`,
    sql`lower(coalesce(${bars.city}, ''))`,
  ];
  const any = (test: (field: (typeof fields)[number]) => unknown) =>
    sql.join(
      fields.map((field) => sql`${test(field)}`),
      sql` or `,
    );
  return db
    .select()
    .from(bars)
    .where(any((field) => sql`strpos(${field}, ${q}) > 0`))
    .orderBy(
      sql`case when ${any((field) => sql`${field} = ${q}`)} then 0
        when ${any((field) => sql`strpos(${field}, ${q}) = 1`)} then 1
        else 2 end`,
      bars.name,
      bars.state,
      bars.city,
    )
    .limit(10);
}

const toRad = (degrees: number) => (degrees * Math.PI) / 180;

function metersBetween(lat1: number, lon1: number, lat2: number, lon2: number) {
  const a =
    Math.sin(toRad(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(toRad(lon2 - lon1) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
}

// ponytail: a lat/lon box on the btree, then exact distances here. The index
// narrows by latitude only; use PostGIS if a 1 km band of the US gets slow.
export async function nearbyBars(
  db: Db,
  lat: number,
  lng: number,
  radius = 500,
): Promise<(Bar & { distance: number })[]> {
  // one degree of latitude is about 111 km; longitude shrinks with cos(lat)
  const dLat = radius / 111_000;
  const dLon = dLat / Math.cos(toRad(lat));
  const box = await db
    .select()
    .from(bars)
    .where(
      and(
        between(bars.lat, lat - dLat, lat + dLat),
        between(bars.lon, lng - dLon, lng + dLon),
      ),
    );
  return box
    .map((bar) => ({
      ...bar,
      distance: metersBetween(lat, lng, bar.lat, bar.lon),
    }))
    .filter((bar) => bar.distance <= radius)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 10);
}
