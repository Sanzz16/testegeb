import { NextRequest, NextResponse } from "next/server";
import { setup } from "@/lib/session";
import { isDeveloperRequest } from "@/lib/developer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ONLINE_MS = 45_000;
const ROOM_ACTIVE_MS = 25_000;
const jsonError = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function developerContext(request: NextRequest) {
  const config = setup();
  if (!config) return { error: jsonError("Server belum dikonfigurasi.", 503), db: null };
  if (!process.env.DEVELOPER_USERNAME) return { error: jsonError("Set DEVELOPER_USERNAME di environment server.", 503), db: null };
  if (!isDeveloperRequest(request, config.secret)) return { error: jsonError("Akses developer ditolak.", 403), db: null };
  return { error: null, db: config.db };
}

export async function GET(request: NextRequest) {
  const ctx = await developerContext(request);
  if (ctx.error) return ctx.error;
  const now = Date.now();
  const onlineSince = new Date(now - ONLINE_MS).toISOString();
  const roomActiveSince = new Date(now - ROOM_ACTIVE_MS).toISOString();

  const [{ data: users, error: usersError }, { data: rooms, error: roomsError }, { data: members, error: membersError }] = await Promise.all([
    ctx.db!.from("app_users")
      .select("username, avatar, registration_ip, registration_location, last_seen, created_at, data_visibility_consent")
      .order("created_at", { ascending: false }),
    ctx.db!.from("rooms")
      .select("code, owner, require_approval, private_mode, created_at")
      .order("created_at", { ascending: false }),
    ctx.db!.from("room_members")
      .select("room_code, username_key, username, avatar, status, last_seen")
      .eq("status", "accepted")
      .gte("last_seen", roomActiveSince)
  ]);

  if (usersError || roomsError || membersError) {
    return jsonError("Database belum siap. Jalankan schema.sql dan migration-admin.sql yang terbaru.", 500);
  }

  const ownerByRoom = new Map((rooms || []).map(room => [room.code, room.owner]));
  const membersByRoom = new Map<string, any[]>();
  for (const member of members || []) {
    const list = membersByRoom.get(member.room_code) || [];
    list.push({ username: member.username, avatar: member.avatar, isOwner: member.username_key === ownerByRoom.get(member.room_code) });
    membersByRoom.set(member.room_code, list);
  }

  const safeUsers = (users || []).map(user => ({
    username: user.username,
    avatar: user.avatar,
    // Passwords and password hashes are intentionally never selected or returned.
    ip: user.data_visibility_consent ? (user.registration_ip || "Belum terekam") : "Belum disetujui",
    location: user.data_visibility_consent ? (user.registration_location || "Tidak tersedia") : "Belum disetujui",
    online: !!user.last_seen && user.last_seen >= onlineSince,
    lastSeen: user.last_seen,
    createdAt: user.created_at,
    dataConsent: !!user.data_visibility_consent
  }));

  const safeRooms = (rooms || []).map(room => {
    const activeMembers = membersByRoom.get(room.code) || [];
    return {
      code: room.code,
      owner: room.owner,
      active: activeMembers.length > 0,
      activeMembers,
      memberCount: activeMembers.length,
      createdAt: room.created_at,
      requireApproval: room.require_approval,
      privateMode: room.private_mode
    };
  });

  return NextResponse.json({
    authorized: true,
    generatedAt: new Date().toISOString(),
    summary: {
      totalUsers: safeUsers.length,
      onlineUsers: safeUsers.filter(user => user.online).length,
      totalRooms: safeRooms.length,
      activeRooms: safeRooms.filter(room => room.active).length,
      activeRoomUsers: safeRooms.reduce((total, room) => total + room.memberCount, 0)
    },
    users: safeUsers,
    rooms: safeRooms
  }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function POST(request: NextRequest) {
  const ctx = await developerContext(request);
  if (ctx.error) return ctx.error;
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return jsonError("Origin tidak diizinkan.", 403);
  const body = await request.json().catch(() => null);
  if (body?.action === "close-all-rooms") {
    const { data: existingRooms, error: listError } = await ctx.db!.from("rooms").select("code");
    if (listError) return jsonError("Daftar room gagal dimuat.", 500);
    let closed = 0;
    for (const item of existingRooms || []) {
      const codeToClose = String(item.code);
      const [{ error: messagesError }, { error: membersError }] = await Promise.all([
        ctx.db!.from("room_messages").delete().eq("room_code", codeToClose),
        ctx.db!.from("room_members").delete().eq("room_code", codeToClose)
      ]);
      if (messagesError || membersError) return jsonError(`Gagal membersihkan room ${codeToClose}.`, 500);
      const { error: roomError } = await ctx.db!.from("rooms").delete().eq("code", codeToClose);
      if (roomError) return jsonError(`Gagal menutup room ${codeToClose}.`, 500);
      closed++;
    }
    return NextResponse.json({ ok: true, closed });
  }
  if (body?.action !== "close-room") return jsonError("Aksi tidak dikenal.");
  const code = String(body.code || "").toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return jsonError("Kode ruang tidak valid.");

  const { data: room } = await ctx.db!.from("rooms").select("code").eq("code", code).maybeSingle();
  if (!room) return jsonError("Ruang sudah ditutup atau tidak ditemukan.", 404);

  // Removing the room invalidates its next poll; clients leave the call on their next sync.
  const [{ error: messagesError }, { error: membersError }] = await Promise.all([
    ctx.db!.from("room_messages").delete().eq("room_code", code),
    ctx.db!.from("room_members").delete().eq("room_code", code)
  ]);
  if (messagesError || membersError) return jsonError("Data room gagal dibersihkan.", 500);
  const { error } = await ctx.db!.from("rooms").delete().eq("code", code);
  if (error) return jsonError("Ruang gagal ditutup.", 500);
  return NextResponse.json({ ok: true, code });
}
