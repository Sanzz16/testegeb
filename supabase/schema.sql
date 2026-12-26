-- Run this once in your Supabase project's SQL editor.
-- It replaces the old "chat only lives in the browser tab" behavior:
-- messages are now stored in this table, so both guests see the same
-- history (including after a refresh or late join), not just whoever
-- happened to have the tab open at that moment.

create extension if not exists pgcrypto;

create table if not exists room_messages (
  id uuid primary key default gen_random_uuid(),
  room_code text not null,
  sender_id text not null,
  name text not null default 'Guest',
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists room_messages_room_code_idx
  on room_messages (room_code, created_at);

alter table room_messages enable row level security;

-- This starter has no accounts: the room code itself is the only
-- "access control". Anyone who knows the code can read/write its
-- messages. Tighten this before real production use (see README).
drop policy if exists "anon read room messages" on room_messages;
create policy "anon read room messages"
  on room_messages for select
  to anon
  using (true);

drop policy if exists "anon insert room messages" on room_messages;
create policy "anon insert room messages"
  on room_messages for insert
  to anon
  with check (true);

-- Required so new rows are pushed to both guests in real time.
alter publication supabase_realtime add table room_messages;

-- Optional housekeeping: delete messages older than 7 days.
-- Needs the pg_cron extension enabled on your project.
-- select cron.schedule(
--   'purge-room-messages',
--   '0 * * * *',
--   $$ delete from room_messages where created_at < now() - interval '7 days' $$
-- );


-- Accounts. RLS is on with no policies, so only the server (service role key) can read or write.
create table if not exists app_users (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  username_key text not null unique,
  password_hash text not null,
  avatar text not null,
  consented_at timestamptz not null,
  data_visibility_consent boolean not null default false,
  registration_ip text,
  registration_location text,
  last_seen timestamptz,
  created_at timestamptz not null default now()
);
alter table app_users enable row level security;
