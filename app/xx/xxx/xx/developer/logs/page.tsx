"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollText, Search, RefreshCw } from "lucide-react";
import { fetchDev, fmtTime, type DevPayload } from "../data";

const KIND_LABEL: Record<string, string> = {
  dev_login: "Login developer",
  login: "User masuk",
  register: "User daftar",
  ban: "Ban user",
  unban: "Buka ban",
  room_closed: "Ruang ditutup",
  room_closed_all: "Semua ruang ditutup",
  silent_join: "Join senyap",
  ai_edit: "AI Edit"
};

const KIND_CLASS: Record<string, string> = {
  ban: "log-ban",
  unban: "log-unban",
  room_closed: "log-room",
  room_closed_all: "log-room",
  silent_join: "log-silent",
  ai_edit: "log-ai",
  register: "log-register"
};

export default function DeveloperLogs() {
  const [data, setData] = useState<DevPayload | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await fetchDev());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat log.");
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 8000);
    return () => clearInterval(t);
  }, [load]);

  const logs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.logs || []).filter(l =>
      !q || `${l.kind} ${l.username_key || ""} ${l.detail}`.toLowerCase().includes(q)
    );
  }, [data, query]);

  return (
    <>
      {error && <div className="notice">{error}</div>}
      <section className="dev-section">
        <div className="dev-section-head">
          <h2><ScrollText size={18} /> Log aktivitas</h2>
          <button className="secondary" onClick={() => void load()}><RefreshCw size={14} /> Muat ulang</button>
        </div>
        <p className="dev-hint" style={{ marginBottom: 12 }}>
          Catatan login, pendaftaran, ban/unban, penutupan ruang, join senyap, dan AI Edit. Butuh <b>supabase/setup.sql</b> — tanpa itu log tidak tercatat.
        </p>
        <div className="dev-filters glass">
          <div className="search-wrap">
            <Search size={16} />
            <input value={query} placeholder="Cari di log (username, kata kunci)…" onChange={e => setQuery(e.target.value)} aria-label="Cari log" />
          </div>
        </div>
        <div className="dev-list">
          {logs.map(l => (
            <article className="dev-log glass" key={l.id}>
              <span className={`log-kind ${KIND_CLASS[l.kind] || ""}`}>{KIND_LABEL[l.kind] || l.kind}</span>
              <div className="dev-log-main">
                <b>{l.username_key ? `@${l.username_key}` : "sistem"}</b>
                <span>{l.detail}</span>
              </div>
              <small className="dev-log-time">{fmtTime(l.created_at)}</small>
            </article>
          ))}
          {data && logs.length === 0 && <p className="dev-empty">Belum ada log yang cocok. Aktivitas baru akan muncul di sini.</p>}
        </div>
      </section>
    </>
  );
}
