import { createClient } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "crypto";
import type { NextRequest } from "next/server";

export const COOKIE = "rooms_session";
export const DEV_COOKIE = "rooms_dev_session";

export function setup() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.SESSION_SECRET;
  if (!url || !key || !secret) return null;
  return { db: createClient(url, key, { auth: { persistSession: false } }), secret };
}

export const sign = (value: string, secret: string) => createHmac("sha256", secret).update(value).digest("base64url");
export const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/** Returns the logged-in username key, or null. */
export function sessionUser(request: NextRequest, secret: string): string | null {
  const [payload, signature] = (request.cookies.get(COOKIE)?.value || "").split(".");
  if (!payload || !signature || !same(Buffer.from(signature), Buffer.from(sign(payload, secret)))) return null;
  const session = JSON.parse(Buffer.from(payload, "base64url").toString());
  return session.exp > Date.now() ? session.u : null;
}

function signedPayload(request: NextRequest, cookie: string, secret: string): any | null {
  try {
    const [payload, signature] = (request.cookies.get(cookie)?.value || "").split(".");
    if (!payload || !signature || !same(Buffer.from(signature), Buffer.from(sign(payload, secret)))) return null;
    const session = JSON.parse(Buffer.from(payload, "base64url").toString());
    return session.exp > Date.now() ? session : null;
  } catch {
    return null;
  }
}

/** Returns true when the request carries a valid developer session. */
export function devSession(request: NextRequest, secret: string): boolean {
  const session = signedPayload(request, DEV_COOKIE, secret);
  return !!session && session.role === "developer";
}

/** Builds a signed developer-session cookie value. */
export function devCookieValue(secret: string, maxAgeSeconds: number): string {
  const payload = Buffer.from(JSON.stringify({ u: "developer", role: "developer", exp: Date.now() + maxAgeSeconds * 1000 })).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}
