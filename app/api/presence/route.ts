import { NextRequest, NextResponse } from "next/server";
import { setup, sessionUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const config = setup();
  if (!config) return NextResponse.json({ error: "Server belum dikonfigurasi." }, { status: 503 });
  const usernameKey = sessionUser(request, config.secret);
  if (!usernameKey) return NextResponse.json({ error: "Sesi tidak valid." }, { status: 401 });
  const { error } = await config.db.from("app_users")
    .update({ last_seen: new Date().toISOString() })
    .eq("username_key", usernameKey);
  if (error) return NextResponse.json({ error: "Status online gagal diperbarui." }, { status: 500 });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
