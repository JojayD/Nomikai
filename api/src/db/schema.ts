import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  type AnyPgColumn,
  pgPolicy,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { authUsers, authenticatedRole } from 'drizzle-orm/supabase';

// Row-level security is declared here so drizzle-kit keeps it, but it is no
// longer the access control that matters: the API connects as `postgres` and
// bypasses RLS entirely. Authorization lives in the guards and queries under
// src/. These policies are the backstop for anything hitting PostgREST with
// the publishable key directly.
const uid = sql`(select auth.uid())`;

export const profiles = pgTable(
  'profiles',
  {
    id: uuid().primaryKey().notNull(),
    userCode: text('user_code')
      .default(
        sql`substr(replace((gen_random_uuid())::text, '-'::text, ''::text), 1, 10)`,
      )
      .notNull(),
    username: text().notNull(),
    timezone: text().notNull(),
    ageAttestedAt: timestamp('age_attested_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    leaderboardOptIn: boolean('leaderboard_opt_in').default(true).notNull(),
    avatarUrl: text('avatar_url'),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.id],
      // drizzle-orm/supabase ships import-mode type references, so under
      // nodenext CJS this column is nominally (not structurally) distinct.
      // The runtime object is the right one; drizzle-kit needs the import so
      // it treats auth.users as external instead of generating it.
      foreignColumns: [authUsers.id as unknown as AnyPgColumn],
      name: 'profiles_id_fkey',
    }).onDelete('cascade'),
    unique('profiles_user_code_key').on(t.userCode),
    unique('profiles_username_key').on(t.username),
    check('profiles_username_check', sql`username ~ '^[a-z0-9_]{3,20}$'::text`),
    pgPolicy('authenticated read profiles', {
      for: 'select',
      to: authenticatedRole,
      using: sql`true`,
    }),
    pgPolicy('insert own profile', {
      for: 'insert',
      withCheck: sql`${uid} = id`,
    }),
    pgPolicy('update own profile', {
      for: 'update',
      using: sql`${uid} = id`,
    }),
  ],
).enableRLS();

export const drinks = pgTable(
  'drinks',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity({
      name: 'drinks_id_seq',
      startWith: 1,
      increment: 1,
      minValue: 1,
      maxValue: '9223372036854775807',
      cache: 1,
    }),
    name: text().notNull(),
    normalizedName: text('normalized_name').notNull(),
    isAlcoholic: boolean('is_alcoholic').notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    unique('drinks_normalized_name_key').on(t.normalizedName),
    pgPolicy('authenticated read drinks', {
      for: 'select',
      to: authenticatedRole,
      using: sql`true`,
    }),
  ],
).enableRLS();

export const nightOuts = pgTable(
  'night_outs',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    name: text().notNull(),
    location: text(),
    startedAt: timestamp('started_at', {
      withTimezone: true,
      mode: 'string',
    })
      .defaultNow()
      .notNull(),
    // set only when the host ends a shared night early
    endedAt: timestamp('ended_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index('night_outs_user_started_idx').using(
      'btree',
      t.userId.asc().nullsLast().op('timestamptz_ops'),
      t.startedAt.desc().nullsFirst().op('timestamptz_ops'),
    ),
    foreignKey({
      columns: [t.userId],
      foreignColumns: [profiles.id],
      name: 'night_outs_user_id_fkey',
    }).onDelete('cascade'),
    check(
      'night_outs_name_check',
      sql`(char_length(name) >= 1) AND (char_length(name) <= 80)`,
    ),
    pgPolicy('own or friends night outs select', {
      for: 'select',
      using: sql`${uid} = user_id OR public.is_friends_with(user_id)`,
    }),
    pgPolicy('own night outs insert', {
      for: 'insert',
      withCheck: sql`${uid} = user_id`,
    }),
    pgPolicy('own night outs update', {
      for: 'update',
      using: sql`${uid} = user_id`,
    }),
    pgPolicy('own night outs delete', {
      for: 'delete',
      using: sql`${uid} = user_id`,
    }),
  ],
).enableRLS();

