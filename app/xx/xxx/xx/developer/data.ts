export type BanInfo = { banned: boolean; permanent: boolean; until: string | null; reason: string };

export type DevUser = {
  username: string; avatar: string; createdAt: string; online: boolean;
  ip: string; device: string; area: string; path: string;
  lat: number | null; lon: number | null; accuracy: number | null;
  lastSeen: string | null; mapsUrl: string | null; ban: BanInfo;
};

export type DevMember = {
  username: string; usernameKey: string; avatar: string; status: string;
  silent: boolean; lastSeen: string; active: boolean;
};

export type DevRoom = {
  code: string; owner: string; createdAt: string; requireApproval: boolean;
  privateMode: boolean; closedAt: string | null; closedBy: string | null;
  active: boolean; memberCount: number; activeMembers: number; members: DevMember[];
};

export type DevLog = { id: string; kind: string; username_key: string | null; detail: string; created_at: string };

export type DevPayload = {
  ok: boolean;
  stats: { totalUsers: number; onlineUsers: number; bannedUsers: number; activeRooms: number; totalRooms: number };
  users: DevUser[]; rooms: DevRoom[]; logs: DevLog[]; presenceReady: boolean;
};

export async function fetchDev(): Promise<DevPayload> {
  const res = await fetch("/api/developer", { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "Gagal memuat data developer.");
  return json as DevPayload;
}

export async function devPost(body: Record<string, unknown>) {
  const res = await fetch("/api/developer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Permintaan gagal.");
  return data;
}

export function fmtTime(iso: string | null) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function ago(iso: string | null) {
  if (!iso) return "";
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} dtk lalu`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} mnt lalu`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}

export function banLabel(ban: BanInfo): string {
  if (!ban.banned) return "";
  if (ban.permanent) return "Banned permanen";
  if (ban.until) return `Banned sampai ${fmtTime(ban.until)}`;
  return "Banned";
}
