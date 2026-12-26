import { createClient } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "crypto";
import type { NextRequest } from "next/server";

export const COOKIE = "rooms_session";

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
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof session.u === "string" && Number(session.exp) > Date.now() ? session.u : null;
  } catch {
    return null;
  }
}
