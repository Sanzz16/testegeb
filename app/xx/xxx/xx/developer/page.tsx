"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Users, DoorOpen, Ban, Wifi, MapPin, ArrowRight, EyeOff } from "lucide-react";
import { fetchDev, fmtTime, ago, banLabel, type DevPayload } from "./data";

const BASE = "/xx/xxx/xx/developer";

export default function DeveloperHome() {
  const [data, setData] = useState<DevPayload | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await fetchDev());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data.");
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);

  const stats = data?.stats;

  // v7: new registrations per day (last 14 days) for the bar chart.
  const chart = Array.from({ length: 14 }, (_, i) => {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - (13 - i));
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    const count = (data?.users || []).filter(u => {
      const t = new Date(u.createdAt).getTime();
      return t >= day.getTime() && t < next.getTime();
    }).length;
    return {
      key: day.toISOString(),
      label: day.toLocaleDateString("id-ID", { day: "2-digit", month: "short" }),
      count,
      pct: 0
    };
  });
  const chartMax = Math.max(1, ...chart.map(d => d.count));
  chart.forEach(d => { d.pct = Math.round((d.count / chartMax) * 100); });
  const newThisWeek = (data?.users || []).filter(u => Date.now() - new Date(u.createdAt).getTime() < 7 * 86_400_000).length;
  const onlineUsers = (data?.users || []).filter(u => u.online).slice(0, 8);
  const activeRooms = (data?.rooms || []).filter(r => r.active).slice(0, 5);

  return (
    <>
      {error && <div className="notice">{error}</div>}
      {data && !data.presenceReady && (
        <div className="notice">Tabel presence belum ada — jalankan <b>supabase/setup.sql</b> di SQL editor agar status online, IP, koordinat, ban, dan log tercatat.</div>
      )}

      <section className="dev-section">
        <div className="dev-section-head">
          <h2><Users size={18} /> User baru 14 hari terakhir</h2>
          <span className="dev-hint">{newThisWeek} minggu ini</span>
        </div>
        <div className="dev-chart glass">
          {chart.map(d => (
            <div className="chart-col" key={d.key} title={`${d.label}: ${d.count} user`}>
              <span className="chart-count">{d.count > 0 ? d.count : ""}</span>
              <div className="chart-bar-wrap"><div className="chart-bar" style={{ height: `${d.pct}%` }} /></div>
              <span className="chart-label">{d.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="dev-stats">
        <div className="dev-stat glass"><b>{stats?.totalUsers ?? "-"}</b><span>User terdaftar</span></div>
        <div className="dev-stat glass"><b>{stats?.onlineUsers ?? "-"}</b><span>Sedang online</span></div>
        <div className="dev-stat glass"><b>{stats?.activeRooms ?? "-"}</b><span>Ruang aktif</span></div>
        <div className="dev-stat glass"><b>{stats?.bannedUsers ?? "-"}</b><span>User dibanned</span></div>
      </section>

      <section className="dev-section">
        <div className="dev-section-head">
          <h2><Wifi size={18} /> User yang sedang online</h2>
          <Link className="maps-link" href={`${BASE}/users`}>Lihat semua user <ArrowRight size={13} /></Link>
        </div>
        <div className="dev-list">
          {onlineUsers.map(u => (
            <article className="dev-user glass" key={u.username}>
              {u.avatar ? <img src={u.avatar} alt="" /> : <span className="avatar-placeholder large">{u.username[0]?.toUpperCase()}</span>}
              <div className="dev-user-main">
                <b>{u.username} {u.ban.banned && <span className="ban-chip"><Ban size={11} /> {banLabel(u.ban)}</span>}</b>
                <span className="online-dot on">Online</span>
                <small>IP: {u.ip || "-"}{u.area ? ` · ${u.area}` : ""}</small>
                <small>Perangkat: {u.device || "-"}</small>
                {u.mapsUrl && <a className="maps-link" href={u.mapsUrl} target="_blank" rel="noopener noreferrer"><MapPin size={13} /> Lihat di Maps</a>}
              </div>
            </article>
          ))}
          {data && onlineUsers.length === 0 && <p className="dev-empty">Tidak ada user yang sedang online.</p>}
        </div>
      </section>

      <section className="dev-section">
        <div className="dev-section-head">
          <h2><DoorOpen size={18} /> Ruang yang sedang aktif</h2>
          <Link className="maps-link" href={`${BASE}/rooms`}>Buka halaman Room <ArrowRight size={13} /></Link>
        </div>
        <div className="dev-list">
          {activeRooms.map(r => (
            <article className="dev-room glass" key={r.code}>
              <div className="dev-room-main">
                <b>Ruang {r.code}</b>
                <span>Aktif sekarang · {r.activeMembers} peserta aktif</span>
                <small>Admin: {r.owner} · dibuat {fmtTime(r.createdAt)}</small>
              </div>
              <div className="dev-room-actions">
                <span className="silent-note"><EyeOff size={12} /> Join senyap tersedia di halaman Room</span>
              </div>
            </article>
          ))}
          {data && activeRooms.length === 0 && <p className="dev-empty">Tidak ada ruang yang sedang aktif.</p>}
        </div>
      </section>

      <section className="dev-section">
        <div className="dev-section-head">
          <h2><Users size={18} /> Pintasan</h2>
        </div>
        <div className="dev-quick glass">
          <Link href={`${BASE}/users`} className="dev-quick-link"><Users size={16} /> Kelola user &amp; ban akun</Link>
          <Link href={`${BASE}/rooms`} className="dev-quick-link"><DoorOpen size={16} /> Ruang &amp; join senyap</Link>
          <Link href={`${BASE}/logs`} className="dev-quick-link"><EyeOff size={16} /> Log aktivitas</Link>
        </div>
        <p className="dev-hint" style={{ marginTop: 10 }}>Terakhir dimuat {ago(data?.users[0]?.lastSeen || null) || "sekarang"} · otomatis refresh tiap 5 detik.</p>
      </section>
    </>
  );
}
