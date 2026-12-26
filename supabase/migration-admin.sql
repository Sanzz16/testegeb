-- Run once, after schema.sql (needs room_messages and app_users).
create table if not exists rooms (
  code text primary key,
  owner text not null,
  channel_key text not null,
  require_approval boolean not null default true,
  private_mode boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists room_members (
  room_code text not null references rooms(code) on delete cascade,
  username_key text not null,
  username text not null,
  avatar text not null default '',
  status text not null,
  last_seen timestamptz not null default now(),
  primary key (room_code, username_key)
);
alter table rooms enable row level security;
alter table room_members enable row level security;

-- Chat now goes through the server only, so remove direct browser access.
drop policy if exists "anon read room messages" on room_messages;
drop policy if exists "anon insert room messages" on room_messages;


-- Presence and consented registration metadata for the developer dashboard.
alter table app_users add column if not exists data_visibility_consent boolean not null default false;
alter table app_users add column if not exists registration_ip text;
alter table app_users add column if not exists registration_location text;
alter table app_users add column if not exists last_seen timestamptz;
create index if not exists app_users_last_seen_idx on app_users (last_seen);
create index if not exists room_members_last_seen_idx on room_members (room_code, status, last_seen);
