import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const forwarded = request.headers.get("x-forwarded-for");
    const realIp = request.headers.get("x-real-ip");
    const ip = (forwarded?.split(",")[0] || realIp || "").trim();
    const endpoint = ip
      ? `https://ipapi.co/${encodeURIComponent(ip)}/json/`
      : "https://ipapi.co/json/";
    const response = await fetch(endpoint, {
      headers: { "Accept": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) {
      return NextResponse.json({ error: "Lokasi IP belum dapat dideteksi." }, { status: 502 });
    }
    const data = await response.json();
    if (data.error) {
      return NextResponse.json({ error: "Lokasi IP tidak tersedia." }, { status: 502 });
    }
    return NextResponse.json({
      city: data.city || "",
      region: data.region || "",
      country: data.country_name || "",
      accuracy: "Perkiraan berdasarkan IP; bukan lokasi GPS."
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch {
    return NextResponse.json({ error: "Layanan lokasi IP tidak merespons." }, { status: 503 });
  }
}