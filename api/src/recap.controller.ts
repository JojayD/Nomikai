import { Controller, Get, Inject, Query } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { UserId } from './auth.guard';
import { DB, type Db } from './db';

/**
 * F8: the viewer's stats for the current week (since Monday 4am, own
 * timezone), or with ?period=year the current year (since Jan 1 4am) plus
 * top drink, top bar, busiest night and new drinks. Computed on read instead of a scheduled job: the numbers are a
 * pure function of the window, so recomputing is idempotent by construction
 * and there is no snapshot to get stale.
 * ponytail: no weekly cron; add one only if a push notification ever needs it.
 */
@Controller('recap')
export class RecapController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async current(@UserId() userId: string, @Query('period') period?: string) {
    const year = period === 'year';
    // Start of the window as an instant, for a `me m` row in scope.
    const start = sql`(date_trunc(${year ? 'year' : 'week'}::text, now() at time zone m.timezone - interval '4 hours')
                + interval '4 hours') at time zone m.timezone`;
    const [stats] = (await this.db.execute(sql`
      with me as (select username, timezone from profiles where id = ${userId}),
      w as (
        select ${start} as start_at
        from me m
      )
      select (select username from me) as username,
             (select timezone from me) as timezone,
             (select start_at from w) as period_start,
             count(*)::int as total_entries,
             count(distinct nullif(btrim(e.normalized_drink_name), ''))::int as unique_drinks,
             count(distinct ((e.logged_at at time zone (select timezone from me) - interval '4 hours')::date))::int as nights_out
      from entries e
      where e.user_id = ${userId} and e.logged_at >= (select start_at from w)
    `)) as unknown as [
      {
        username: string | null;
        timezone: string | null;
        period_start: string | null;
        total_entries: number;
        unique_drinks: number;
        nights_out: number;
      },
    ];

    const [mostReacted] = (await this.db.execute(sql`
      with me as (select timezone from profiles where id = ${userId})
      select coalesce(d.name, e.custom_drink_name) as drink_name,
             count(*)::int as reactions
      from entries e
      join reactions r on r.entry_id = e.id
      left join drinks d on d.id = e.drink_id
      where e.user_id = ${userId}
        and e.logged_at >= (
          select ${start}
          from me m)
      group by e.id, coalesce(d.name, e.custom_drink_name)
      order by count(*) desc, max(r.created_at) desc
      limit 1
    `)) as unknown as [{ drink_name: string; reactions: number } | undefined];

    if (!year) return { ...stats, most_reacted: mostReacted ?? null };

    const [extras] = (await this.db.execute(sql`
      with me as (select timezone from profiles where id = ${userId}),
      w as (select ${start} as start_at from me m),
      mine as (
        select e.logged_at, e.location,
               nullif(btrim(e.normalized_drink_name), '') as norm,
               coalesce(d.name, e.custom_drink_name) as drink_name,
               (e.logged_at at time zone (select timezone from me) - interval '4 hours')::date as night
        from entries e
        left join drinks d on d.id = e.drink_id
        where e.user_id = ${userId}
      ),
      win as (select * from mine where logged_at >= (select start_at from w))
      select
        (select json_build_object('name', (array_agg(btrim(drink_name) order by logged_at))[1], 'count', count(*))
         from win where norm is not null
         group by norm order by count(*) desc, max(logged_at) desc limit 1) as top_drink,
        (select json_build_object('name', (array_agg(btrim(location) order by logged_at))[1], 'count', count(*))
         from win where nullif(btrim(location), '') is not null
         group by lower(btrim(location)) order by count(*) desc, max(logged_at) desc limit 1) as top_bar,
        (select json_build_object('date', night, 'count', count(*))
         from win group by night order by count(*) desc, night desc limit 1) as busiest_night,
        (select count(*)::int from (
           select 1 from mine where norm is not null
           group by norm having min(logged_at) >= (select start_at from w)) n) as new_drinks
    `)) as unknown as [
      {
        top_drink: { name: string; count: number } | null;
        top_bar: { name: string; count: number } | null;
        busiest_night: { date: string; count: number } | null;
        new_drinks: number;
      },
    ];

    return { ...stats, most_reacted: mostReacted ?? null, ...extras };
  }
}
