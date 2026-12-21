import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { and, eq, or, sql, type SQLWrapper } from 'drizzle-orm';
import { isBlockedPair } from './blocks.controller';
import type { Db } from './db';
import { entries, friendships, nightOuts, profiles } from './db/schema';

/**
 * The `is_friends_with` rule, moved into the API: the connection runs as
 * `postgres` and bypasses RLS, so every friend-gated read has to ask here.
 */
export async function isFriendsWith(db: Db, viewerId: string, otherId: string) {
  // Token ids are lowercase; an id from a URL may not be.
  if (viewerId === otherId.toLowerCase()) return true;
  const [row] = await db
    .select({ ok: sql<number>`1` })
    .from(friendships)
    .where(
      and(
        eq(friendships.status, 'accepted'),
        or(
          and(
            eq(friendships.requesterId, viewerId),
            eq(friendships.addresseeId, otherId),
          ),
          and(
            eq(friendships.requesterId, otherId),
            eq(friendships.addresseeId, viewerId),
          ),
        ),
      ),
    )
    .limit(1);
  return !!row;
}

export async function assertCanSee(db: Db, viewerId: string, ownerId: string) {
  if (!(await isFriendsWith(db, viewerId, ownerId))) {
    throw new ForbiddenException('Friends only');
  }
}

type Reader = Pick<Db, 'select'>;

/** SQL: neither side of (viewer, column) has blocked the other. */
export const notBlocked = (viewerId: string, column: SQLWrapper) =>
  sql<boolean>`not exists (select 1 from blocks b
    where (b.blocker_id, b.blocked_id) in
      ((${viewerId}::uuid, ${column}), (${column}, ${viewerId}::uuid)))`;

/** SQL: column is the viewer or an accepted friend of the viewer. */
export const friendOrSelf = (viewerId: string, column: SQLWrapper) =>
  sql<boolean>`(${column} = ${viewerId}::uuid or exists (select 1 from friendships f
    where f.status = 'accepted' and (f.requester_id, f.addressee_id) in
      ((${viewerId}::uuid, ${column}), (${column}, ${viewerId}::uuid))))`;

/**
 * Shared night timing, in one place. Always the database's clock. Table names
 * are spelled out because Drizzle drops them from columns in a select list
 * without joins, which would break the correlated subquery; every caller
 * selects from an unaliased night_outs.
 */
export const closesAt = sql<string>`coalesce(night_outs.ended_at, night_outs.started_at + interval '8 hours')`;
export const nightPhase = sql<
  'live' | 'closed'
>`case when now() < ${closesAt} then 'live' else 'closed' end`;
/** Late drinks for 8 hours after closing; a night nobody was invited to has no clock. */
export const nightCanLog = sql<boolean>`(now() < ${closesAt} + interval '8 hours'
  or not exists (select 1 from night_out_members m where m.night_out_id = night_outs.id))`;

export type NightRole =
  'host' | 'joined' | 'left' | 'invited' | 'declined' | 'friend';
/** Roles that see everyone's drinks in the night. */
export const isInNight = (role: NightRole | null) =>
  role === 'host' || role === 'joined' || role === 'left';

const hostId = sql`night_outs.user_id`;

async function loadNight(db: Reader, viewerId: string, nightId: string) {
  const [night] = await db
    .select({
      id: nightOuts.id,
      user_id: nightOuts.userId,
      name: nightOuts.name,
      location: nightOuts.location,
      started_at: nightOuts.startedAt,
      closes_at: closesAt,
      phase: nightPhase,
      night_can_log: nightCanLog,
      host_username: profiles.username,
      host_avatar_url: profiles.avatarUrl,
      status: sql<string | null>`(select m.status from night_out_members m
        where m.night_out_id = night_outs.id and m.user_id = ${viewerId}::uuid)`,
      host_friend: friendOrSelf(viewerId, hostId),
      host_ok: notBlocked(viewerId, hostId),
    })
    .from(nightOuts)
    // keeps table names on the columns above
    .innerJoin(profiles, eq(profiles.id, nightOuts.userId))
    .where(eq(nightOuts.id, nightId));
  if (!night) return null;
  let role: NightRole | null = null;
  if (night.user_id === viewerId) role = 'host';
  else if (!night.host_ok) role = null;
  else if (night.status === 'joined' || night.status === 'left')
    role = night.status;
  else if (!night.host_friend) role = null;
  else if (night.status === 'invited' || night.status === 'declined')
    role = night.status;
  else role = 'friend';
  return { night, role };
}

/** The night and what the viewer is in it. 404 if missing, 403 with no role. */
export async function nightFor(db: Reader, viewerId: string, nightId: string) {
  const found = await loadNight(db, viewerId, nightId);
  if (!found) throw new NotFoundException('No such night out');
  if (!found.role) throw new ForbiddenException('Friends only');
  return { night: found.night, role: found.role };
}

/**
 * Reactions and comments follow the entry. Friends of the author pass; so do
 * people in the entry's night, unless they and the author blocked each other.
 * The role comes from loadNight, so a block with the host shuts this door too.
 */
export async function assertCanSeeEntry(
  db: Db,
  viewerId: string,
  entryId: string,
) {
  const [entry] = await db
    .select({ userId: entries.userId, nightOutId: entries.nightOutId })
    .from(entries)
    .where(eq(entries.id, entryId));
  if (!entry) throw new NotFoundException('No such entry');
  if (await isFriendsWith(db, viewerId, entry.userId)) return entry.userId;
  if (entry.nightOutId) {
    const found = await loadNight(db, viewerId, entry.nightOutId);
    if (found && isInNight(found.role)) {
      if (!(await isBlockedPair(db, viewerId, entry.userId))) {
        return entry.userId;
      }
    }
  }
  throw new ForbiddenException('Friends only');
}
