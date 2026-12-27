"use client";

/**
 * Online presence for the (logged-in) user.
 *
 * Why this exists: the developer panel needs to see who is online right now,
 * plus the IP address, device and live GPS coordinates that the user already
 * consented to share at registration. This helper only ever runs when the
 * visitor has an account session — guests are never tracked.
 *
 * What it does:
 * - Pings /api/presence with the current IP area (server-side lookup, cached
 *   server-side too), device name, page path and the latest GPS fix.
 * - Requests a GPS fix once when tracking starts, then refreshes it whenever
 *   the user moves more than ~75 m or every 60 seconds.
 * - Stops completely when the user logs out (the server also expires rows
 *   after 45 s of no ping, so nobody shows as "online" forever).
 */

export type PresenceFix = { lat: number; lon: number; accuracy: number; at: number };

const HEARTBEAT_MS = 20_000;
const GPS_REFRESH_MS = 60_000;
const GPS_MOVE_M = 75;

function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function deviceName(): Promise<string> {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "Apple iPhone";
  if (/iPad/.test(ua)) return "Apple iPad";
  let model = "";
  try {
    const data = await (navigator as any).userAgentData?.getHighEntropyValues(["model"]);
    model = data?.model || "";
  } catch {}
  if (!/Android/.test(ua)) return "Komputer / perangkat lain";
  if (!model) return "Android (merek tidak terbaca browser)";
  const brands: [RegExp, string][] = [
    [/^SM-|Galaxy/i, "Samsung"], [/Redmi|POCO|^Mi |Xiaomi|^2[0-9]{3,}/i, "Xiaomi"],
    [/^CPH/i, "OPPO"], [/^V\d{4}|vivo/i, "vivo"], [/^RMX/i, "realme"],
    [/Infinix/i, "Infinix"], [/TECNO/i, "Tecno"], [/Pixel/i, "Google"]
  ];
  const brand = brands.find(([pattern]) => pattern.test(model))?.[1];
  return brand ? `${brand} (${model})` : `Android ${model}`;
}

function currentFix(): Promise<PresenceFix | null> {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now() }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 }
    );
  });
}

/**
 * Start presence tracking. Returns a stop function.
 * Calls `onDenied` when GPS is refused so the UI can explain, but tracking
 * (IP + device + online status) continues without coordinates.
 */
export function startPresence(onDenied?: () => void): () => void {
  let stopped = false;
  let fix: PresenceFix | null = null;
  let watchId: number | null = null;
  let gpsDenied = false;
  let device = "";

  const beat = async () => {
    if (stopped) return;
    try {
      await fetch("/api/presence", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          device,
          path: location.pathname,
          lat: fix?.lat ?? null,
          lon: fix?.lon ?? null,
          accuracy: fix?.accuracy ?? null
        }),
        keepalive: true
      });
    } catch {
      // Offline for a moment — next heartbeat retries.
    }
  };

  const maybeRefreshGps = async () => {
    if (stopped || gpsDenied) return;
    const next = await currentFix();
    if (!next) {
      if (!fix) {
        gpsDenied = true;
        onDenied?.();
      }
      return;
    }
    fix = next;
  };

  void (async () => {
    device = await deviceName().catch(() => "");
    if (!navigator.geolocation) {
      gpsDenied = true;
    } else {
      // Continuous watch gives us real-time movement; fall back to polling
      // refreshes when the watch errors out.
      watchId = navigator.geolocation.watchPosition(
        p => {
          const next: PresenceFix = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now() };
          if (!fix || distanceM(fix, next) > GPS_MOVE_M || next.at - fix.at > GPS_REFRESH_MS) {
            fix = next;
            void beat();
          }
        },
        () => {
          if (!fix) {
            gpsDenied = true;
            onDenied?.();
          }
        },
        { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 }
      );
      await maybeRefreshGps();
    }
    await beat();
  })();

  const timer = setInterval(() => {
    void beat();
    if (!watchId) void maybeRefreshGps();
  }, HEARTBEAT_MS);

  return () => {
    stopped = true;
    clearInterval(timer);
    if (watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
    // Best-effort goodbye so the developer panel clears the user immediately.
    try {
      void fetch("/api/presence", { method: "DELETE", keepalive: true });
    } catch {}
  };
}
