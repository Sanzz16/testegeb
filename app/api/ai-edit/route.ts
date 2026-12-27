import { NextRequest, NextResponse } from "next/server";
import { setup, sessionUser, writeLog } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// OpenRouter image editing goes through the dedicated Image API:
//   POST {base}/images   { model, prompt, input_references: [{type:"image_url", image_url:{url}}], response_format }
// The old chat-completions shape (modalities: ["image","text"]) fails on
// image-only models with "No endpoints found that support the requested
// output modalities: image, text" — that is the error this route fixes.
// The API key lives only on the server (OPENROUTER_API_KEY).
const DEFAULT_MODEL = "google/gemini-3.1-flash-lite-image";
const FALLBACK_MODELS = ["google/gemini-3.1-flash-lite-image", "google/gemini-2.5-flash-image", "bytedance-seed/seedream-5-0-flash"];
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

type ImagesResult = { image: string; model: string; cost?: number };

async function callImagesApi(
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
  frame: string,
  origin: string
): Promise<ImagesResult> {
  const res = await fetch(`${baseUrl}/images`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(origin ? { "HTTP-Referer": origin } : {}),
      "X-Title": "Sanzxmzz Private Rooms"
    },
    body: JSON.stringify({
      model,
      prompt,
      response_format: "b64_json",
      input_references: [{ type: "image_url", image_url: { url: frame } }]
    }),
    signal: AbortSignal.timeout(55_000)
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.message || `OpenRouter error ${res.status}`;
    const err = new Error(String(msg).slice(0, 200)) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const first = Array.isArray(data?.data) ? data.data[0] : null;
  const mediaType = first?.media_type || "image/png";
  if (first?.b64_json) return { image: `data:${mediaType};base64,${first.b64_json}`, model, cost: data?.usage?.cost };
  if (first?.url) {
    // URL response: download it server-side and inline as base64 so the
    // client never depends on a 24h signed URL (and no CORS issues).
    const imgRes = await fetch(first.url, { signal: AbortSignal.timeout(20_000) });
    if (!imgRes.ok) throw new Error("Gagal mengunduh hasil gambar dari OpenRouter.");
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const type = imgRes.headers.get("content-type") || mediaType;
    return { image: `data:${type};base64,${buf.toString("base64")}`, model, cost: data?.usage?.cost };
  }
  throw new Error("Model tidak mengembalikan gambar. Coba gaya/prompt lain.");
}

export async function POST(request: NextRequest) {
  const config = setup();
  if (!config) return fail("Server belum dikonfigurasi.", 503);
  const me = sessionUser(request, config.secret);
  if (!me) return fail("Sesi habis. Masuk lagi.", 401);

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return fail("AI Edit belum dikonfigurasi. Isi OPENROUTER_API_KEY di environment server, lalu redeploy.", 503);
  const configured = (process.env.OPENROUTER_IMAGE_MODEL || DEFAULT_MODEL).trim();
  const baseUrl = (process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  const origin = request.headers.get("origin") || "";

  const brake = limited(me);
  if (brake) return fail(brake, 429);

  const body = await request.json().catch(() => null);
  const image = String(body?.image || "");
  if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 1_400_000) {
    return fail("Frame kamera tidak valid atau terlalu besar.");
  }
  const style = String(body?.prompt || "make it cinematic and beautiful").trim().slice(0, 300) || "make it cinematic and beautiful";
  const prompt = [
    `Edit this selfie photo: ${style}.`,
    "Keep the exact same person: same face, identity, skin tone, pose and framing.",
    "Only change the artistic style, lighting, outfit details or background as the requested style implies.",
    "Photorealistic quality unless the style says otherwise. Output only the edited image."
  ].join(" ");

  // Try the configured model first, then cheap fallbacks if that model has
  // no usable endpoint (the classic "No endpoints found" failure).
  const candidates = [configured, ...FALLBACK_MODELS.filter(m => m !== configured)];
  let lastError: Error | null = null;
  for (const model of candidates) {
    try {
      const result = await callImagesApi(baseUrl, apiKey, model, prompt, image, origin);
      void writeLog(config.db as any, "ai_edit", me, `${model}${result.cost ? ` · $${result.cost.toFixed(4)}` : ""}`);
      return NextResponse.json({ ok: true, image: result.image, model: result.model });
    } catch (err) {
      lastError = err instanceof Error ? err : new Error("AI Edit gagal.");
      const status = (err as any)?.status;
      // Auth / balance problems will not be fixed by another model.
      if (status === 401 || status === 402) break;
    }
  }
  const message = lastError?.message || "AI Edit gagal.";
  if (/api key|unauthorized|invalid.*key/i.test(message)) return fail("AI Edit gagal: OPENROUTER_API_KEY tidak valid. Periksa environment server.", 502);
  if (/credit|balance|insufficient/i.test(message)) return fail("AI Edit gagal: saldo OpenRouter habis. Top up dulu di openrouter.ai.", 502);
  return fail(`AI Edit gagal: ${message}`, 502);
}
