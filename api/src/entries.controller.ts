import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Throttle } from '@nestjs/throttler';
import { and, desc, eq, isNotNull, or, sql } from 'drizzle-orm';
import { UserId } from './auth.guard';
import { DB, type Db } from './db';
import { drinks, entries, nightOutMembers, nightOuts } from './db/schema';
import { entryQuery, withSignedUrls } from './entry-rows';
import { jpegFilePipe, photoFileInterceptor } from './photo-upload';
import { StorageService } from './storage.service';
import { assertCanSee, nightCanLog, notBlocked } from './visibility';
import { pageNumber } from './pagination';

type EntryBody = {
  id?: string;
  drink_id: number | null;
  custom_drink_name: string | null;
  night_out_id: string | null;
  logged_at: string;
  location: string | null;
  bar_id?: string | null;
  note: string | null;
  rating: number | null;
  new_night_out?: { id?: string; name: string; location: string | null } | null;
};

@Controller('entries')
export class EntriesController {
  private readonly logger = new Logger(EntriesController.name);
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: StorageService,
  ) {}

  /** Own logging history, for ranking repeats above the curated list (F4). */
  @Get('history')
  history(@UserId() userId: string) {
    return this.db
      .select({
        drink_id: entries.drinkId,
        custom_drink_name: entries.customDrinkName,
        normalized_drink_name: entries.normalizedDrinkName,
      })
      .from(entries)
      .where(eq(entries.userId, userId));
  }

  /** A profile's history. Friend-gated, newest first. */
  @Get()
  async list(
    @UserId() viewerId: string,
    @Query('user_id') targetId: string,
    @Query('limit') limit = '30',
    @Query('offset') offset = '0',
    @Query('q') q?: unknown,
    @Query('recommended') recommended?: unknown,
    @Query('photos') photos?: unknown,
  ) {
    if (typeof targetId !== 'string') {
      throw new BadRequestException('user_id is required.');
    }
    if (q !== undefined && typeof q !== 'string') {
      throw new BadRequestException('Search must be text.');
    }
    const search = typeof q === 'string' ? q.trim() : '';
    if ([...search].length > 120) {
      throw new BadRequestException('Search must be 120 characters or fewer.');
    }
    if (recommended !== undefined && recommended !== 'true') {
      throw new BadRequestException('Recommended must be true.');
    }
    if (photos !== undefined && photos !== 'true') {
      throw new BadRequestException('Photos must be true.');
    }
    await assertCanSee(this.db, viewerId, targetId);
    const matches = search
      ? or(
          sql`strpos(lower(coalesce(${drinks.name}, ${entries.customDrinkName}, '')), lower(${search})) > 0`,
          sql`strpos(lower(coalesce(${entries.location}, '')), lower(${search})) > 0`,
          sql`strpos(lower(coalesce(${entries.note}, '')), lower(${search})) > 0`,
          sql`strpos(lower(coalesce(${nightOuts.name}, '')), lower(${search})) > 0`,
        )
      : undefined;
    const rows = await entryQuery(this.db, viewerId)
      .where(
        and(
          eq(entries.userId, targetId),
          recommended === 'true' ? eq(entries.rating, 3) : undefined,
          photos === 'true' ? isNotNull(entries.photoPath) : undefined,
          matches,
        ),
      )
      // logged_at ties at minute precision; created_at then id make the
      // order (and offset pagination) deterministic
      .orderBy(
        desc(entries.loggedAt),
        desc(entries.createdAt),
        desc(entries.id),
      )
      .limit(pageNumber(limit, 1, 100))
      .offset(pageNumber(offset, 0));
    return withSignedUrls(this.storage, rows);
  }

  /** The edit form's seed: own entries only, since only the owner can edit. */
  @Get(':id')
  async one(@UserId() userId: string, @Param('id') id: string) {
    const [row] = await this.db
      .select({
        id: entries.id,
        drink_id: entries.drinkId,
        drink_name: drinks.name,
        custom_drink_name: entries.customDrinkName,
        night_out_id: entries.nightOutId,
        night_out_name: nightOuts.name,
        logged_at: entries.loggedAt,
        location: entries.location,
        bar_id: entries.barId,
        note: entries.note,
        rating: entries.rating,
        photo_path: entries.photoPath,
      })
      .from(entries)
      .leftJoin(drinks, eq(drinks.id, entries.drinkId))
      .leftJoin(nightOuts, eq(nightOuts.id, entries.nightOutId))
      .where(and(eq(entries.id, id), eq(entries.userId, userId)));
    if (!row) throw new NotFoundException('No such entry');
    return row;
  }

  /**
   * "+ New night out" creates the night and the entry together, so a failed
   * insert cannot leave an orphan session behind.
   */
  @Post()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  create(@UserId() userId: string, @Body() body: EntryBody) {
    assertLoggedAt(body.logged_at);
    return this.db.transaction(async (tx) => {
      const nightOutId = await resolveNightOut(tx, userId, body);
      if (nightOutId) await assertCanLogTo(tx, userId, nightOutId);
      const [row] = await tx
        .insert(entries)
        .values({
          ...(body.id && { id: body.id }),
          userId,
          drinkId: body.drink_id,
          customDrinkName: body.custom_drink_name,
          nightOutId,
          loggedAt: body.logged_at,
          location: body.location,
          barId: body.bar_id,
          note: body.note,
          rating: body.rating,
          // overwritten by the entries_normalized_drink_name trigger
          normalizedDrinkName: '',
        })
        .returning({ id: entries.id, finite: loggedAtFinite });
      if (!row.finite) throw new BadRequestException(NOT_A_TIME);
      return { id: row.id };
    });
  }

  @Patch(':id')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  update(
    @UserId() userId: string,
    @Param('id') id: string,
    @Body() body: EntryBody,
  ) {
    assertLoggedAt(body.logged_at);
    return this.db.transaction(async (tx) => {
      const owned = and(eq(entries.id, id), eq(entries.userId, userId));
      // Locked so a host removing this person can't race the save.
      const [stored] = await tx
        .select({ nightOutId: entries.nightOutId })
        .from(entries)
        .where(owned)
        .for('update');
      if (!stored) throw new NotFoundException('No such entry');
      const nightOutId = await resolveNightOut(tx, userId, body);
      // An unchanged night is not re-checked: someone who left can still fix a typo.
      if (nightOutId && nightOutId.toLowerCase() !== stored.nightOutId) {
        await assertCanLogTo(tx, userId, nightOutId);
      }
      const changes = {
        drinkId: body.drink_id,
        customDrinkName: body.custom_drink_name,
        nightOutId,
        loggedAt: body.logged_at,
        location: body.location,
        barId: body.bar_id,
        note: body.note,
        rating: body.rating,
      };
      if (Object.values(changes).every((value) => value === undefined)) {
        throw new BadRequestException('No entry changes supplied.');
      }
      const [row] = await tx
        .update(entries)
        .set(changes)
        .where(owned)
        .returning({ id: entries.id, finite: loggedAtFinite });
      if (!row.finite) throw new BadRequestException(NOT_A_TIME);
      return { id: row.id };
    });
  }

  @Delete(':id')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async destroy(@UserId() userId: string, @Param('id') id: string) {
    const [row] = await this.db
      .delete(entries)
      .where(and(eq(entries.id, id), eq(entries.userId, userId)))
      .returning({ photoPath: entries.photoPath });
    if (!row) throw new NotFoundException('No such entry');
    await this.removeUnusedPhoto(row.photoPath);
    return { deleted: true };
  }

  @Post(':id/photo')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(photoFileInterceptor())
  async setPhoto(
    @UserId() userId: string,
    @Param('id') id: string,
    @UploadedFile(jpegFilePipe()) file: Express.Multer.File,
  ) {
    await this.assertOwn(userId, id);
    // Never reuse an object name: a delayed deletion must not remove a newer photo.
    const path = `${userId}/${id}-${randomUUID()}.jpg`;
    let previous: string | null;
    try {
      await this.storage.upload(path, file.buffer, 'image/jpeg');
      previous = await this.replacePhoto(userId, id, path);
    } catch (error) {
      await this.removeUnusedPhoto(path);
      throw error;
    }
    await this.removeUnusedPhoto(previous);
    return { photo_path: path };
  }

  @Delete(':id/photo')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async clearPhoto(@UserId() userId: string, @Param('id') id: string) {
    const previous = await this.replacePhoto(userId, id, null);
    await this.removeUnusedPhoto(previous);
    return { photo_path: null };
  }

  private replacePhoto(userId: string, id: string, path: string | null) {
    return this.db.transaction(async (tx) => {
      const owner = and(eq(entries.id, id), eq(entries.userId, userId));
      const [row] = await tx
        .select({ photoPath: entries.photoPath })
        .from(entries)
        .where(owner)
        .for('update');
      if (!row) throw new NotFoundException('No such entry');
      await tx.update(entries).set({ photoPath: path }).where(owner);
      return row.photoPath;
    });
  }

  private async removeUnusedPhoto(path: string | null) {
    if (!path) return;
    try {
      await this.storage.remove([path]);
    } catch {
      // The entry change has already committed. Do not report a failed save
      // or delete that a retry cannot undo; keep cleanup failures observable.
      this.logger.warn(`Could not remove unused photo: ${path}`);
    }
  }

  private async assertOwn(userId: string, id: string) {
    const [row] = await this.db
      .select({ userId: entries.userId })
      .from(entries)
      .where(eq(entries.id, id));
    if (!row) throw new NotFoundException('No such entry');
    if (row.userId !== userId) throw new ForbiddenException('Not your entry');
  }
}

