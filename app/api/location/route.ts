import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

type GeoResult = { city: string; region: string; country: string; lat: number | null; lon: number | null };

async function tryIpApiCo(ip: string): Promise<GeoResult | null> {
  const endpoint = ip ? `https://ipapi.co/${encodeURIComponent(ip)}/json/` : "https://ipapi.co/json/";
  const res = await fetch(endpoint, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(4000)
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.error) return null;
  return {
    city: data.city || "",
    region: data.region || "",
    country: data.country_name || "",
    lat: typeof data.latitude === "number" ? data.latitude : null,
    lon: typeof data.longitude === "number" ? data.longitude : null
  };
}

async function tryIpwhois(ip: string): Promise<GeoResult | null> {
  const endpoint = ip ? `https://ipwho.is/${encodeURIComponent(ip)}` : "https://ipwho.is/";
  const res = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(4000) });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.success === false) return null;
  return {
    city: data.city || "",
    region: data.region || "",
    country: data.country || "",
    lat: typeof data.latitude === "number" ? data.latitude : null,
    lon: typeof data.longitude === "number" ? data.longitude : null
  };
}

async function tryIpApiCom(ip: string): Promise<GeoResult | null> {
  // Note: ip-api.com's free endpoint is HTTP only; used as a last-resort fallback.
  const endpoint = `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,city,regionName,country,lat,lon`;
  const res = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(4000) });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.status !== "success") return null;
  return {
    city: data.city || "",
    region: data.regionName || "",
    country: data.country || "",
    lat: typeof data.lat === "number" ? data.lat : null,
    lon: typeof data.lon === "number" ? data.lon : null
  };
}

export async function GET(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const ip = (forwarded?.split(",")[0] || realIp || "").trim();

  const providers = [tryIpApiCo, tryIpwhois, tryIpApiCom];
  const errors: string[] = [];

  for (const provider of providers) {
    try {
      const result = await provider(ip);
      if (result && (result.city || result.region || result.country)) {
        return NextResponse.json(
          {
            city: result.city,
            region: result.region,
            country: result.country,
            lat: result.lat,
            lon: result.lon,
            mapsUrl: result.lat != null && result.lon != null
              ? `https://www.google.com/maps?q=${result.lat},${result.lon}`
              : null,
            accuracy: "Perkiraan berdasarkan IP (biasanya level kota); bukan lokasi GPS."
          },
          { headers: { "Cache-Control": "no-store, max-age=0" } }
        );
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "unknown error");
    }
  }

  return NextResponse.json(
    { error: "Semua layanan lokasi IP sedang tidak merespons. Coba 'Muat ulang' lagi sebentar lagi." },
    { status: 503 }
  );
}
