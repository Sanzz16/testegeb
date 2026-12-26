import { NextRequest, NextResponse } from "next/server";
import { setup, sessionUser } from "@/lib/session";

export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(request: NextRequest) {
  const config = setup();
  if (!config || !sessionUser(request, config.secret)) {
    return NextResponse.json({ error: "Masuk akun terlebih dahulu." }, { status: 401 });
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    return NextResponse.json(
      { error: "Telegram belum dikonfigurasi. Isi TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID di environment server." },
      { status: 503 }
    );
  }

  try {
    const form = await request.formData();
    const consent = form.get("consent");
    const nickname = String(form.get("nickname") || "Guest").trim().slice(0, 40);
    const photo = form.get("photo");

    if (consent !== "yes") {
      return NextResponse.json({ error: "Persetujuan belum diberikan." }, { status: 400 });
    }
    if (!(photo instanceof File) || photo.size === 0 || !ALLOWED_TYPES.has(photo.type) || photo.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "Foto harus JPG, PNG, atau WEBP dan maksimal 5 MB." }, { status: 400 });
    }

    const message = [
      "🔔 Data yang dibagikan secara sukarela",
      `Nama panggilan: ${nickname || "Guest"}`,
      "Persetujuan: pengguna menekan tombol kirim setelah melihat pratinjau.",
      "Catatan: bukan verifikasi identitas. Hapus data setelah tidak diperlukan."
    ].join("\n");

    if (photo && photo instanceof File && photo.size > 0) {
      const telegramForm = new FormData();
      telegramForm.append("chat_id", chatId);
      telegramForm.append("caption", message.slice(0, 900));
      telegramForm.append("photo", photo, photo.name || "profile-photo");
      const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: "POST",
        body: telegramForm,
        cache: "no-store"
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        return NextResponse.json({ error: "Telegram gagal menerima foto. Periksa konfigurasi bot." }, { status: 502 });
      }
    } else {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: message }),
        cache: "no-store"
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        return NextResponse.json({ error: "Telegram gagal menerima pesan. Periksa konfigurasi bot." }, { status: 502 });
      }
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Permintaan tidak dapat diproses." }, { status: 400 });
  }
}