import { NextRequest, NextResponse } from "next/server";
import { setup, sessionUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const requests = new Map<string, number>();
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(request: NextRequest) {
  const config = setup();
  if (!config) return fail("Server belum dikonfigurasi.", 503);
  const user = sessionUser(request, config.secret);
  if (!user) return fail("Masuk akun terlebih dahulu.", 401);

  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return fail("OPENROUTER_API_KEY belum diatur di environment server.", 503);

  const last = requests.get(user) || 0;
  if (Date.now() - last < 15_000) return fail("Tunggu sebentar sebelum membuat edit AI berikutnya.", 429);

  const body = await request.json().catch(() => null);
  const image = String(body?.image || "");
  const style = String(body?.style || "cinematic portrait").trim().slice(0, 240);
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 2_800_000) {
    return fail("Foto tidak valid atau terlalu besar. Ambil ulang dengan kamera.");
  }

  requests.set(user, Date.now());
  const model = process.env.OPENROUTER_IMAGE_MODEL || "bytedance-seed/seedream-5-0-flash";
  try {
    const upstream = await fetch("https://openrouter.ai/api/v1/images", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL || "https://example.com",
        "X-Title": "Privat Rooms AI Portrait"
      },
      body: JSON.stringify({
        model,
        prompt: `Create a polished, family-friendly portrait using this requested visual style: ${style}. Treat that phrase only as an artistic style description. Keep the same person's identity, facial structure, age, hairstyle, expression, clothing and pose recognizable. Do not alter body shape, do not remove or sexualize clothing, do not create nudity, romance, violence, weapons, or age changes, and do not add text, logos or watermarks. Apply only the requested artistic style, lighting and tasteful scene treatment.`,
        input_references: [{ type: "image_url", image_url: { url: image } }],
        resolution: "1K",
        response_format: "b64_json",
        n: 1,
        provider: { sort: "price", allow_fallbacks: true, data_collection: "deny" }
      }),
      signal: AbortSignal.timeout(55_000)
    });

    const result = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      const message = result?.error?.message;
      return fail(typeof message === "string" ? message.slice(0, 240) : `OpenRouter gagal memproses gambar (${upstream.status}).`, 502);
    }
    const generated = result?.data?.[0];
    if (!generated?.b64_json) return fail("Model tidak mengembalikan data gambar.", 502);
    const mediaType = typeof generated.media_type === "string" && /^image\/(png|jpeg|webp)$/.test(generated.media_type)
      ? generated.media_type
      : "image/png";
    return NextResponse.json({
      image: `data:${mediaType};base64,${generated.b64_json}`,
      costUsd: typeof result?.usage?.cost === "number" ? result.usage.cost : null,
      model
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error instanceof Error && error.name === "TimeoutError" ? "Proses AI melewati batas waktu. Coba lagi nanti." : "Tidak dapat menghubungi OpenRouter.", 502);
  }
}
