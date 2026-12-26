"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Users, DoorOpen, Eye, EyeOff, LogOut, RefreshCw, MapPin, Wifi, Lock } from "lucide-react";

type DevUser = {
  username: string; avatar: string; createdAt: string; online: boolean;
  ip: string; device: string; area: string; path: string;
  lat: number | null; lon: number | null; accuracy: number | null;
  lastSeen: string | null; mapsUrl: string | null;
};
type DevMember = {
  username: string; usernameKey: string; avatar: string; status: string;
  silent: boolean; lastSeen: string; active: boolean;
};
type DevRoom = {
  code: string; owner: string; createdAt: string; requireApproval: boolean;
  privateMode: boolean; closedAt: string | null; closedBy: string | null;
  active: boolean; memberCount: number; activeMembers: number; members: DevMember[];
};
type Payload = {
  ok: boolean;
  stats: { totalUsers: number; onlineUsers: number; activeRooms: number; totalRooms: number };
  users: DevUser[]; rooms: DevRoom[]; presenceReady: boolean;
};

async function devApi(body: Record<string, unknown>) {
  const res = await fetch("/api/developer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Permintaan gagal.");
  return data;
}

function fmtTime(iso: string | null) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}
function ago(iso: string | null) {
  if (!iso) return "";
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} dtk lalu`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} mnt lalu`;
  return `${Math.floor(m / 60)} jam lalu`;
}