// Shared night outs: the host is night_outs.user_id and never has a row here.
// API-only table: RLS is on with no policies.
export const nightOutMembers = pgTable(
  'night_out_members',
  {
    nightOutId: uuid('night_out_id').notNull(),
    userId: uuid('user_id').notNull(),
    status: text().default('invited').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.nightOutId, t.userId],
      name: 'night_out_members_pkey',
    }),
    index('night_out_members_user_idx').on(t.userId),
    foreignKey({
      columns: [t.nightOutId],
      foreignColumns: [nightOuts.id],
      name: 'night_out_members_night_out_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.userId],
      foreignColumns: [profiles.id],
      name: 'night_out_members_user_id_fkey',
    }).onDelete('cascade'),
    check(
      'night_out_members_status_check',
      sql`status in ('invited', 'joined', 'left', 'declined', 'removed')`,
    ),
  ],
).enableRLS();

export const entries = pgTable(
  'entries',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    drinkId: bigint('drink_id', { mode: 'number' }),
    customDrinkName: text('custom_drink_name'),
    // written by the entries_normalized_drink_name trigger; never sent by clients
    normalizedDrinkName: text('normalized_drink_name').notNull(),
    location: text(),
    photoPath: text('photo_path'),
    note: text(),
    recommended: boolean(), // legacy: replaced by rating, dropped in a follow-up
    // 1 = not recommended, 2 = meh, 3 = recommended; null = unrated
    rating: smallint(),
    loggedAt: timestamp('logged_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
    nightOutId: uuid('night_out_id'),
    // OSM id of the picked bar (bars.id). No FK: bars:load replaces those rows.
    barId: text('bar_id'),
  },
  (t) => [
    index('entries_user_drink_idx').on(t.userId, t.normalizedDrinkName),
    index('entries_user_logged_idx').using(
      'btree',
      t.userId.asc().nullsLast().op('timestamptz_ops'),
      t.loggedAt.desc().nullsFirst().op('timestamptz_ops'),
    ),
    foreignKey({
      columns: [t.drinkId],
      foreignColumns: [drinks.id],
      name: 'entries_drink_id_fkey',
    }),
    foreignKey({
      columns: [t.userId],
      foreignColumns: [profiles.id],
      name: 'entries_user_id_fkey',
    }).onDelete('cascade'),
    index('entries_night_out_idx').on(t.nightOutId),
    // who may log to a night is the API's check (assertCanLogTo)
    foreignKey({
      columns: [t.nightOutId],
      foreignColumns: [nightOuts.id],
      name: 'entries_night_out_fk',
    }).onDelete('set null'),
    check(
      'entries_check',
      sql`(drink_id IS NULL) <> (custom_drink_name IS NULL)`,
    ),
    check('entries_note_check', sql`char_length(note) <= 140`),
    check('entries_rating_check', sql`rating between 1 and 3`),
    // the bar passport names a bar by its latest location
    check(
      'entries_bar_id_check',
      sql`bar_id is null or (location is not null and char_length(bar_id) <= 40)`,
    ),
    pgPolicy('own or friends entries select', {
      for: 'select',
      using: sql`${uid} = user_id OR public.is_friends_with(user_id)`,
    }),
    pgPolicy('own entries insert', {
      for: 'insert',
      withCheck: sql`${uid} = user_id`,
    }),
    pgPolicy('own entries update', {
      for: 'update',
      using: sql`${uid} = user_id`,
    }),
    pgPolicy('own entries delete', {
      for: 'delete',
      using: sql`${uid} = user_id`,
    }),
  ],
).enableRLS();

// Private collection, accessed only through the owner-scoped API.
export const savedDrinks = pgTable(
  'saved_drinks',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    normalizedName: text('normalized_name')
      .notNull()
      .generatedAlwaysAs(
        sql`lower(regexp_replace(btrim(name), '\\s+', ' ', 'g'))`,
      ),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    unique('saved_drinks_user_name_key').on(t.userId, t.normalizedName),
    check(
      'saved_drinks_name_check',
      sql`char_length(name) between 1 and 120 and char_length(normalized_name) > 0`,
    ),
  ],
).enableRLS();

