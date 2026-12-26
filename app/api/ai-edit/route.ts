import { NextRequest, NextResponse } from "next/server";
import { setup, sessionUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// The API key lives only on the server (OPENROUTER_API_KEY). Users never
// type a key anywhere — the panel just shows style presets + a prompt box.
const DEFAULT_MODEL = "google/gemini-2.5-flash-image";
const MIN_INTERVAL_MS = 1500;

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

// Simple per-user brake so one client cannot drain the OpenRouter balance.
const lastCallAt = new Map<string, number>();
const minuteCount = new Map<string, { count: number; reset: number }>();
function limited(user: string): string | null {
  const now = Date.now();
  const last = lastCallAt.get(user) || 0;
  if (now - last < MIN_INTERVAL_MS) return "Tunggu sebentar sebelum edit AI berikutnya.";
  let entry = minuteCount.get(user);
  if (!entry || entry.reset < now) { entry = { count: 0, reset: now + 60_000 }; minuteCount.set(user, entry); }
  if (++entry.count > 30) return "Batas edit AI per menit tercapai. Coba lagi sebentar lagi.";
  lastCallAt.set(user, now);
  return null;
}

function extractImage(data: any): string | null {
  const message = data?.choices?.[0]?.message;
  if (!message) return null;
  // Chat-completions image models return message.images[].image_url.url
  const images = message.images;
  if (Array.isArray(images)) {
    for (const img of images) {
      const url = img?.image_url?.url || img?.url;
      if (typeof url === "string" && url) return url;
    }
  }
  // Some providers nest the image inside content parts instead.
  const content = message.content;
  if (Array.isArray(content)) {
    for (const part of content) {
      const url = part?.image_url?.url || part?.url;
      if (typeof url === "string" && url) return url;
    }
  }
  if (typeof content === "string" && content.startsWith("data:image")) return content;
  return null;
}

export async function POST(request: NextRequest) {
  const config = setup();
  if (!config) return fail("Server belum dikonfigurasi.", 503);
  const me = sessionUser(request, config.secret);
  if (!me) return fail("Sesi habis. Masuk lagi.", 401);

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return fail("AI Edit belum dikonfigurasi. Isi OPENROUTER_API_KEY di environment server, lalu redeploy.", 503);
  const model = process.env.OPENROUTER_IMAGE_MODEL || DEFAULT_MODEL;
  const baseUrl = (process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");

  const brake = limited(me);
  if (brake) return fail(brake, 429);

  const body = await request.json().catch(() => null);
  const image = String(body?.image || "");
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 900_000) {
    return fail("Frame kamera tidak valid atau terlalu besar.");
  }
  const style = String(body?.prompt || "make it cinematic and beautiful").trim().slice(0, 300) || "make it cinematic and beautiful";
  const prompt = [
    `Edit this selfie photo: ${style}.`,
    "Keep the exact same person: same face, identity, skin tone, pose and framing.",
    "Only change the artistic style, lighting, outfit details or background as the requested style implies.",
    "Photorealistic quality unless the style says otherwise. Output only the edited image."
  ].join(" ");

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": request.headers.get("origin") || "",
        "X-Title": "Sanzxmzz Private Rooms"
      },
      body: JSON.stringify({
        model,
        modalities: ["image", "text"],
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: image } }
            ]
          }
        ]
      }),
      signal: AbortSignal.timeout(55_000)
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data?.error?.message || `OpenRouter error ${res.status}`;
      return fail(`AI Edit gagal: ${String(msg).slice(0, 160)}`, 502);
    }
    const edited = extractImage(data);
    if (!edited) return fail("Model tidak mengembalikan gambar. Coba gaya/prompt lain atau ganti OPENROUTER_IMAGE_MODEL.", 502);
    return NextResponse.json({ ok: true, image: edited, model });
  } catch (err) {
    return fail(err instanceof Error && err.name === "TimeoutError" ? "AI Edit timeout. Coba lagi." : "AI Edit tidak dapat dihubungi.", 502);
  }
}
