"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowLeft, Clock3, DoorClosed, Globe2, RefreshCw, ShieldCheck, Users, Video, Wifi, X } from "lucide-react";

type DeveloperData = {
  generatedAt: string;
  summary: { totalUsers: number; onlineUsers: number; totalRooms: number; activeRooms: number; activeRoomUsers: number };
  users: Array<{ username: string; avatar: string; ip: string; location: string; online: boolean; lastSeen: string | null; createdAt: string; dataConsent: boolean }>;
  rooms: Array<{ code: string; owner: string; active: boolean; activeMembers: Array<{ username: string; avatar: string; isOwner: boolean }>; memberCount: number; createdAt: string; requireApproval: boolean; privateMode: boolean }>;
};

function dateLabel(value: string | null) {
  if (!value) return "Belum ada aktivitas";
  return new Date(value).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

export default function DeveloperPage() {
  const [data, setData] = useState<DeveloperData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedRoom, setExpandedRoom] = useState("");
  const [closing, setClosing] = useState("");
  const [closingAll, setClosingAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/developer", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Akses developer ditolak.");
      setData(result);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tidak dapat memuat dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 8_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function closeAllRooms() {
    if (!data?.rooms.length) return;
    if (!window.confirm(`Tutup SEMUA ${data.rooms.length} room? Semua anggota akan dikeluarkan dan seluruh riwayat chat pada room tersebut akan dihapus.`)) return;
    setClosingAll(true);
    try {
      const response = await fetch("/api/developer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "close-all-rooms" })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gagal menutup semua room.");
      setExpandedRoom("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menutup semua room.");
    } finally {
      setClosingAll(false);
    }
  }

  async function closeRoom(code: string) {
    if (!window.confirm(`Tutup ruang ${code}? Semua anggota akan dikeluarkan dan riwayat chat ruang ini dihapus.`)) return;
    setClosing(code);
    try {
      const response = await fetch("/api/developer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "close-room", code })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Ruang gagal ditutup.");
      await load();
      setExpandedRoom("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ruang gagal ditutup.");
    } finally {
      setClosing("");
    }
  }

  return (
    <main className="developer-shell">
      <header className="developer-topbar">
        <Link href="/" className="developer-back"><ArrowLeft size={16}/> Kembali ke website</Link>
        <span className="developer-mark"><ShieldCheck size={15}/> DEVELOPER CONSOLE</span>
        <button className="developer-refresh" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> Segarkan</button>
      </header>

      <section className="developer-heading">
        <div className="developer-kicker"><span className="developer-live-dot"/> PRIVATE CONTROL CENTER</div>
        <h1>Dashboard <em>Developer.</em></h1>
        <p>Pantau akun yang online, aktivitas ruang, dan tindakan moderasi.</p>
        <small>Terakhir diperbarui: {data ? dateLabel(data.generatedAt) : "—"}</small>
      </section>

      {error && <div className="developer-error"><X size={16}/><span>{error}</span></div>}
      {!data && loading && <div className="developer-loading glass">Memeriksa sesi developer…</div>}
      {!data && !loading && <div className="developer-locked glass">
        <ShieldCheck size={26}/><h2>Akses terbatas</h2>
        <p>Masuk menggunakan akun yang username-nya sama dengan <code>DEVELOPER_USERNAME</code> di environment server.</p>
        <Link href="/" className="developer-primary">Ke halaman login</Link>
      </div>}

      {data && <>
        <section className="developer-stats">
          <article className="developer-stat glass"><span><Users size={17}/> TOTAL USER</span><strong>{data.summary.totalUsers}</strong><small>akun terdaftar</small></article>
          <article className="developer-stat glass"><span><Activity size={17}/> USER ONLINE</span><strong>{data.summary.onlineUsers}</strong><small>aktif dalam 45 detik terakhir</small></article>
          <article className="developer-stat glass"><span><Video size={17}/> ROOM AKTIF</span><strong>{data.summary.activeRooms}<i>/{data.summary.totalRooms}</i></strong><small>{data.summary.activeRoomUsers} anggota terdeteksi</small></article>
          <article className="developer-stat glass"><span><Wifi size={17}/> PESERTA ROOM</span><strong>{data.summary.activeRoomUsers}</strong><small>heartbeat room terbaru</small></article>
        </section>

        <section className="developer-panel glass">
          <div className="developer-panel-head"><div><span className="developer-kicker">ACCOUNT DIRECTORY</span><h2>Daftar pengguna</h2></div><span className="developer-count">{data.users.length} akun</span></div>
          <p className="developer-note">Status online diperbarui otomatis. Password dan hash password tidak pernah ditampilkan.</p>
          <div className="developer-user-list">
            {data.users.map(user => <article className="developer-user" key={user.username}>
              <div className="developer-user-main">
                {user.avatar ? <img src={user.avatar} alt=""/> : <span className="developer-avatar">{user.username[0]?.toUpperCase()}</span>}
                <div><b>{user.username}</b><small>{user.online ? <><span className="online-dot"/> Online</> : "Offline"} · Terdaftar {dateLabel(user.createdAt)}</small></div>
              </div>
              <div className="developer-user-meta"><span><Globe2 size={13}/> {user.ip}</span><span>{user.location}</span><small>Terakhir aktif: {dateLabel(user.lastSeen)}</small></div>
            </article>)}
            {!data.users.length && <p className="developer-empty">Belum ada akun terdaftar.</p>}
          </div>
        </section>

        <section className="developer-panel glass">
          <div className="developer-panel-head"><div><span className="developer-kicker">LIVE ROOMS</span><h2>Ruang pengguna</h2></div><div className="developer-room-tools"><span className="developer-count">{data.summary.activeRooms} aktif</span><button className="developer-danger" onClick={() => void closeAllRooms()} disabled={closingAll || !data.rooms.length}>{closingAll ? "Menutup semua…" : "Tutup semua room"}</button></div></div>
          <p className="developer-note">Buka detail untuk melihat anggota aktif. Pemeriksaan dilakukan dalam mode baca-saja; tidak ada developer yang masuk diam-diam ke audio/video atau tersembunyi dari peserta.</p>
          <div className="developer-room-list">
            {data.rooms.map(room => <article className="developer-room" key={room.code}>
              <div className="developer-room-main">
                <div><span className={room.active ? "room-status active" : "room-status"}>{room.active ? "LIVE" : "TIDAK AKTIF"}</span><h3>{room.code}</h3><small>Owner: {room.owner} · {room.memberCount} anggota aktif</small></div>
                <div className="developer-room-actions">
                  <button className="developer-secondary" onClick={() => setExpandedRoom(expandedRoom === room.code ? "" : room.code)}>{expandedRoom === room.code ? "Tutup detail" : "Detail ruang"}</button>
                  <button className="developer-danger" onClick={() => void closeRoom(room.code)} disabled={closing === room.code}><DoorClosed size={14}/>{closing === room.code ? "Menutup…" : "Tutup ruang"}</button>
                </div>
              </div>
              {expandedRoom === room.code && <div className="developer-room-details">
                <div><Clock3 size={13}/> Dibuat {dateLabel(room.createdAt)}</div>
                <div className="developer-member-list">
                  {room.activeMembers.map(member => <span key={member.username}>{member.avatar ? <img src={member.avatar} alt=""/> : <span className="developer-avatar mini">{member.username[0]?.toUpperCase()}</span>} {member.username}{member.isOwner ? " · owner" : ""}</span>)}
                  {!room.activeMembers.length && <small>Belum ada anggota online.</small>}
                </div>
                <small>Persetujuan masuk: {room.requireApproval ? "aktif" : "nonaktif"} · Mode privat: {room.privateMode ? "aktif" : "nonaktif"}</small>
              </div>}
            </article>)}
            {!data.rooms.length && <p className="developer-empty">Belum ada ruang dibuat.</p>}
          </div>
        </section>
      </>}
      <footer className="developer-footer">Private dashboard · Server-side authentication · No password visibility</footer>
    </main>
  );
}
