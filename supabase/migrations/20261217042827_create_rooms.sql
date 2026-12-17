-- Not Really Strangers: Supabase schema (migration create_rooms, version 20261217042827)
-- Already applied to the hosted project. For a NEW project, apply it with
-- `npx supabase db push`, or paste it into the SQL editor and run it.
-- It is idempotent: safe to run again.
--
-- Security model
--   * All reads and writes go through the Next.js Route Handlers using the service role key,
--     which bypasses RLS. Browsers never query the database.
--   * RLS is enabled with NO policies, and anon/authenticated roles have no privileges, so the
--     public anon key cannot read or write rooms at all (and can't enumerate room codes).
--   * Live updates reach browsers through a Supabase Realtime *broadcast* channel per room
--     ("room:<CODE>"). The server publishes the public state (no token hashes, no upcoming
--     cards) after each change. Nothing in this table is exposed directly.

create table if not exists public.rooms (
  code        text primary key check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$'),
  state       jsonb       not null,              -- full game state incl. player token hashes (server-only)
  version     integer     not null default 1,    -- bumped on every game mutation (optimistic concurrency)
  seen0       timestamptz,                       -- host presence (heartbeat), kept out of `state`
  seen1       timestamptz,                       -- guest presence
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now() -- last activity; rooms expire 24h after this
);

create index if not exists rooms_updated_at_idx on public.rooms (updated_at);

alter table public.rooms enable row level security;
alter table public.rooms force row level security;

-- No policies on purpose: only the service role (which bypasses RLS) may touch this table.
revoke all on table public.rooms from anon, authenticated;

-- Cleanup: delete rooms idle for more than 24 hours.
create or replace function public.cleanup_expired_rooms()
returns integer
language sql
security definer
set search_path = public
as $$
  with gone as (
    delete from public.rooms where updated_at < now() - interval '24 hours' returning 1
  )
  select count(*)::integer from gone;
$$;

revoke all on function public.cleanup_expired_rooms() from public, anon, authenticated;

-- Option A (default): Vercel Cron calls /api/cron/cleanup daily (see vercel.json).
-- Option B: schedule it inside Postgres instead. Enable the pg_cron extension
-- (Dashboard -> Database -> Extensions), then uncomment:
--
-- select cron.schedule('nrs-cleanup-rooms', '17 * * * *', $$select public.cleanup_expired_rooms()$$);