/**
 * 'infinity' is a valid timestamptz but no time a drink was had: the feed can
 * never scroll past it. Postgres parsed the string, so Postgres is asked.
 * A day ahead allows for a wrong phone clock; further is not a drink had.
 */
const loggedAtFinite = sql<boolean>`(isfinite(${entries.loggedAt}) and ${entries.loggedAt} <= now() + interval '1 day')`;
const NOT_A_TIME = 'logged_at must be a time.';

/** The driver throws on a number; absent and null are the column's business. */
function assertLoggedAt(value: unknown) {
  if (value != null && typeof value !== 'string') {
    throw new BadRequestException(NOT_A_TIME);
  }
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * Only the host or a joined member may put a drink in a night, and only until
 * its late-drinks window ends. The member row is locked FOR SHARE so a removal
 * waits for this save, then ungroups the drink.
 */
async function assertCanLogTo(tx: Tx, userId: string, nightId: string) {
  const NOT_IN = 'You are not in this night out.';
  const [night] = await tx
    .select({
      hostId: nightOuts.userId,
      canLog: nightCanLog,
      hostOk: notBlocked(userId, sql`night_outs.user_id`),
    })
    .from(nightOuts)
    .where(eq(nightOuts.id, nightId))
    // Delete night locks the night first too: taking it here keeps the two in
    // one lock order, so the loser waits instead of deadlocking.
    .for('share');
  if (!night) throw new ForbiddenException(NOT_IN);
  if (night.hostId !== userId) {
    const [member] = await tx
      .select({ status: nightOutMembers.status })
      .from(nightOutMembers)
      .where(
        and(
          eq(nightOutMembers.nightOutId, nightId),
          eq(nightOutMembers.userId, userId),
        ),
      )
      .for('share');
    if (member?.status !== 'joined' || !night.hostOk) {
      throw new ForbiddenException(NOT_IN);
    }
  }
  if (!night.canLog) throw new ForbiddenException('This night out is closed.');
}

/** Creates the night out when the form asked for a new one; else passes the id through. */
async function resolveNightOut(
  tx: Tx,
  userId: string,
  body: EntryBody,
): Promise<string | null> {
  if (!body.new_night_out) return body.night_out_id;
  const { id, name, location } = body.new_night_out;
  // Stable client id + do-nothing keeps a save retry idempotent: after the
  // entry write commits but the photo step fails, retrying links the same
  // night instead of creating a duplicate orphan.
  const [night] = await tx
    .insert(nightOuts)
    .values({ ...(id && { id }), userId, name, location })
    .onConflictDoNothing()
    .returning({ id: nightOuts.id });
  return night?.id ?? id ?? null;
}
