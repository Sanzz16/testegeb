"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck, Home, Users, DoorOpen, ScrollText, LogOut, Lock, Eye, EyeOff, Wifi } from "lucide-react";

const BASE = "/xx/xxx/xx/developer";
const TABS = [
  { href: BASE, label: "Home", icon: Home, match: (p: string) => p === BASE },
  { href: `${BASE}/users`, label: "User", icon: Users, match: (p: string) => p.startsWith(`${BASE}/users`) },
  { href: `${BASE}/rooms`, label: "Room", icon: DoorOpen, match: (p: string) => p.startsWith(`${BASE}/rooms`) },
  { href: `${BASE}/logs`, label: "Log", icon: ScrollText, match: (p: string) => p.startsWith(`${BASE}/logs`) }
];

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

/** Shared auth gate + top navigation for the 4 developer pages. */
export default function DeveloperLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname() || BASE;
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/developer", { cache: "no-store" })
      .then(r => setAuthed(r.status !== 401))
      .catch(() => setAuthed(false));
  }, []);

  async function login() {
    setError("");
    setBusy(true);
    try {
      await devApi({ action: "login", username: user.trim(), password: pass });
      setAuthed(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login gagal.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/developer", { method: "DELETE" }).catch(() => {});
    setAuthed(false);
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
          <p>Halaman privat. Masuk dengan akun developer untuk melihat user online, ruang aktif, log, dan koordinat real-time.</p>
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

  return (
    <main className="shell dev-shell">
      <header className="topbar glass">
        <span className="brand"><span className="brandmark"><ShieldCheck size={19} /></span><span>developer <b>panel</b></span></span>
        <div className="top-actions">
          <span className="secure"><Wifi size={14} /> privat</span>
          <button className="secondary" onClick={() => void logout()}><LogOut size={14} /> Keluar</button>
        </div>
      </header>

      <nav className="dev-nav glass" aria-label="Halaman developer">
        {TABS.map(tab => {
          const Icon = tab.icon;
          const active = tab.match(pathname);
          return (
            <Link key={tab.href} href={tab.href} className={active ? "dev-tab active" : "dev-tab"} aria-current={active ? "page" : undefined}>
              <Icon size={16} /> {tab.label}
            </Link>
          );
        })}
      </nav>

      {children}

      <footer><span>© 2023 Rooms</span><span>Developer panel · jangan bagikan halaman ini</span></footer>
    </main>
  );
}
