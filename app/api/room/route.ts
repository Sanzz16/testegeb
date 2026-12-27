import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { banMessage, banState, devSession, setup, sessionUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIVE_MS = 20_000; // a member counts as present if they polled within this window
const newKey = () => randomBytes(24).toString("hex");
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const activeSince = () => new Date(Date.now() - ACTIVE_MS).toISOString();

async function context(request: NextRequest, code: string) {
  const config = setup();
  if (!config) return { error: fail("Server belum dikonfigurasi (SUPABASE_SERVICE_ROLE_KEY / SESSION_SECRET).", 503) };
  const me = sessionUser(request, config.secret);
  if (!me) return { error: fail("Sesi habis. Masuk lagi.", 401) };
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return { error: fail("Kode ruang tidak valid.") };
  const { data: room, error } = await config.db.from("rooms").select("*").eq("code", code).maybeSingle();
  if (error) return { error: fail("Database belum siap. Jalankan supabase/setup.sql.", 500) };
  const isDev = devSession(request, config.secret);
  let ban: ReturnType<typeof banState> | null = null;
  if (!isDev) {
    const { data: account } = await config.db.from("app_users").select("banned_until, banned_permanent, ban_reason").eq("username_key", me).maybeSingle();
    ban = account ? banState(account) : null;
  }
  return { db: config.db, me, room, code, isDev, ban };
}

// The room has one seat besides the admin.
async function seatTaken(db: any, code: string, owner: string, me: string) {
  const { data } = await db.from("room_members").select("username_key, is_silent")
    .eq("room_code", code).eq("status", "accepted").gte("last_seen", activeSince())
    .neq("username_key", owner).neq("username_key", me).limit(5);
  return (data || []).some((row: any) => !row.is_silent);
}


// ---- Visit history (v6) -------------------------------------------------
// A visit row is opened when a member becomes "accepted" and closed when
// they leave / are kicked / the room closes. Silent developer watches are
// never recorded. Best-effort: failures never block the call itself.
async function openVisit(db: any, code: string, owner: string, me: string, username: string, avatar: string, nowIso: string) {
  const { data } = await db.from("room_visits")
    .select("id").eq("room_code", code).eq("username_key", me).is("left_at", null)
    .order("joined_at", { ascending: false }).limit(1);
  if (data && data.length) return; // already open (rejoin without leaving)
  await db.from("room_visits").insert({
    room_code: code, owner_key: owner, username_key: me,
    username, avatar, joined_at: nowIso
  });
}

async function closeVisit(db: any, code: string, me: string, nowIso: string) {
  await db.from("room_visits").update({ left_at: nowIso })
    .eq("room_code", code).eq("username_key", me).is("left_at", null);
}

async function closeRoomVisits(db: any, code: string, nowIso: string) {
  await db.from("room_visits").update({ left_at: nowIso })
    .eq("room_code", code).is("left_at", null);
}

export async function GET(request: NextRequest) {
  // v6: "Riwayat ruang saya" on the home page — own past visits with the
  // other participants of each visit. Silent watches are never recorded,
  // so they never appear here either.
  if (request.nextUrl.searchParams.get("action") === "history") {
    const config = setup();
    if (!config) return fail("Server belum dikonfigurasi (SUPABASE_SERVICE_ROLE_KEY / SESSION_SECRET).", 503);
    const me = sessionUser(request, config.secret);
    if (!me) return fail("Sesi habis. Masuk lagi.", 401);
    const db = config.db;
    const { data: mine, error } = await db.from("room_visits").select("*")
      .eq("username_key", me).order("joined_at", { ascending: false }).limit(20);
    if (error || !mine) return NextResponse.json({ ok: true, visits: [], historyReady: false });
    const enriched = await Promise.all(mine.map(async (v: any) => {
      const { data: others } = await db.from("room_visits").select("username_key, username, avatar")
        .eq("room_code", v.room_code).neq("username_key", me)
        .gte("joined_at", v.joined_at)
        .lte("joined_at", v.left_at || new Date().toISOString())
        .order("joined_at", { ascending: true }).limit(5);
      const seen = new Set<string>();
      const participants = (others || []).filter((o: any) => {
        if (seen.has(o.username_key)) return false;
        seen.add(o.username_key);
        return true;
      }).map((o: any) => ({ username: o.username || o.username_key, avatar: o.avatar || "", isOwner: o.username_key === v.owner_key }));
      return {
        id: v.id, code: v.room_code, owner: v.owner_key,
        joinedAt: v.joined_at, leftAt: v.left_at || null,
        durationSec: v.left_at ? Math.max(0, Math.round((new Date(v.left_at).getTime() - new Date(v.joined_at).getTime()) / 1000)) : null,
        participants
      };
    }));
    return NextResponse.json({ ok: true, visits: enriched, historyReady: true });
  }

  const ctx = await context(request, request.nextUrl.searchParams.get("code") || "");
  if (ctx.error) return ctx.error;
  const { db, me, room, code, isDev, ban } = ctx;
  if (ban?.banned) return NextResponse.json({ status: "banned", error: banMessage(ban) });
  if (!room) return fail("Ruang tidak ditemukan.", 404);
  // A room closed by the developer (or its owner) is over for everyone.
  if (room.closed_at) return NextResponse.json({ status: "closed" });

  const { data: mine } = await db!.from("room_members").select("status, last_seen, is_silent").eq("room_code", code).eq("username_key", me).maybeSingle();
  if (!mine) return NextResponse.json({ status: "left" });
  const isAdmin = room.owner === me;

  // Someone who dropped off and comes back after the seat was given away loses it.
  if (mine.status === "accepted" && !mine.is_silent && !isAdmin && mine.last_seen < activeSince() && await seatTaken(db, code, room.owner, me!)) {
    await db!.from("room_members").update({ status: "left" }).eq("room_code", code).eq("username_key", me);
    return NextResponse.json({ status: "left" });
  }
  await db!.from("room_members").update({ last_seen: new Date().toISOString() }).eq("room_code", code).eq("username_key", me);
  if (mine.status !== "accepted") return NextResponse.json({ status: mine.status });

  const [{ data: people }, { data: rows }] = await Promise.all([
    db!.from("room_members").select("username_key, username, avatar, status, last_seen").eq("room_code", code),
    db!.from("room_messages").select("id, sender_id, name, body, created_at").eq("room_code", code).order("created_at", { ascending: false }).limit(100)
  ]);
  const avatars = new Map((people || []).map(p => [p.username_key, p.avatar]));
  return NextResponse.json({
    status: "accepted",
    isAdmin,
    isSilent: !!mine.is_silent || !!isDev,
    owner: room.owner,
    me,
    channelKey: room.channel_key,
    requireApproval: room.require_approval,
    privateMode: room.private_mode,
    pending: isAdmin
      ? (people || []).filter(p => p.status === "pending" && p.last_seen >= activeSince()).map(p => ({ userId: p.username_key, username: p.username, avatar: p.avatar }))
      : [],
    avatars: Object.fromEntries(avatars),
    messages: (rows || []).reverse()
  });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body) return fail("Permintaan tidak valid.");
  const ctx = await context(request, String(body.code || ""));
  if (ctx.error) return ctx.error;
  const { db, me, room, code, isDev, ban } = ctx;
  if (ban?.banned && body.action !== "leave") return fail(banMessage(ban), 403);
  const ok = (extra: object = {}) => NextResponse.json({ ok: true, ...extra });
  const setMember = (target: string, values: object) => db!.from("room_members").update(values).eq("room_code", code).eq("username_key", target);

  if (body.action === "create" || body.action === "join") {
    if (body.action === "create" && room) return fail("Kode sudah dipakai, coba buat lagi.", 409);
    if (body.action === "join" && !room) return fail("Ruang tidak ditemukan. Cek kodenya.", 404);
    if (room?.closed_at) return fail("Ruang ini telah ditutup.", 403);
    // Silent observer join is DEVELOPER-ONLY (v6): a normal user session
    // can never join silently, even if the client asks for it. The panel's
    // silentJoin endpoint + this dev-session check are the only way in.
    const silentJoin = !!body.silent && !!isDev;
    const { data: account } = await db!.from("app_users").select("username").eq("username_key", me).maybeSingle();
    if (!account) return fail("Akun tidak ditemukan.", 401);

    let status = "accepted";
    if (body.action === "create") {
      const { error } = await db!.from("rooms").insert({ code, owner: me, channel_key: newKey() });
      if (error) return fail("Ruang gagal dibuat.", 500);
    } else if (room.owner !== me && !silentJoin) {
      const { data: before } = await db!.from("room_members").select("status").eq("room_code", code).eq("username_key", me).maybeSingle();
      // Kicked people always need approval to come back, even if approval is off.
      const needsApproval = room.require_approval || String(before?.status).startsWith("kicked");
      if (before?.status !== "accepted" && needsApproval) status = "pending";
      else if (await seatTaken(db, code, room.owner, me!)) return fail("Ruang sudah penuh (maksimal 2 peserta).", 409);
    }

    const avatar = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(String(body.avatar || "")) && String(body.avatar || "").length < 30_000 ? String(body.avatar) : "";
    const nowIso = new Date().toISOString();
    // Re-joining after a previous visit: close the stale member session
    // snapshot first so history stays one-row-per-stay.
    if (!silentJoin) {
      const { data: prev } = await db!.from("room_members").select("status, joined_at").eq("room_code", code).eq("username_key", me).maybeSingle();
      if (prev?.joined_at && ["left", "kicked", "kicked_silent", "declined", "closed"].includes(prev.status)) {
        await closeVisit(db, code, me!, prev.status === "left" ? nowIso : nowIso);
      }
    }
    const { error } = await db!.from("room_members").upsert({
      room_code: code, username_key: me, username: account.username,
      avatar, status, is_silent: silentJoin, last_seen: nowIso,
      joined_at: status === "accepted" && !silentJoin ? nowIso : undefined,
      left_at: null
    });
    if (error) return fail("Gagal masuk ruang.", 500);
    // History: open a visit only for real accepted stays (never silent,
    // never pending). Owner of a created room counts too.
    if (status === "accepted" && !silentJoin) {
      await openVisit(db, code, room?.owner || me!, me!, account.username, avatar, nowIso);
    }
    return ok({ status });
  }

  if (!room) return fail("Ruang tidak ditemukan.", 404);
  if (body.action === "leave") {
    await setMember(me!, { status: "left", left_at: new Date().toISOString() }).in("status", ["accepted", "pending"]);
    await closeVisit(db, code, me!, new Date().toISOString());
    return ok();
  }

  const { data: mine } = await db!.from("room_members").select("status").eq("room_code", code).eq("username_key", me).maybeSingle();
  if (mine?.status !== "accepted") return fail("Kamu tidak ada di ruang ini.", 403);

  if (room.closed_at) return fail("Ruang ini telah ditutup.", 403);
  if (body.action === "message") {
    const text = String(body.text || "").trim().slice(0, 2000);
    if (!text) return fail("Pesan kosong.");
    const { error } = await db!.from("room_messages").insert({ room_code: code, sender_id: me, name: String(body.name || me).slice(0, 40), body: text });
    return error ? fail("Pesan gagal dikirim.", 500) : ok();
  }

  // Everything below is admin only.
  if (room.owner !== me) return fail("Hanya admin ruang yang bisa melakukan ini.", 403);
  const target = String(body.target || "");

  if (body.action === "respond") {
    if (body.accept && await seatTaken(db, code, room.owner, target)) return fail("Ruang masih penuh.", 409);
    const nowIso = new Date().toISOString();
    await setMember(target, body.accept
      ? { status: "accepted", last_seen: nowIso, joined_at: nowIso, left_at: null }
      : { status: "declined", last_seen: nowIso }).eq("status", "pending");
    if (body.accept) {
      const { data: guest } = await db!.from("room_members").select("username, avatar").eq("room_code", code).eq("username_key", target).maybeSingle();
      await openVisit(db, code, room.owner, target, guest?.username || target, guest?.avatar || "", nowIso);
    }
    return ok();
  }
  if (body.action === "kick") {
    if (target === me) return fail("Admin tidak bisa kick diri sendiri.");
    await setMember(target, { status: body.silent ? "kicked_silent" : "kicked", left_at: new Date().toISOString() });
    await closeVisit(db, code, target, new Date().toISOString());
    // New signaling channel: the removed person never learns it, so they are cut off.
    await db!.from("rooms").update({ channel_key: newKey() }).eq("code", code);
    return ok();
  }
  if (body.action === "settings") {
    const values: Record<string, boolean> = {};
    if (typeof body.requireApproval === "boolean") values.require_approval = body.requireApproval;
    if (typeof body.privateMode === "boolean") values.private_mode = body.privateMode;
    if (Object.keys(values).length) await db!.from("rooms").update(values).eq("code", code);
    return ok();
  }
  if (body.action === "deleteMessage") {
    await db!.from("room_messages").delete().eq("id", String(body.id || "")).eq("room_code", code);
    return ok();
  }
  return fail("Permintaan tidak dikenal.");
}
