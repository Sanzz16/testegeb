import type { NextRequest } from "next/server";
import { sessionUser } from "@/lib/session";

/** Developer access is bound to one existing account; the secret URL is not auth. */
export function isDeveloperRequest(request: NextRequest, secret: string): boolean {
  const configuredUsername = (process.env.DEVELOPER_USERNAME || "").trim().toLowerCase();
  if (!configuredUsername) return false;
  const currentUser = sessionUser(request, secret);
  return !!currentUser && currentUser === configuredUsername;
}
