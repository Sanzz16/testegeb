"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Users, Ban, Search, MapPin, ShieldOff, Clock } from "lucide-react";
import { fetchDev, devPost, fmtTime, ago, banLabel, type DevPayload, type DevUser } from "../data";

type Filter = "all" | "online" | "offline" | "new" | "banned";
type Duration = "permanent" | "30d" | "3d" | "1d" | "1h" | "custom";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Semua" },
  { key: "online", label: "Online" },
  { key: "offline", label: "Offline" },
  { key: "new", label: "Baru (7 hari)" },
  { key: "banned", label: "Banned" }
];

const DURATIONS: { key: Duration; label: string }[] = [
  { key: "permanent", label: "Permanen" },
  { key: "30d", label: "30 hari" },
  { key: "3d", label: "3 hari" },
  { key: "1d", label: "1 hari" },
  { key: "1h", label: "1 jam" },
  { key: "custom", label: "Custom…" }
];

export default function DeveloperUsers() {
  const [data, setData] = useState<DevPayload | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [banTarget, setBanTarget] = useState<DevUser | null>(null);
  const [duration, setDuration] = useState<Duration>("permanent");
  const [customAmount, setCustomAmount] = useState(1);
  const [customUnit, setCustomUnit] = useState<"minutes" | "hours" | "days">("days");
  const [reason, setReason] = useState("");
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
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);

  const users = useMemo(() => {
    const q = query.trim().toLowerCase();
    const weekAgo = Date.now() - 7 * 86_400_000;
    return (data?.users || []).filter(u => {
      if (filter === "online" && !u.online) return false;
      if (filter === "offline" && u.online) return false;
      if (filter === "banned" && !u.ban.banned) return false;
      if (filter === "new" && new Date(u.createdAt).getTime() < weekAgo) return false;
      if (q && !`${u.username} ${u.ip} ${u.area} ${u.device}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, query, filter]);

  async function submitBan() {
    if (!banTarget) return;
    setBusy(true);
    setError("");
    try {
      await devPost({
        action: "ban",
        target: banTarget.username,
        duration,
        custom: duration === "custom" ? { amount: customAmount, unit: customUnit } : undefined,
        reason: reason.trim()
      });
      setBanTarget(null);
      setReason("");
      setDuration("permanent");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membanned.");
    } finally {
      setBusy(false);
    }
  }

  async function unban(username: string) {
    if (!window.confirm(`Buka ban untuk ${username}? User bisa daftar/masuk lagi.`)) return;
    setBusy(true);
    try {
      await devPost({ action: "unban", target: username });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membuka ban.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && <div className="notice">{error}</div>}
      {data && !data.presenceReady && (
        <div className="notice">Tabel presence belum ada — jalankan <b>supabase/setup.sql</b>.</div>
      )}

      <section className="dev-section">
        <div className="dev-section-head">
          <h2><Users size={18} /> User terdaftar</h2>
          <span className="dev-hint">{users.length} dari {data?.users.length ?? "-"} user · password tidak pernah ditampilkan.</span>
        </div>

        <div className="dev-filters glass">
          <div className="search-wrap">
            <Search size={16} />
            <input value={query} placeholder="Cari username, IP, area, atau perangkat…" onChange={e => setQuery(e.target.value)} aria-label="Cari user" />
          </div>
          <div className="chip-row" role="tablist" aria-label="Filter user">
            {FILTERS.map(f => (
              <button key={f.key} role="tab" aria-selected={filter === f.key}
                className={filter === f.key ? "filter-chip active" : "filter-chip"}
                onClick={() => setFilter(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="dev-list">
          {users.map(u => (
            <article className={`dev-user glass ${u.ban.banned ? "is-banned" : ""}`} key={u.username}>
              {u.avatar ? <img src={u.avatar} alt="" /> : <span className="avatar-placeholder large">{u.username[0]?.toUpperCase()}</span>}
              <div className="dev-user-main">
                <b>{u.username} {u.ban.banned && <span className="ban-chip"><Ban size={11} /> {banLabel(u.ban)}</span>}</b>
                <span className={u.online ? "online-dot on" : "online-dot"}>{u.online ? "Online" : `Terakhir ${ago(u.lastSeen)}`}</span>
                <small>Terdaftar {fmtTime(u.createdAt)}{u.path ? ` · halaman ${u.path}` : ""}</small>
                <small>IP: {u.ip || "-"}{u.area ? ` · ${u.area}` : ""}</small>
                <small>Perangkat: {u.device || "-"}</small>
                <small>
                  GPS real-time: {u.lat != null && u.lon != null
                    ? `${u.lat.toFixed(5)}, ${u.lon.toFixed(5)} (±${Math.round(u.accuracy ?? 0)} m)`
                    : "belum ada fix / izin ditolak"}
                </small>
                {u.ban.banned && u.ban.reason && <small>Alasan ban: {u.ban.reason}</small>}
                {u.mapsUrl && <a className="maps-link" href={u.mapsUrl} target="_blank" rel="noopener noreferrer"><MapPin size={13} /> Lihat di Maps</a>}
              </div>
              <div className="dev-user-actions">
                {u.ban.banned ? (
                  <button className="secondary" disabled={busy} onClick={() => void unban(u.username)}><ShieldOff size={14} /> Buka ban</button>
                ) : (
                  <button className="secondary danger-outline" disabled={busy} onClick={() => { setBanTarget(u); setError(""); }}>
                    <Ban size={14} /> Banned
                  </button>
                )}
              </div>
            </article>
          ))}
          {data && users.length === 0 && <p className="dev-empty">Tidak ada user yang cocok dengan filter/pencarian.</p>}
        </div>
      </section>

      {banTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Form banned">
          <div className="ban-modal glass">
            <h3><Ban size={18} /> Banned @{banTarget.username}</h3>
            <p className="ban-modal-sub">User langsung dikeluarkan dari semua ruang dan tidak bisa daftar/masuk selama masa ban.</p>

            <label>Durasi ban</label>
            <div className="chip-row wrap">
              {DURATIONS.map(d => (
                <button key={d.key} className={duration === d.key ? "filter-chip active" : "filter-chip"} onClick={() => setDuration(d.key)}>
                  {d.key === "custom" ? <Clock size={12} /> : null} {d.label}
                </button>
              ))}
            </div>

            {duration === "custom" && (
              <div className="custom-row">
                <input type="number" min={1} max={10000} value={customAmount}
                  onChange={e => setCustomAmount(Math.max(1, Number(e.target.value) || 1))} aria-label="Jumlah custom" />
                <select value={customUnit} onChange={e => setCustomUnit(e.target.value as "minutes" | "hours" | "days")} aria-label="Satuan custom">
                  <option value="minutes">Menit</option>
                  <option value="hours">Jam</option>
                  <option value="days">Hari</option>
                </select>
              </div>
            )}

            <label>Alasan (opsional)</label>
            <input value={reason} maxLength={200} placeholder="mis. spam, pelanggaran aturan…" onChange={e => setReason(e.target.value)} />

            <div className="ban-modal-actions">
              <button className="secondary" disabled={busy} onClick={() => setBanTarget(null)}>Batal</button>
              <button className="primary danger-solid" disabled={busy} onClick={() => void submitBan()}>
                {busy ? "Memproses…" : "Ya, banned user ini"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