// Every named bar in the 50 states + DC, loaded from OpenStreetMap by
// scripts/load-bars.mjs. id is the OSM id (node/123). API-only: RLS on, no
// policies.
export const bars = pgTable(
  'bars',
  {
    id: text().primaryKey().notNull(),
    name: text().notNull(),
    city: text(),
    // two-letter code
    state: text().notNull(),
    address: text(),
    lat: doublePrecision().notNull(),
    lon: doublePrecision().notNull(),
    aliases: text()
      .array()
      .default(sql`'{}'`)
      .notNull(),
  },
  (t) => [index('bars_lat_lon_idx').on(t.lat, t.lon)],
).enableRLS();

// Bar menus found on the web by the menu agent (src/bars/menu-agent.ts).
// bar_id is the OSM id from the bars table. API-only: RLS on, no policies.
export const barMenus = pgTable(
  'bar_menus',
  {
    barId: text('bar_id').primaryKey().notNull(),
    status: text().default('pending').notNull(),
    sourceUrls: text('source_urls')
      .array()
      .default(sql`'{}'`)
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true, mode: 'string' }),
    // who started the lookup, for the per-member daily cap
    requestedBy: uuid('requested_by').references(() => profiles.id, {
      onDelete: 'set null',
    }),
  },
  () => [
    check(
      'bar_menus_status_check',
      sql`status in ('pending', 'ready', 'none')`,
    ),
    // a ready menu must be cited
    check(
      'bar_menus_cited_check',
      sql`status <> 'ready' or cardinality(source_urls) >= 1`,
    ),
  ],
).enableRLS();

// Each bar owns its drinks; the same drink at two bars is two rows.
export const barMenuItems = pgTable(
  'bar_menu_items',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    barId: text('bar_id')
      .notNull()
      .references(() => barMenus.barId, { onDelete: 'cascade' }),
    name: text().notNull(),
    normalizedName: text('normalized_name')
      .notNull()
      .generatedAlwaysAs(
        sql`lower(regexp_replace(btrim(name), '\\s+', ' ', 'g'))`,
      ),
    isAlcoholic: boolean('is_alcoholic').notNull(),
    category: text().notNull(),
  },
  (t) => [
    unique('bar_menu_items_bar_name_key').on(t.barId, t.normalizedName),
    check(
      'bar_menu_items_name_check',
      sql`char_length(name) between 1 and 120 and char_length(normalized_name) > 0`,
    ),
    check(
      'bar_menu_items_category_check',
      sql`category in ('beer', 'wine', 'spirit', 'cocktail', 'shot', 'non_alcoholic', 'other')`,
    ),
  ],
).enableRLS();

// F6: one reaction type, one row per (entry, user); the PK is the toggle.
export const reactions = pgTable(
  'reactions',
  {
    entryId: uuid('entry_id').notNull(),
    userId: uuid('user_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.entryId, t.userId], name: 'reactions_pkey' }),
    foreignKey({
      columns: [t.entryId],
      foreignColumns: [entries.id],
      name: 'reactions_entry_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.userId],
      foreignColumns: [profiles.id],
      name: 'reactions_user_id_fkey',
    }).onDelete('cascade'),
    // visible wherever the entry is visible
    pgPolicy('reactions on visible entries select', {
      for: 'select',
      using: sql`exists (select 1 from public.entries e where e.id = entry_id
        and (${uid} = e.user_id or public.is_friends_with(e.user_id)))`,
    }),
    pgPolicy('own reactions insert', {
      for: 'insert',
      withCheck: sql`${uid} = user_id and exists (
        select 1 from public.entries e where e.id = entry_id
        and (${uid} = e.user_id or public.is_friends_with(e.user_id)))`,
    }),
    pgPolicy('own reactions delete', {
      for: 'delete',
      using: sql`${uid} = user_id`,
    }),
  ],
).enableRLS();

// Comments on entries, visible wherever the entry is. RLS is on with no
// policies or grants: only the API (which bypasses RLS) reads or writes them.
export const comments = pgTable(
  'comments',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    entryId: uuid('entry_id').notNull(),
    userId: uuid('user_id').notNull(),
    body: text().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index('comments_entry_id_created_at_idx').on(t.entryId, t.createdAt),
    foreignKey({
      columns: [t.entryId],
      foreignColumns: [entries.id],
      name: 'comments_entry_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.userId],
      foreignColumns: [profiles.id],
      name: 'comments_user_id_fkey',
    }).onDelete('cascade'),
    check(
      'comments_body_check',
      sql`char_length(btrim(body)) between 1 and 280`,
    ),
  ],
).enableRLS();

