"use client";

import { useCallback, useEffect, useState } from "react";
import { DoorOpen, Eye, EyeOff, RefreshCw } from "lucide-react";
import { fetchDev, devPost, fmtTime, ago } from "../data";
import SilentWatcher from "@/components/SilentWatcher";

export default function DeveloperRooms() {
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchDev>> | null>(null);
  const [error, setError] = useState("");
  const [watchCode, setWatchCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    if (watchCode) return; // pause refresh while silently watching
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load, watchCode]);

  async function closeRoom(code: string) {
    if (!window.confirm(`Tutup ruang ${code}? Semua peserta akan dikeluarkan.`)) return;
    setBusy(true);
    try {
      await devPost({ action: "closeRoom", code });
      if (watchCode === code) setWatchCode(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menutup ruang.");
    } finally {
      setBusy(false);
    }
  }

  async function closeAll() {
    if (!window.confirm("Tutup SEMUA ruang yang sedang terbuka?")) return;
    setBusy(true);
    try {
      const r = await devPost({ action: "closeAllRooms" });
      setWatchCode(null);
      setError(`Berhasil menutup ${r.closed ?? 0} ruang.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menutup ruang.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && <div className="notice">{error}</div>}

      {watchCode && (
        <SilentWatcher
          code={watchCode}
          username=""
          onClose={() => { setWatchCode(null); void load(); }}
        />
      )}

      <section className="dev-section">
        <div className="dev-section-head">
          <h2><DoorOpen size={18} /> Ruang</h2>
          <div className="dev-head-actions">
            <button className="secondary" onClick={() => void load()}><RefreshCw size={14} /> Muat ulang</button>
            <button className="secondary danger-outline" disabled={busy} onClick={() => void closeAll()}>Tutup semua ruang</button>
          </div>
        </div>
        <p className="dev-hint" style={{ marginBottom: 12 }}>
          <EyeOff size={13} /> <b>Join senyap</b> membuatmu masuk sebagai akun developer tanpa terlihat peserta — langsung dari halaman ini, tanpa pindah ke beranda.
        </p>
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
                  <button className="secondary" disabled={busy || watchCode === r.code} onClick={() => setWatchCode(r.code)}>
                    <Eye size={15} /> {watchCode === r.code ? "Sedang menonton…" : "Join senyap"}
                  </button>
                  <button className="secondary danger-outline" disabled={busy} onClick={() => void closeRoom(r.code)}>Tutup ruang</button>
                </div>
              )}
            </article>
          ))}
          {data && data.rooms.length === 0 && <p className="dev-empty">Belum ada ruang yang dibuat.</p>}
        </div>
      </section>
    </>
  );
}