export default function DeveloperPage() {
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<Payload | null>(null);
  const [nowTick, setNowTick] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/developer", { cache: "no-store" });
      if (res.status === 401) { setAuthed(false); return; }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memuat data.");
      setData(json);
      setAuthed(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!authed) return;
    const t = setInterval(() => { void load(); setNowTick(x => x + 1); }, 5000);
    return () => clearInterval(t);
  }, [authed, load]);

  async function login() {
    setError("");
    setBusy(true);
    try {
      await devApi({ action: "login", username: user.trim(), password: pass });
      setAuthed(true);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login gagal.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/developer", { method: "DELETE" }).catch(() => {});
    setAuthed(false);
    setData(null);
  }

  async function closeRoom(code: string) {
    if (!window.confirm(`Tutup ruang ${code}? Semua peserta akan dikeluarkan.`)) return;
    await devApi({ action: "closeRoom", code }).catch(e => setError(e.message));
    await load();
  }
  async function closeAll() {
    if (!window.confirm("Tutup SEMUA ruang yang sedang terbuka?")) return;
    const r = await devApi({ action: "closeAllRooms" }).catch(e => { setError(e.message); return null; });
    if (r) setError(`Berhasil menutup ${r.closed} ruang.`);
    await load();
  }

  function watchRoom(code: string) {
    // Open the call page in silent-observer mode for this room.
    window.open(`/?room=${encodeURIComponent(code)}&silent=1`, "_blank", "noopener");
  }

  if (authed === null) {
    return <main className="shell"><div className="join-card glass" style={{ margin: "60px auto" }}>Memuat…</div></main>;
  }

  if (!authed) {
    return (
      <main className="shell">
        <div className="join-card glass" style={{ margin: "60px auto" }}>
          <div className="card-icon"><Lock size={22} /></div>
          <h2>Panel Developer</h2>
          <p>Halaman privat. Masuk dengan akun developer untuk melihat user online, ruang aktif, dan koordinat real-time.</p>
          <label>Username developer</label>
          <input value={user} autoCapitalize="none" autoComplete="username" onChange={e => setUser(e.target.value)} />
          <label>Password developer</label>
          <div className="pass-row">
            <input type={showPass ? "text" : "password"} value={pass} autoComplete="current-password"
              onChange={e => setPass(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") void login(); }} />
            <button type="button" className="secondary pass-eye" onClick={() => setShowPass(s => !s)} aria-label="Tampilkan password">
              {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <button className="primary full" disabled={busy || !user.trim() || !pass} onClick={() => void login()}>
            {busy ? "Memproses…" : "Masuk sebagai developer"}
          </button>
          {error && <p className="inline-error">{error}</p>}
          <p className="small-legal">Belum bisa masuk? Isi DEVELOPER_USERNAME &amp; DEVELOPER_PASSWORD di environment server, lalu redeploy.</p>
        </div>
      </main>
    );
  }

  const stats = data?.stats;
  void nowTick;

  return (
    <main className="shell dev-shell">
      <header className="topbar glass">
        <span className="brand"><span className="brandmark"><ShieldCheck size={19} /></span><span>developer <b>panel</b></span></span>
        <div className="top-actions">
          <span className="secure"><Wifi size={14} /> {stats ? `${stats.onlineUsers} online` : ""}</span>
          <button className="secondary" onClick={() => void load()}><RefreshCw size={14} /> Muat ulang</button>
          <button className="secondary" onClick={() => void logout()}><LogOut size={14} /> Keluar</button>
        </div>
      </header>

      {error && <div className="notice">{error}</div>}
      {data && !data.presenceReady && (
        <div className="notice">Tabel presence belum ada — jalankan <b>supabase/migration-v4.sql</b> di SQL editor agar status online, IP, dan koordinat real-time tercatat.</div>
      )}

      <section className="dev-stats">
        <div className="dev-stat glass"><b>{stats?.totalUsers ?? "-"}</b><span>User terdaftar</span></div>
        <div className="dev-stat glass"><b>{stats?.onlineUsers ?? "-"}</b><span>Sedang online</span></div>
        <div className="dev-stat glass"><b>{stats?.activeRooms ?? "-"}</b><span>Ruang aktif</span></div>
        <div className="dev-stat glass"><b>{stats?.totalRooms ?? "-"}</b><span>Total ruang</span></div>
      </section>

      <section className="dev-section">
        <div className="dev-section-head">
          <h2><Users size={18} /> User terdaftar &amp; yang online</h2>
          <span className="dev-hint">Password tidak pernah ditampilkan (hanya hash tersimpan).</span>
        </div>
        <div className="dev-list">
          {(data?.users || []).map(u => (
            <article className="dev-user glass" key={u.username}>
              {u.avatar ? <img src={u.avatar} alt="" /> : <span className="avatar-placeholder large">{u.username[0]?.toUpperCase()}</span>}
              <div className="dev-user-main">
                <b>{u.username}</b>
                <span className={u.online ? "online-dot on" : "online-dot"}>{u.online ? "Online" : `Terakhir ${ago(u.lastSeen)}`}</span>
                <small>Terdaftar {fmtTime(u.createdAt)}{u.path ? ` · halaman ${u.path}` : ""}</small>
                <small>IP: {u.ip || "-"}{u.area ? ` · ${u.area}` : ""}</small>
                <small>Perangkat: {u.device || "-"}</small>
                <small>
                  GPS real-time: {u.lat != null && u.lon != null
                    ? `${u.lat.toFixed(5)}, ${u.lon.toFixed(5)} (±${Math.round(u.accuracy ?? 0)} m)`
                    : "belum ada fix / izin ditolak"}
                </small>
                {u.mapsUrl && <a className="maps-link" href={u.mapsUrl} target="_blank" rel="noopener noreferrer"><MapPin size={13} /> Lihat di Maps</a>}
              </div>
            </article>
          ))}
          {data && data.users.length === 0 && <p className="dev-empty">Belum ada user terdaftar.</p>}
        </div>
      </section>

      <section className="dev-section">
        <div className="dev-section-head">
          <h2><DoorOpen size={18} /> Ruang</h2>
          <button className="secondary danger-outline" onClick={() => void closeAll()}>Tutup semua ruang</button>
        </div>
        <div className="dev-list">
          {(data?.rooms || []).map(r => (
            <article className={`dev-room glass ${r.closedAt ? "closed" : ""}`} key={r.code}>
              <div className="dev-room-main">
                <b>Ruang {r.code}</b>
                <span>{r.closedAt ? `Ditutup ${fmtTime(r.closedAt)} oleh ${r.closedBy || "-"}` : r.active ? "Aktif sekarang" : "Dibuat, belum ada peserta aktif"}</span>
                <small>Admin: {r.owner} · dibuat {fmtTime(r.createdAt)} · peserta diterima: {r.memberCount} · aktif: {r.activeMembers}{r.privateMode ? " · privat (watermark)" : ""}</small>
                <div className="dev-members">
                  {r.members.map(m => (
                    <span className="dev-member" key={m.usernameKey}>
                      {m.avatar ? <img src={m.avatar} alt="" /> : <span className="avatar-placeholder">{m.username[0]?.toUpperCase()}</span>}
                      <b>{m.username}</b>
                      <small>{m.status}{m.silent ? " · senyap" : ""} · {ago(m.lastSeen)}</small>
                    </span>
                  ))}
                  {r.members.length === 0 && <small>Belum ada anggota.</small>}
                </div>
              </div>
              {!r.closedAt && (
                <div className="dev-room-actions">
                  <button className="secondary" onClick={() => watchRoom(r.code)}><Eye size={15} /> Join senyap</button>
                  <button className="secondary danger-outline" onClick={() => void closeRoom(r.code)}>Tutup ruang</button>
                </div>
              )}
            </article>
          ))}
          {data && data.rooms.length === 0 && <p className="dev-empty">Belum ada ruang yang dibuat.</p>}
        </div>
      </section>

      <footer><span>© 2023 Rooms</span><span>Developer panel · jangan bagikan halaman ini</span></footer>
    </main>
  );
}
