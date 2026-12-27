import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { DEV_COOKIE, banState, devCookieValue, devSession, same, setup, writeLog } from "@/lib/session";
import { randomBytes as rb, scryptSync } from "crypto";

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
    const cfg = setup();
    if (cfg) void writeLog(cfg.db as any, "dev_login", username.toLowerCase(), `IP ${ip || "-"}`);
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
    const nowIso = new Date().toISOString();
    await db.from("rooms").update({ closed_at: nowIso, closed_by: "developer", channel_key: newKey() }).eq("code", code);
    await db.from("room_members").update({ status: "closed", left_at: nowIso }).eq("room_code", code).in("status", ["accepted", "pending"]);
    // v6: close any open history visits in this room (best-effort).
    await db.from("room_visits").update({ left_at: nowIso }).eq("room_code", code).is("left_at", null);
  }

  if (body.action === "closeRoom") {
    const code = String(body.code || "").toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(code)) return fail("Kode ruang tidak valid.");
    await closeRoom(code);
    void writeLog(db as any, "room_closed", null, `Ruang ${code} ditutup developer`);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "closeAllRooms") {
    const { data } = await db.from("rooms").select("code").is("closed_at", null);
    for (const room of data || []) await closeRoom(room.code);
    void writeLog(db as any, "room_closed_all", null, `${(data || []).length} ruang ditutup sekaligus`);
    return NextResponse.json({ ok: true, closed: (data || []).length });
  }

  // ---- Ban management -------------------------------------------------
  // duration: "permanent" | "30d" | "3d" | "1d" | "1h" | "custom"
  // custom: { amount: number, unit: "minutes"|"hours"|"days" }
  if (body.action === "ban" || body.action === "unban") {
    const target = String(body.target || "").toLowerCase().trim();
    if (!/^[a-z0-9_.]{3,24}$/.test(target)) return fail("Username target tidak valid.");
    const reason = String(body.reason || "").slice(0, 200);
    if (body.action === "unban") {
      const { error } = await db.from("app_users").update({
        banned_until: null, banned_permanent: false, ban_reason: null, banned_at: null
      }).eq("username_key", target);
      if (error) return fail("Gagal membuka ban. Sudah jalankan setup.sql.sql?", 500);
      void writeLog(db as any, "unban", target, reason || "Ban dibuka developer");
      return NextResponse.json({ ok: true });
    }
    const now = new Date();
    let until: string | null = null;
    let permanent = false;
    let label = "";
    switch (String(body.duration || "permanent")) {
      case "permanent": permanent = true; label = "Permanen"; break;
      case "30d": until = new Date(now.getTime() + 30 * 86_400_000).toISOString(); label = "30 hari"; break;
      case "3d": until = new Date(now.getTime() + 3 * 86_400_000).toISOString(); label = "3 hari"; break;
      case "1d": until = new Date(now.getTime() + 86_400_000).toISOString(); label = "1 hari"; break;
      case "1h": until = new Date(now.getTime() + 3_600_000).toISOString(); label = "1 jam"; break;
      case "custom": {
        const amount = Math.max(1, Math.min(10000, Math.floor(Number(body.custom?.amount) || 1)));
        const unit = String(body.custom?.unit || "hours");
        const mult = unit === "minutes" ? 60_000 : unit === "days" ? 86_400_000 : 3_600_000;
        until = new Date(now.getTime() + amount * mult).toISOString();
        label = `${amount} ${unit === "minutes" ? "menit" : unit === "days" ? "hari" : "jam"}`;
        break;
      }
      default: return fail("Durasi ban tidak dikenal.");
    }
    const { error } = await db.from("app_users").update({
      banned_until: until, banned_permanent: permanent,
      ban_reason: reason || null, banned_at: now.toISOString()
    }).eq("username_key", target);
    if (error) return fail("Gagal membanned. Sudah jalankan setup.sql.sql?", 500);
    // Kick them out of any room right now + cut the signaling channel.
    await db.from("room_members").update({ status: "kicked" }).eq("username_key", target).eq("status", "accepted");
    const { data: theirRooms } = await db.from("rooms").select("code").eq("owner", target).is("closed_at", null);
    for (const r of theirRooms || []) {
      await db.from("rooms").update({ channel_key: newKey() }).eq("code", r.code);
    }
    void writeLog(db as any, "ban", target, `Ban ${label}${reason ? ` · ${reason}` : ""}`);
    return NextResponse.json({ ok: true, label });
  }

  // ---- Silent join with the developer account -------------------------
  // Ensures the developer's own user account exists, logs it in (sets the
  // normal session cookie), and joins the room as a silent observer.
  // The developer panel stays on the same page — no navigation to "/".
  if (body.action === "silentJoin") {
    const code = String(body.code || "").toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(code)) return fail("Kode ruang tidak valid.");
    const devUser = (process.env.DEVELOPER_USERNAME || "developer").toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 24) || "developer";
    const { data: room } = await db.from("rooms").select("code, closed_at").eq("code", code).maybeSingle();
    if (!room) return fail("Ruang tidak ditemukan.", 404);
    if (room.closed_at) return fail("Ruang ini telah ditutup.", 403);

    const { data: existing } = await db.from("app_users").select("username_key").eq("username_key", devUser).maybeSingle();
    if (!existing) {
      const salt = rb(16).toString("hex");
      const { error } = await db.from("app_users").insert({
        username: devUser, username_key: devUser, avatar: "",
        password_hash: `${salt}:${scryptSync(rb(32).toString("hex"), salt, 64).toString("hex")}`,
        consented_at: new Date().toISOString()
      });
      if (error) return fail("Akun developer gagal dibuat. Sudah jalankan setup.sql?", 500);
    }
    await db.from("room_members").upsert({
      room_code: code, username_key: devUser, username: devUser, avatar: "",
      status: "accepted", is_silent: true, last_seen: new Date().toISOString()
    });
    void writeLog(db as any, "silent_join", devUser, `Join senyap ke ruang ${code}`);
    const { COOKIE, sign } = await import("@/lib/session");
    const payload = Buffer.from(JSON.stringify({ u: devUser, exp: Date.now() + MAX_AGE * 1000 })).toString("base64url");
    const response = NextResponse.json({ ok: true, code, username: devUser });
    response.cookies.set(COOKIE, `${payload}.${sign(payload, config!.secret)}`, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: MAX_AGE, path: "/"
    });
    return response;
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

  // Users: extended columns first (setup.sql), basic columns as fallback.
  let users: any[] = [];
  const extended = await db.from("app_users")
    .select("username, username_key, avatar, created_at, ip_address, device, last_seen_at, last_lat, last_lon, last_accuracy, last_fix_at, banned_until, banned_permanent, ban_reason, banned_at")
    .order("created_at", { ascending: false });
  if (!extended.error) users = extended.data || [];
  else {
    const basic = await db.from("app_users").select("username, username_key, avatar, created_at, banned_until, banned_permanent, ban_reason, banned_at").order("created_at", { ascending: false });
    users = basic.data || [];
  }

  // Live presence (may not exist until setup.sql is run).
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
      mapsUrl: lat != null && lon != null ? `https://www.google.com/maps?q=${lat},${lon}` : null,
      ban: banState(u)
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

  const { data: logs } = await db.from("dev_logs").select("*").order("created_at", { ascending: false }).limit(150);

  return NextResponse.json({
    ok: true,
    stats: {
      totalUsers: userList.length,
      onlineUsers: userList.filter(u => u.online).length,
      bannedUsers: userList.filter(u => u.ban.banned).length,
      activeRooms: roomList.filter(r => r.active).length,
      totalRooms: roomList.length
    },
    users: userList,
    rooms: roomList,
    logs: logs || [],
    presenceReady: presence.size > 0 || !pres.error
  });
}
