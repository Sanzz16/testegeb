/**
 * Server-side IP geolocation with three provider fallbacks.
 * Shared by /api/location, /api/presence and the developer panel so the
 * area label shown everywhere comes from the same logic.
 * Results are coarse (city level) — this is IP-based, not GPS.
 */

export type GeoResult = {
  city: string;
  region: string;
  country: string;
  lat: number | null;
  lon: number | null;
  area: string;
  mapsUrl: string | null;
};

async function tryIpApiCo(ip: string): Promise<Omit<GeoResult, "area" | "mapsUrl"> | null> {
  const endpoint = ip ? `https://ipapi.co/${encodeURIComponent(ip)}/json/` : "https://ipapi.co/json/";
  const res = await fetch(endpoint, { headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(4000) });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.error) return null;
  return {
    city: data.city || "", region: data.region || "", country: data.country_name || "",
    lat: typeof data.latitude === "number" ? data.latitude : null,
    lon: typeof data.longitude === "number" ? data.longitude : null
  };
}

async function tryIpwhois(ip: string): Promise<Omit<GeoResult, "area" | "mapsUrl"> | null> {
  const endpoint = ip ? `https://ipwho.is/${encodeURIComponent(ip)}` : "https://ipwho.is/";
  const res = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(4000) });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.success === false) return null;
  return {
    city: data.city || "", region: data.region || "", country: data.country || "",
    lat: typeof data.latitude === "number" ? data.latitude : null,
    lon: typeof data.longitude === "number" ? data.longitude : null
  };
}

async function tryIpApiCom(ip: string): Promise<Omit<GeoResult, "area" | "mapsUrl"> | null> {
  const endpoint = `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,city,regionName,country,lat,lon`;
  const res = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(4000) });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.status !== "success") return null;
  return {
    city: data.city || "", region: data.regionName || "", country: data.country || "",
    lat: typeof data.lat === "number" ? data.lat : null,
    lon: typeof data.lon === "number" ? data.lon : null
  };
}

export async function lookupIp(ip: string): Promise<GeoResult | null> {
  for (const provider of [tryIpApiCo, tryIpwhois, tryIpApiCom]) {
    try {
      const result = await provider(ip);
      if (result && (result.city || result.region || result.country)) {
        return {
          ...result,
          area: [result.city, result.region, result.country].filter(Boolean).join(", "),
          mapsUrl: result.lat != null && result.lon != null ? `https://www.google.com/maps?q=${result.lat},${result.lon}` : null
        };
      }
    } catch {
      // Try the next provider.
    }
  }
  return null;
}

/** Client IP from proxy headers (Vercel / reverse proxies set these). */
export function clientIp(headers: Headers): string {
  return (headers.get("x-forwarded-for")?.split(",")[0] || headers.get("x-real-ip") || headers.get("x-client-ip") || "").trim();
}
