import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { and, asc, desc, eq, gte, inArray, or, sql } from 'drizzle-orm';
import { UserId } from './auth.guard';
import { DB, type Db } from './db';
import { entries, nightOutMembers, nightOuts, profiles } from './db/schema';
import { entryQuery, withSignedUrls } from './entry-rows';
import { pageNumber } from './pagination';
import { StorageService } from './storage.service';
import {
  closesAt,
  friendOrSelf,
  isFriendsWith,
  isInNight,
  nightCanLog,
  nightFor,
  nightPhase,
  notBlocked,
} from './visibility';

const WRITES = { default: { limit: 30, ttl: 60_000 } };
const CLOSED = 'This night out is closed.';

@Controller('night-outs')
export class NightOutsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: StorageService,
  ) {}

  /** Nights I host or joined, for the log form's picker and the home strip. */
  @Get()
  list(
    @UserId() userId: string,
    @Query('since') since?: string,
    @Query('before_started_at') beforeStartedAt = 'infinity',
    @Query('before_id') beforeId = 'ffffffff-ffff-ffff-ffff-ffffffffffff',
    @Query('limit') limit = '20',
  ) {
    return this.db
      .select({
        id: nightOuts.id,
        name: nightOuts.name,
        started_at: nightOuts.startedAt,
        closes_at: closesAt,
        phase: nightPhase,
        can_log: nightCanLog,
        hosted: sql<boolean>`${nightOuts.userId} = ${userId}::uuid`,
      })
      .from(nightOuts)
      .where(
        and(
          or(
            eq(nightOuts.userId, userId),
            sql`exists (select 1 from night_out_members m where m.night_out_id = night_outs.id
              and m.user_id = ${userId}::uuid and m.status = 'joined')`,
          ),
          notBlocked(userId, nightOuts.userId),
          ...(since ? [gte(nightOuts.startedAt, since)] : []),
          sql`(${nightOuts.startedAt}, ${nightOuts.id}) < (${beforeStartedAt}::timestamptz, ${beforeId}::uuid)`,
        ),
      )
      .orderBy(desc(nightOuts.startedAt), desc(nightOuts.id))
      .limit(pageNumber(limit, 1, 100));
  }

  @Post()
  @Throttle(WRITES)
  async create(
    @UserId() userId: string,
    @Body() body: { name?: unknown; location?: unknown },
  ) {
    if (typeof body?.name !== 'string') {
      throw new BadRequestException('name must be text.');
    }
    if (body.location != null && typeof body.location !== 'string') {
      throw new BadRequestException('location must be text.');
    }
    // started_at is always now(): a night can't be scheduled ahead
    const [row] = await this.db
      .insert(nightOuts)
      .values({ userId, name: body.name, location: body.location ?? null })
      .returning({ id: nightOuts.id });
    return row;
  }

  /** Open invites, for the home page. Declared before :id. */
  @Get('invites')
  invites(@UserId() userId: string) {
    return this.db
      .select({
        id: nightOuts.id,
        name: nightOuts.name,
        location: nightOuts.location,
        started_at: nightOuts.startedAt,
        host_username: profiles.username,
      })
      .from(nightOutMembers)
      .innerJoin(nightOuts, eq(nightOuts.id, nightOutMembers.nightOutId))
      .innerJoin(profiles, eq(profiles.id, nightOuts.userId))
      .where(
        and(
          eq(nightOutMembers.userId, userId),
          eq(nightOutMembers.status, 'invited'),
          sql`now() < ${closesAt}`,
          // an invite only counts while still friends with the host
          friendOrSelf(userId, nightOuts.userId),
        ),
      )
      .orderBy(desc(nightOuts.startedAt));
  }

  @Get(':id')
  async one(@UserId() viewerId: string, @Param('id') id: string) {
    const { night, role } = await nightFor(this.db, viewerId, id);
    // the host sees every status; others see who is (or was) in
    const members =
      role === 'friend'
        ? []
        : await this.db
            .select({
              user_id: nightOutMembers.userId,
              username: profiles.username,
              avatar_url: profiles.avatarUrl,
              status: nightOutMembers.status,
            })
            .from(nightOutMembers)
            .innerJoin(profiles, eq(profiles.id, nightOutMembers.userId))
            .where(
              and(
                eq(nightOutMembers.nightOutId, id),
                notBlocked(viewerId, nightOutMembers.userId),
                role === 'host'
                  ? undefined
                  : inArray(nightOutMembers.status, ['joined', 'left']),
              ),
            )
            .orderBy(asc(nightOutMembers.createdAt));
    const signed = await this.storage.sign([
      night.host_avatar_url,
      ...members.map((m) => m.avatar_url),
    ]);
    const src = (path: string | null) => (path && signed.get(path)) || null;
    return {
      id: night.id,
      user_id: night.user_id,
      name: night.name,
      location: night.location,
      started_at: night.started_at,
      closes_at: night.closes_at,
      phase: night.phase,
      can_log: (role === 'host' || role === 'joined') && night.night_can_log,
      role,
      host: {
        username: night.host_username,
        avatar_src: src(night.host_avatar_url),
      },
      members: members.map(({ avatar_url, ...m }) => ({
        ...m,
        avatar_src: src(avatar_url),
      })),
    };
  }

  /** People in the night see everyone's drinks; a host's friend sees their own friends'. */
  @Get(':id/entries')
  async entries(@UserId() viewerId: string, @Param('id') id: string) {
    const { role } = await nightFor(this.db, viewerId, id);
    const rows = await entryQuery(this.db, viewerId)
      .where(
        and(
          eq(entries.nightOutId, id),
          isInNight(role)
            ? notBlocked(viewerId, entries.userId)
            : friendOrSelf(viewerId, entries.userId),
        ),
      )
      // logged_at ties at minute precision; created_at then id keep polls stable
      .orderBy(asc(entries.loggedAt), asc(entries.createdAt), asc(entries.id));
    return withSignedUrls(this.storage, rows);
  }

  /** The host closes the night early. It can't be reopened. */
  @Post(':id/end')
  @Throttle(WRITES)
  async end(@UserId() userId: string, @Param('id') id: string) {
    await this.assertHost(userId, id);
    // the phase limit is in the write, so a night closing mid-request can't slip through
    const [row] = await this.db
      .update(nightOuts)
      .set({ endedAt: sql`now()` })
      .where(
        and(
          eq(nightOuts.id, id),
          eq(nightOuts.userId, userId),
          sql`now() < ${closesAt}`,
        ),
      )
      .returning({ ended_at: nightOuts.endedAt });
    if (!row) throw new ConflictException(CLOSED);
    return row;
  }

  /**
   * Only once the night is closed, and it wipes the night: every drink logged
   * to it goes too, with its photo, for everyone.
   */
  @Delete(':id')
  @Throttle(WRITES)
  async destroy(@UserId() userId: string, @Param('id') id: string) {
    await this.assertHost(userId, id);
    const photos = await this.db.transaction(async (tx) => {
      // the lock holds back a late drink being logged until the night is gone
      const [night] = await tx
        .select({ id: nightOuts.id })
        .from(nightOuts)
        .where(
          and(
            eq(nightOuts.id, id),
            eq(nightOuts.userId, userId),
            sql`now() >= ${closesAt}`,
          ),
        )
        .for('update');
      if (!night) throw new ConflictException('End the night first.');
      const gone = await tx
        .delete(entries)
        .where(eq(entries.nightOutId, id))
        .returning({ photoPath: entries.photoPath });
      await tx.delete(nightOuts).where(eq(nightOuts.id, id));
      return gone.flatMap((e) => (e.photoPath ? [e.photoPath] : []));
    });
    // the delete has committed; a failed cleanup only leaves orphan files
    if (photos.length) await this.storage.remove(photos).catch(() => {});
    return { deleted: true };
  }

  /** Only the host invites, and only their own friends. */
  @Post(':id/members')
  @Throttle(WRITES)
  async invite(
    @UserId() userId: string,
    @Param('id') id: string,
    @Body() body: { user_id?: unknown },
  ) {
    if (typeof body?.user_id !== 'string') {
      throw new BadRequestException('user_id is required.');
    }
    const invitee = body.user_id.toLowerCase();
    // isFriendsWith is true for self
    if (invitee === userId) {
      throw new BadRequestException('You are already in your own night out.');
    }
    await this.assertHost(userId, id);
    if (!(await isFriendsWith(this.db, userId, invitee))) {
      throw new ForbiddenException('You can only invite friends.');
    }
    // one statement: not closed, and only a removed row can be asked again
    const rows = await this.db.execute<{ status: string }>(sql`
      insert into night_out_members (night_out_id, user_id, status)
      select night_outs.id, ${invitee}::uuid, 'invited' from night_outs
        where night_outs.id = ${id}::uuid and night_outs.user_id = ${userId}::uuid
          and now() < ${closesAt}
      on conflict (night_out_id, user_id) do update set status = 'invited'
        where night_out_members.status = 'removed'
      returning status`);
    if (!rows.length) {
      throw new ConflictException('Already invited, or the night is closed.');
    }
    return { status: 'invited' };
  }

  /** Removing someone takes their drinks off the night; the drinks stay theirs. */
  @Delete(':id/members/:userId')
  @Throttle(WRITES)
  async remove(
    @UserId() userId: string,
    @Param('id') id: string,
    @Param('userId') memberId: string,
  ) {
    await this.assertHost(userId, id);
    return this.db.transaction(async (tx) => {
      // The row lock waits out a drink being saved (assertCanLogTo holds it
      // FOR SHARE), so the update below also ungroups that drink.
      const [row] = await tx
        .update(nightOutMembers)
        .set({ status: 'removed' })
        .where(
          and(
            eq(nightOutMembers.nightOutId, id),
            eq(nightOutMembers.userId, memberId),
            sql`${nightOutMembers.status} <> 'removed'`,
          ),
        )
        .returning({ status: nightOutMembers.status });
      if (!row) throw new NotFoundException('Not in this night out');
      await tx
        .update(entries)
        .set({ nightOutId: null })
        .where(and(eq(entries.nightOutId, id), eq(entries.userId, memberId)));
      return row;
    });
  }

  /** Accept an invite, change your mind after declining, or come back after leaving. */
  @Post(':id/join')
  @Throttle(WRITES)
  async join(@UserId() userId: string, @Param('id') id: string) {
    const { night } = await nightFor(this.db, userId, id);
    const rows = await this.db.execute<{ status: string }>(sql`
      update night_out_members set status = 'joined' from night_outs
        where night_outs.id = night_out_members.night_out_id
          and night_out_members.night_out_id = ${id}::uuid
          and night_out_members.user_id = ${userId}::uuid
          and night_out_members.status in ('invited', 'declined', 'left')
          and now() < ${closesAt}
          and ${friendOrSelf(userId, sql`night_outs.user_id`)}
      returning night_out_members.status`);
    if (!rows.length) {
      if (night.phase === 'closed') throw new ConflictException(CLOSED);
      throw new NotFoundException('You are not invited to this night out');
    }
    return { status: 'joined' };
  }

  /**
   * Joined people go home (their drinks stay); invited people decline. Only
   * while the night is live: leaving a closed one would cost the late drinks.
   */
  @Post(':id/leave')
  @Throttle(WRITES)
  async leave(@UserId() userId: string, @Param('id') id: string) {
    const mine = and(
      eq(nightOutMembers.nightOutId, id),
      eq(nightOutMembers.userId, userId),
      inArray(nightOutMembers.status, ['joined', 'invited']),
    );
    const [row] = await this.db
      .update(nightOutMembers)
      .set({
        status: sql`case ${nightOutMembers.status} when 'joined' then 'left' else 'declined' end`,
      })
      .where(
        and(
          mine,
          sql`exists (select 1 from night_outs where night_outs.id = ${nightOutMembers.nightOutId} and now() < ${closesAt})`,
        ),
      )
      .returning({ status: nightOutMembers.status });
    if (!row) {
      const [member] = await this.db
        .select({ status: nightOutMembers.status })
        .from(nightOutMembers)
        .where(mine);
      if (member) throw new ConflictException(CLOSED);
      throw new NotFoundException('Not in this night out');
    }
    return row;
  }

  private async assertHost(userId: string, id: string) {
    const { role } = await nightFor(this.db, userId, id);
    if (role !== 'host')
      throw new ForbiddenException('Only the host can do that.');
  }
}
