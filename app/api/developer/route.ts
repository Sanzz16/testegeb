import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { DEV_COOKIE, devCookieValue, devSession, same, setup } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_AGE = 60 * 60 * 24 * 7; // developer session: 7 days
const ONLINE_MS = 45_000; // presence older than this = offline
const ACTIVE_MS = 20_000; // room member counts as present within this window
const newKey = () => randomBytes(24).toString("hex");
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

function devConfigured() {
  return !!(process.env.DEVELOPER_USERNAME && process.env.DEVELOPER_PASSWORD && process.env.SESSION_SECRET);
}

function isDev(request: NextRequest): boolean {
  const secret = process.env.SESSION_SECRET;
  return !!secret && devSession(request, secret);
}

// Best-effort brute-force brake for the developer login (per server instance).
const attempts = new Map<string, { count: number; reset: number }>();
function limited(ip: string) {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.reset < now) { attempts.set(ip, { count: 1, reset: now + 10 * 60_000 }); return false; }
  return ++entry.count > 10;
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body) return fail("Permintaan tidak valid.");

  if (body.action === "login") {
    if (!devConfigured()) return fail("Developer belum dikonfigurasi. Isi DEVELOPER_USERNAME dan DEVELOPER_PASSWORD di environment server, lalu redeploy.", 503);
    const ip = (request.headers.get("x-forwarded-for")?.split(",")[0] || request.headers.get("x-real-ip") || "").trim();
    if (limited(ip)) return fail("Terlalu banyak percobaan login. Coba lagi 10 menit lagi.", 429);
    const username = String(body.username || "");
    const password = String(body.password || "");
    const userOk = same(Buffer.from(username), Buffer.from(process.env.DEVELOPER_USERNAME!));
    const passOk = same(Buffer.from(password), Buffer.from(process.env.DEVELOPER_PASSWORD!));
    if (!userOk || !passOk) return fail("Username atau password developer salah.", 401);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(DEV_COOKIE, devCookieValue(process.env.SESSION_SECRET!, MAX_AGE), {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: MAX_AGE, path: "/"
    });
    return response;
  }

  // Everything below needs a valid developer session.
  if (!isDev(request)) return fail("Sesi developer tidak valid. Login dulu di halaman developer.", 401);
  const config = setup();
  if (!config) return fail("Server belum dikonfigurasi (SUPABASE_SERVICE_ROLE_KEY / SESSION_SECRET).", 503);
  const db = config.db;

  async function closeRoom(code: string) {
    await db.from("rooms").update({ closed_at: new Date().toISOString(), closed_by: "developer", channel_key: newKey() }).eq("code", code);
    await db.from("room_members").update({ status: "closed" }).eq("room_code", code).in("status", ["accepted", "pending"]);
  }

  if (body.action === "closeRoom") {
    const code = String(body.code || "").toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(code)) return fail("Kode ruang tidak valid.");
    await closeRoom(code);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "closeAllRooms") {
    const { data } = await db.from("rooms").select("code").is("closed_at", null);
    for (const room of data || []) await closeRoom(room.code);
    return NextResponse.json({ ok: true, closed: (data || []).length });
  }

  return fail("Permintaan tidak dikenal.");
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(DEV_COOKIE);
  return response;
}

/**
 * GET = the whole developer panel payload.
 * Registered users (avatar + username only — passwords are hashes and are
 * never selected here), who is online right now (presence heartbeat),
 * IP/device/area/live coordinates, and every room with its members.
 */
export async function GET(request: NextRequest) {
  if (!isDev(request)) return fail("Sesi developer tidak valid. Login dulu di halaman developer.", 401);
  const config = setup();
  if (!config) return fail("Server belum dikonfigurasi (SUPABASE_SERVICE_ROLE_KEY / SESSION_SECRET).", 503);
  const db = config.db;
  const now = Date.now();

  // Users: extended columns first (migration-v4), basic columns as fallback.
  let users: any[] = [];
  const extended = await db.from("app_users")
    .select("username, username_key, avatar, created_at, ip_address, device, last_seen_at, last_lat, last_lon, last_accuracy, last_fix_at")
    .order("created_at", { ascending: false });
  if (!extended.error) users = extended.data || [];
  else {
    const basic = await db.from("app_users").select("username, username_key, avatar, created_at").order("created_at", { ascending: false });
    users = basic.data || [];
  }

  // Live presence (may not exist until migration-v4 is run).
  const presence = new Map<string, any>();
  const pres = await db.from("user_presence").select("*");
  if (!pres.error) for (const row of pres.data || []) presence.set(row.username_key, row);

  const userList = users.map(u => {
    const p = presence.get(u.username_key);
    const lastSeen = p?.updated_at || u.last_seen_at || null;
    const online = !!lastSeen && now - new Date(lastSeen).getTime() < ONLINE_MS;
    const lat = p?.lat ?? u.last_lat ?? null;
    const lon = p?.lon ?? u.last_lon ?? null;
    return {
      username: u.username,
      avatar: u.avatar || "",
      createdAt: u.created_at,
      online,
      ip: p?.ip_address || u.ip_address || "",
      device: p?.device || u.device || "",
      area: p?.area || "",
      path: p?.path || "",
      lat, lon,
      accuracy: p?.accuracy ?? u.last_accuracy ?? null,
      lastSeen,
      mapsUrl: lat != null && lon != null ? `https://www.google.com/maps?q=${lat},${lon}` : null
    };
  });

  // Rooms + members.
  const [{ data: rooms }, { data: members }] = await Promise.all([
    db.from("rooms").select("*").order("created_at", { ascending: false }),
    db.from("room_members").select("*").order("last_seen", { ascending: false })
  ]);
  const byRoom = new Map<string, any[]>();
  for (const m of members || []) {
    if (!byRoom.has(m.room_code)) byRoom.set(m.room_code, []);
    byRoom.get(m.room_code)!.push(m);
  }
  const activeSince = now - ACTIVE_MS;
  const roomList = (rooms || []).map(r => {
    const list = (byRoom.get(r.code) || []).map(m => ({
      username: m.username,
      usernameKey: m.username_key,
      avatar: m.avatar || "",
      status: m.status,
      silent: !!m.is_silent,
      lastSeen: m.last_seen,
      active: new Date(m.last_seen).getTime() >= activeSince && m.status === "accepted"
    }));
    const activeMembers = list.filter(m => m.active).length;
    return {
      code: r.code,
      owner: r.owner,
      createdAt: r.created_at,
      requireApproval: !!r.require_approval,
      privateMode: !!r.private_mode,
      closedAt: r.closed_at || null,
      closedBy: r.closed_by || null,
      active: !r.closed_at && activeMembers > 0,
      memberCount: list.filter(m => m.status === "accepted").length,
      activeMembers,
      members: list
    };
  }).sort((a, b) => Number(b.active) - Number(a.active));

  return NextResponse.json({
    ok: true,
    stats: {
      totalUsers: userList.length,
      onlineUsers: userList.filter(u => u.online).length,
      activeRooms: roomList.filter(r => r.active).length,
      totalRooms: roomList.length
    },
    users: userList,
    rooms: roomList,
    presenceReady: presence.size > 0 || !pres.error
  });
}