// F10: blocking hides content both ways. The API deletes the friendship row in
// the same transaction, so feed/leaderboard/profile visibility (all friendship
// -gated) drops out without extra filters; this table's job is to stop the
// pair from re-friending.
export const blocks = pgTable(
  'blocks',
  {
    blockerId: uuid('blocker_id').notNull(),
    blockedId: uuid('blocked_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId], name: 'blocks_pkey' }),
    foreignKey({
      columns: [t.blockerId],
      foreignColumns: [profiles.id],
      name: 'blocks_blocker_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.blockedId],
      foreignColumns: [profiles.id],
      name: 'blocks_blocked_id_fkey',
    }).onDelete('cascade'),
    check('blocks_check', sql`blocker_id <> blocked_id`),
    pgPolicy('own blocks select', {
      for: 'select',
      using: sql`${uid} = blocker_id`,
    }),
    pgPolicy('own blocks insert', {
      for: 'insert',
      withCheck: sql`${uid} = blocker_id`,
    }),
    pgPolicy('own blocks delete', {
      for: 'delete',
      using: sql`${uid} = blocker_id`,
    }),
  ],
).enableRLS();

export const friendships = pgTable(
  'friendships',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    requesterId: uuid('requester_id').notNull(),
    addresseeId: uuid('addressee_id').notNull(),
    status: text().default('pending').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
    // stamped by the friendships_accept trigger
    acceptedAt: timestamp('accepted_at', {
      withTimezone: true,
      mode: 'string',
    }),
  },
  (t) => [
    // one row per pair in either direction
    uniqueIndex('friendships_pair_idx').using(
      'btree',
      sql`LEAST(requester_id, addressee_id)`,
      sql`GREATEST(requester_id, addressee_id)`,
    ),
    foreignKey({
      columns: [t.requesterId],
      foreignColumns: [profiles.id],
      name: 'friendships_requester_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.addresseeId],
      foreignColumns: [profiles.id],
      name: 'friendships_addressee_id_fkey',
    }).onDelete('cascade'),
    check('friendships_check', sql`requester_id <> addressee_id`),
    check(
      'friendships_status_check',
      sql`status = ANY (ARRAY['pending'::text, 'accepted'::text])`,
    ),
    pgPolicy('participants read', {
      for: 'select',
      using: sql`${uid} IN (requester_id, addressee_id)`,
    }),
    pgPolicy('requester sends', {
      for: 'insert',
      withCheck: sql`${uid} = requester_id AND status = 'pending' AND accepted_at IS NULL`,
    }),
    // only pending -> accepted, only by the addressee
    pgPolicy('addressee accepts', {
      for: 'update',
      using: sql`${uid} = addressee_id AND status = 'pending'`,
      withCheck: sql`${uid} = addressee_id AND status = 'accepted'`,
    }),
    // decline, cancel, and unfriend are all this delete
    pgPolicy('participants delete', {
      for: 'delete',
      using: sql`${uid} IN (requester_id, addressee_id)`,
    }),
  ],
).enableRLS();
