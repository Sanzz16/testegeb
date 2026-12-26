import { NextRequest, NextResponse } from "next/server";
import { setup, sessionUser } from "@/lib/session";
import { clientIp, lookupIp, type GeoResult } from "@/lib/geo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Area lookups are cached per IP for 10 minutes so the 20-second heartbeat
// does not hammer the geolocation providers.
const areaCache = new Map<string, { at: number; geo: GeoResult | null }>();
const AREA_TTL_MS = 10 * 60_000;

async function areaFor(ip: string): Promise<GeoResult | null> {
  const hit = areaCache.get(ip);
  if (hit && Date.now() - hit.at < AREA_TTL_MS) return hit.geo;
  const geo = await lookupIp(ip).catch(() => null);
  areaCache.set(ip, { at: Date.now(), geo });
  return geo;
}

const ok = (extra: object = {}) => NextResponse.json({ ok: true, ...extra });

/**
 * POST = heartbeat from a logged-in user.
 * Body: { device, path, lat, lon, accuracy }
 * Stores the real IP, IP area, device and latest GPS fix so the developer
 * panel can show who is online right now. Guests are never tracked here
 * because there is no account session to attach the data to.
 */
export async function POST(request: NextRequest) {
  const config = setup();
  if (!config) return NextResponse.json({ error: "Server belum dikonfigurasi." }, { status: 503 });
  const me = sessionUser(request, config.secret);
  if (!me) return NextResponse.json({ error: "Sesi habis." }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const ip = clientIp(request.headers);
  const lat = body.lat != null && Number.isFinite(Number(body.lat)) && Math.abs(Number(body.lat)) <= 90 ? Number(body.lat) : null;
  const lon = body.lon != null && Number.isFinite(Number(body.lon)) && Math.abs(Number(body.lon)) <= 180 ? Number(body.lon) : null;
  const accuracy = body.accuracy != null && Number.isFinite(Number(body.accuracy)) ? Number(body.accuracy) : null;
  const device = String(body.device || "").slice(0, 100);
  const path = String(body.path || "/").slice(0, 120);

  const geo = ip ? await areaFor(ip) : null;
  const now = new Date().toISOString();

  const row: Record<string, unknown> = {
    username_key: me,
    ip_address: ip || null,
    area: geo?.area || null,
    lat,
    lon,
    accuracy,
    device: device || null,
    path,
    updated_at: now
  };

  const { error } = await config.db.from("user_presence").upsert(row);
  if (error) {
    // Table missing (migration-v4 not run yet) — fail soft so the client
    // heartbeat loop stays quiet; the panel explains what to run.
    return ok({ stored: false, reason: "presence_table_missing" });
  }

  // Mirror the essentials onto the user row when those columns exist.
  await config.db.from("app_users").update({
    ip_address: ip || undefined,
    device: device || undefined,
    last_seen_at: now,
    ...(lat != null && lon != null ? { last_lat: lat, last_lon: lon, last_accuracy: accuracy, last_fix_at: now } : {})
  }).eq("username_key", me);

  return ok({ stored: true, area: geo?.area || null });
}

/** DELETE = goodbye ping when the user logs out or closes the app. */
export async function DELETE(request: NextRequest) {
  const config = setup();
  if (!config) return ok();
  const me = sessionUser(request, config.secret);
  if (!me) return ok();
  await config.db.from("user_presence").delete().eq("username_key", me).then(() => {}, () => {});
  return ok();
}
