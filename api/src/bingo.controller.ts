import { Controller, Get, Inject } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { UserId } from './auth.guard';
import { pickCard } from './bingo';
import { DB, type Db } from './db';

type Row = { month: string; id: number; name: string; marked: boolean };

/**
 * Monthly drink bingo: the viewer's 4x4 card of catalog drinks for the
 * current month (from the 1st at 4am, own timezone, the leaderboard's month
 * window). Nothing is stored: the card is a hash rank of user + month over the
 * catalog, and a square is marked when the viewer logged that drink, by
 * normalized name, since the month started.
 * ponytail: reads the whole catalog with a mark per drink on every call; pick
 * in SQL or cache per month if the catalog grows past a few thousand rows.
 */
@Controller('bingo')
export class BingoController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async card(@UserId() userId: string) {
    const rows = (await this.db.execute(sql`
      with me as (select timezone from profiles where id = ${userId}),
      w as (
        select m.timezone,
               (date_trunc('month', now() at time zone m.timezone - interval '4 hours')
                + interval '4 hours') at time zone m.timezone as start_at
        from me m
      )
      select to_char(w.start_at at time zone w.timezone, 'YYYY-MM') as month,
             d.id::int as id, d.name,
             exists (
               select 1 from entries e
               where e.user_id = ${userId}
                 and e.logged_at >= w.start_at
                 and btrim(e.normalized_drink_name) = d.normalized_name
             ) as marked
      from w cross join drinks d
    `)) as unknown as Row[];
    // No profile yet (pre-onboarding): no window, so no rows.
    if (rows.length === 0) return { month: null, squares: [] };

    const { month } = rows[0];
    const byId = new Map(rows.map((r) => [r.id, r]));
    return {
      month,
      squares: pickCard([...byId.keys()], userId, month).map((id) => {
        const { name, marked } = byId.get(id)!;
        return { id, name, marked };
      }),
    };
  }
}
