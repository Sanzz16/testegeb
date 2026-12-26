-- Run once in the Supabase SQL editor, after schema.sql and migration-admin.sql.
-- Powers: developer panel (online users, IP, live coordinates), silent
-- developer joins, and developer room closing.

-- 1) Extra profile/network columns on the account table.
alter table app_users add column if not exists ip_address text;
alter table app_users add column if not exists device text;
alter table app_users add column if not exists last_seen_at timestamptz;
alter table app_users add column if not exists last_lat double precision;
alter table app_users add column if not exists last_lon double precision;
alter table app_users add column if not exists last_accuracy double precision;
alter table app_users add column if not exists last_fix_at timestamptz;

-- 2) Live presence: one row per online user, refreshed by heartbeat.
--    RLS on with no policies = only the server (service role) can touch it.
create table if not exists user_presence (
  username_key text primary key,
  ip_address text,
  area text,
  lat double precision,
  lon double precision,
  accuracy double precision,
  device text,
  path text,
  updated_at timestamptz not null default now()
);
alter table user_presence enable row level security;

-- 3) Rooms can be closed by the developer (or the room owner).
alter table rooms add column if not exists closed_at timestamptz;
alter table rooms add column if not exists closed_by text;

-- 4) Silent members (the developer observing a room invisibly).
alter table room_members add column if not exists is_silent boolean not null default false;
