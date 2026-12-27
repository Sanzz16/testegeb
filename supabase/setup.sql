-- ============================================================
--  SANZXmzz VIDEO ROOMS — SETUP DATABASE (SATU FILE SAJA)
--  Jalankan SEKALI di Supabase SQL Editor (project baru ATAU
--  project lama yang sudah pernah jalan versi sebelumnya —
--  file ini aman dijalankan ulang, tidak akan menghapus data).
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- 1) Tabel chat (pesan tersimpan di server, sama untuk semua)
-- ------------------------------------------------------------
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
-- Chat hanya lewat server: browser tidak boleh akses langsung.
drop policy if exists "anon read room messages" on room_messages;
drop policy if exists "anon insert room messages" on room_messages;
-- Push pesan baru ke semua peserta secara real-time.
-- (Aman dijalankan ulang: hanya ditambah bila belum terdaftar.)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'room_messages'
  ) then
    alter publication supabase_realtime add table room_messages;
  end if;
end $$;

-- ------------------------------------------------------------
-- 2) Akun user (password hanya hash; RLS tanpa policy =
--    hanya server/service-role yang bisa baca-tulis)
-- ------------------------------------------------------------
create table if not exists app_users (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  username_key text not null unique,
  password_hash text not null,
  avatar text not null,
  consented_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table app_users enable row level security;
-- Kolom profil/jaringan (panel developer: IP, perangkat, GPS)
alter table app_users add column if not exists ip_address text;
alter table app_users add column if not exists device text;
alter table app_users add column if not exists last_seen_at timestamptz;
alter table app_users add column if not exists last_lat double precision;
alter table app_users add column if not exists last_lon double precision;
alter table app_users add column if not exists last_accuracy double precision;
alter table app_users add column if not exists last_fix_at timestamptz;
-- Kolom ban akun (permanen / berdurasi / custom)
alter table app_users add column if not exists banned_until timestamptz;
alter table app_users add column if not exists banned_permanent boolean not null default false;
alter table app_users add column if not exists ban_reason text;
alter table app_users add column if not exists banned_at timestamptz;

-- ------------------------------------------------------------
-- 3) Presence live (user online, IP, area, GPS real-time)
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- 4) Ruang + anggota
-- ------------------------------------------------------------
create table if not exists rooms (
  code text primary key,
  owner text not null,
  channel_key text not null,
  require_approval boolean not null default true,
  private_mode boolean not null default false,
  created_at timestamptz not null default now()
);
alter table rooms add column if not exists closed_at timestamptz;
alter table rooms add column if not exists closed_by text;
alter table rooms enable row level security;

create table if not exists room_members (
  room_code text not null references rooms(code) on delete cascade,
  username_key text not null,
  username text not null,
  avatar text not null default '',
  status text not null,
  last_seen timestamptz not null default now(),
  primary key (room_code, username_key)
);
alter table room_members enable row level security;
-- Anggota senyap (developer menonton tanpa terlihat)
alter table room_members add column if not exists is_silent boolean not null default false;
-- Sesi riwayat: kapan masuk & keluar ruang
alter table room_members add column if not exists joined_at timestamptz;
alter table room_members add column if not exists left_at timestamptz;
update room_members set joined_at = last_seen where joined_at is null;

-- ------------------------------------------------------------
-- 5) Log aktivitas developer (halaman Log di panel)
-- ------------------------------------------------------------
create table if not exists dev_logs (
  id uuid primary key default gen_random_uuid(),
  kind text not null,          -- register | login | ban | unban | room_closed | room_closed_all | dev_login | ai_edit | silent_join
  username_key text,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists dev_logs_created_idx on dev_logs (created_at desc);
alter table dev_logs enable row level security;

-- ------------------------------------------------------------
-- 6) Riwayat kunjungan ruang per user (panel "Riwayat ruang saya")
--    Watch senyap developer TIDAK pernah tercatat di sini.
-- ------------------------------------------------------------
create table if not exists room_visits (
  id uuid primary key default gen_random_uuid(),
  room_code text not null,
  owner_key text not null default '',
  username_key text not null,
  username text not null default '',
  avatar text not null default '',
  joined_at timestamptz not null,
  left_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists room_visits_user_idx on room_visits (username_key, joined_at desc);
create index if not exists room_visits_room_idx on room_visits (room_code, joined_at desc);
alter table room_visits enable row level security;
