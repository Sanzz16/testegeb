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
