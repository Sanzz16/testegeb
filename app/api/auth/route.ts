import { NextRequest, NextResponse } from "next/server";
import { randomBytes, scryptSync } from "crypto";
import { COOKIE, setup, sign, same, sessionUser, banState, banMessage, writeLog } from "@/lib/session";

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

async function notifyTelegram(info: { username: string; ip: string; device: string; photo: string; position: any }) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  const lat = Number(info.position?.lat);
  const lon = Number(info.position?.lon);
  const hasPosition = info.position && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

  const caption = [
    "Pendaftaran",
    `Nama: ${info.username}`,
    `IP: ${info.ip || "tidak terbaca"}`,
    `HP: ${info.device}`,
    hasPosition ? `Lokasi: ${lat}, ${lon} (akurasi ±${Math.round(Number(info.position.accuracy) || 0)} m)` : "Lokasi: tidak diizinkan / tidak tersedia",
    `Waktu: ${new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`,
    "Persetujuan: dicentang pengguna saat daftar."
  ].join("\n");

  const form = new FormData();
  form.append("chat_id", chatId);
  form.append("caption", caption);
  form.append("photo", new Blob([Buffer.from(info.photo.split(",")[1], "base64")], { type: "image/jpeg" }), "profile.jpg");
  if (hasPosition) {
    form.append("reply_markup", JSON.stringify({ inline_keyboard: [[{ text: "Buka lokasi", url: `https://www.google.com/maps?q=${lat},${lon}` }]] }));
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: "POST", body: form, signal: AbortSignal.timeout(8000) });
  if (!res.ok) console.error("telegram sendPhoto failed", res.status);
}

export async function GET(request: NextRequest) {
  const config = setup();
  const me = config && sessionUser(request, config.secret);
  if (!config || !me) return NextResponse.json({ user: null });
  const { data } = await config.db.from("app_users").select("username, avatar, banned_until, banned_permanent, ban_reason").eq("username_key", me).maybeSingle();
  if (!data) return NextResponse.json({ user: null });
  const ban = banState(data);
  if (ban.banned) {
    // Banned users lose their session immediately.
    const response = NextResponse.json({ user: null, banned: true, banMessage: banMessage(ban) });
    response.cookies.delete(COOKIE);
    return response;
  }
  return NextResponse.json({ user: { username: data.username, avatar: data.avatar } });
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
    const { data } = await config.db.from("app_users").select("username, avatar, password_hash, banned_until, banned_permanent, ban_reason").eq("username_key", key).maybeSingle();
    const [salt, hash] = String(data?.password_hash || "").split(":");
    if (!data || !same(scryptSync(password, salt, 64), Buffer.from(hash, "hex"))) return fail("Username atau password salah.", 401);
    const ban = banState(data);
    if (ban.banned) return fail(banMessage(ban), 403);
    void writeLog(config.db as any, "login", key, "Login berhasil");
    return withSession({ username: data.username, avatar: data.avatar }, config.secret);
  }

  if (body.action !== "register") return fail("Permintaan tidak dikenal.");
  if (body.consent !== true) return fail("Persetujuan belum diberikan.");
  const photo = String(body.photo || "");
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 400_000) return fail("Foto profil tidak valid.");

  const salt = randomBytes(16).toString("hex");
  const { error } = await config.db.from("app_users").insert({
    username, username_key: key, avatar: photo,
    password_hash: `${salt}:${scryptSync(password, salt, 64).toString("hex")}`,
    consented_at: new Date().toISOString()
  });
  if (error) return error.code === "23505" ? fail("Username sudah dipakai.", 409) : fail("Akun gagal disimpan. Sudah jalankan supabase/setup.sql?", 500);

  void writeLog(config.db as any, "register", key, `IP ${ip || "-"} · ${String(body.device || "").slice(0, 60)}`);
  try {
    await notifyTelegram({ username, ip, photo, position: body.position, device: String(body.device || "tidak terbaca").slice(0, 80) });
  } catch (err) {
    console.error("telegram error", err);
  }
  return withSession({ username, avatar: photo }, config.secret);
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(COOKIE);
  return response;
}
