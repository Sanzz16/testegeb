export async function approximateIpLocation(ip: string): Promise<string> {
  if (!ip) return "Tidak tersedia";
  // Never request GPS coordinates here; this is a broad IP-based estimate only.
  try {
    const response = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(3500)
    });
    if (!response.ok) return "Tidak tersedia";
    const data = await response.json();
    if (data.error) return "Tidak tersedia";
    return [data.city, data.region, data.country_name].filter((part: unknown) => typeof part === "string" && part.trim()).join(", ") || "Tidak tersedia";
  } catch {
    return "Tidak tersedia";
  }
}
