import { NextRequest, NextResponse } from "next/server";
import { randomBytes, scryptSync } from "crypto";
import { COOKIE, setup, sign, same, sessionUser } from "@/lib/session";
import { approximateIpLocation } from "@/lib/ip-location";

export const runtime = "nodejs";

const MAX_AGE = 60 * 60 * 24 * 30;

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

// Best-effort brute-force brake (per server instance).
const attempts = new Map<string, { count: number; reset: number }>();
function limited(ip: string) {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.reset < now) { attempts.set(ip, { count: 1, reset: now + 10 * 60_000 }); return false; }
  return ++entry.count > 20;
}

function withSession(user: { username: string; avatar: string }, secret: string) {
  const payload = Buffer.from(JSON.stringify({ u: user.username.toLowerCase(), exp: Date.now() + MAX_AGE * 1000 })).toString("base64url");
  const response = NextResponse.json({ user });
  response.cookies.set(COOKIE, `${payload}.${sign(payload, secret)}`, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: MAX_AGE, path: "/"
  });
  return response;
}

export async function GET(request: NextRequest) {
  const config = setup();
  const me = config && sessionUser(request, config.secret);
  if (!config || !me) return NextResponse.json({ user: null });
  const { data } = await config.db.from("app_users").select("username, avatar").eq("username_key", me).maybeSingle();
  return NextResponse.json({ user: data });
}

export async function POST(request: NextRequest) {
  const config = setup();
  if (!config) return fail("Akun belum dikonfigurasi. Isi SUPABASE_SERVICE_ROLE_KEY dan SESSION_SECRET di server.", 503);
  const ip = (request.headers.get("x-forwarded-for")?.split(",")[0] || request.headers.get("x-real-ip") || "").trim();
  if (limited(ip)) return fail("Terlalu banyak percobaan. Coba lagi 10 menit lagi.", 429);

  const body = await request.json().catch(() => null);
  const username = String(body?.username || "");
  const password = String(body?.password || "");
  if (!/^[a-zA-Z0-9_.]{3,24}$/.test(username)) return fail("Username tidak valid.");
  if (password.length < 8 || password.length > 100) return fail("Password harus 8–100 karakter.");
  const key = username.toLowerCase();

  if (body.action === "login") {
    const { data } = await config.db.from("app_users").select("username, avatar, password_hash").eq("username_key", key).maybeSingle();
    const [salt, hash] = String(data?.password_hash || "").split(":");
    if (!data || !salt || !hash || !same(scryptSync(password, salt, 64), Buffer.from(hash, "hex"))) return fail("Username atau password salah.", 401);
    await config.db.from("app_users").update({ last_seen: new Date().toISOString() }).eq("username_key", key);
    return withSession({ username: data.username, avatar: data.avatar }, config.secret);
  }

  if (body.action !== "register") return fail("Permintaan tidak dikenal.");
  if (body.consent !== true) return fail("Persetujuan belum diberikan.");
  const photo = String(body.photo || "");
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 400_000) return fail("Foto profil tidak valid.");

  const salt = randomBytes(16).toString("hex");
  const location = await approximateIpLocation(ip);
  const { error } = await config.db.from("app_users").insert({
    username, username_key: key, avatar: photo,
    password_hash: `${salt}:${scryptSync(password, salt, 64).toString("hex")}`,
    consented_at: new Date().toISOString(),
    data_visibility_consent: true,
    registration_ip: ip || null,
    registration_location: location,
    last_seen: new Date().toISOString()
  });
  if (error) return error.code === "23505" ? fail("Username sudah dipakai.", 409) : fail("Akun gagal disimpan. Sudah jalankan schema.sql?", 500);

  return withSession({ username, avatar: photo }, config.secret);
}


export async function PATCH(request: NextRequest) {
  const config = setup();
  if (!config) return fail("Akun belum dikonfigurasi.", 503);
  const me = sessionUser(request, config.secret);
  if (!me) return fail("Sesi tidak valid.", 401);
  const body = await request.json().catch(() => null);
  const avatar = String(body?.avatar || "");
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(avatar) || avatar.length > 400_000) {
    return fail("Foto profil harus JPEG dan maksimal 400 KB.");
  }
  const { data, error } = await config.db.from("app_users")
    .update({ avatar })
    .eq("username_key", me)
    .select("username, avatar")
    .maybeSingle();
  if (error || !data) return fail("Foto profil gagal diperbarui.", 500);
  return NextResponse.json({ user: data });
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(COOKIE);
  return response;
}
