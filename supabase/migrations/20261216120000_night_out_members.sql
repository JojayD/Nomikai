-- Shared night outs: friends the host invited into one night.
-- The host is night_outs.user_id and never has a row here.
create table public.night_out_members (
  night_out_id uuid not null,
  user_id uuid not null,
  status text default 'invited' not null,
  created_at timestamp with time zone default now() not null,
  constraint night_out_members_pkey primary key (night_out_id, user_id),
  constraint night_out_members_status_check
    check (status in ('invited', 'joined', 'left', 'declined', 'removed')),
  constraint night_out_members_night_out_id_fkey
    foreign key (night_out_id) references public.night_outs (id) on delete cascade,
  constraint night_out_members_user_id_fkey
    foreign key (user_id) references public.profiles (id) on delete cascade
);
create index night_out_members_user_idx on public.night_out_members using btree (user_id);
-- API-only table: RLS on with no policies, and no grants for direct clients.
alter table public.night_out_members enable row level security;

-- set only when the host ends a shared night early
alter table public.night_outs add column ended_at timestamp with time zone;

-- An entry may now sit in someone else's night; the API checks membership.
-- One statement, so there is never a moment without the foreign key.
alter table public.entries
  drop constraint entries_night_out_fk,
  add constraint entries_night_out_fk
    foreign key (night_out_id) references public.night_outs (id) on delete set null;
create index entries_night_out_idx on public.entries using btree (night_out_id);

-- only served the old composite foreign key
alter table public.night_outs drop constraint night_outs_id_user_id_key;

revoke all on public.night_out_members from anon, authenticated;
