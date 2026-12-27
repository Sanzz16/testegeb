"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw, UserPlus, LogIn, Check, Eye, EyeOff } from "lucide-react";

export type Account = { username: string; avatar: string };

async function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "Apple iPhone";
  if (/iPad/.test(ua)) return "Apple iPad";
  let model = "";
  try {
    const data = await (navigator as any).userAgentData?.getHighEntropyValues(["model"]);
    model = data?.model || "";
  } catch {}
  if (!/Android/.test(ua)) return "Komputer / perangkat lain";
  if (!model) return "Android (merek tidak terbaca browser)";
  const brands: [RegExp, string][] = [
    [/^SM-|Galaxy/i, "Samsung"], [/Redmi|POCO|^Mi |Xiaomi|^2[0-9]{3,}/i, "Xiaomi"],
    [/^CPH/i, "OPPO"], [/^V\d{4}|vivo/i, "vivo"], [/^RMX/i, "realme"],
    [/Infinix/i, "Infinix"], [/TECNO/i, "Tecno"], [/Pixel/i, "Google"]
  ];
  const brand = brands.find(([pattern]) => pattern.test(model))?.[1];
  return brand ? `${brand} (${model})` : `Android ${model}`;
}

function currentPosition() {
  return new Promise<{ lat: number; lon: number; accuracy: number } | null>(resolve => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}

/**
 * Daftar / Masuk — designed to be obvious at a glance:
 * - Big segmented toggle at the top (Daftar | Masuk), with the active side highlighted.
 * - Numbered steps for registration (1 Akun, 2 Foto kamera, 3 Persetujuan).
 * - Live checks: username format turns green when valid, password strength bar,
 *   photo preview with retake, and a clear final button.
 * - Banned accounts get a friendly explanation instead of a cryptic error.
 */
export default function AuthCard({ onDone, onBanned }: { onDone: (user: Account) => void; onBanned?: (msg: string) => void }) {
  const [mode, setMode] = useState<"register" | "login">("register");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [photo, setPhoto] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [camStream, setCamStream] = useState<MediaStream | null>(null);
  const camVideo = useRef<HTMLVideoElement>(null);
  const register = mode === "register";

  useEffect(() => { if (camVideo.current && camStream) camVideo.current.srcObject = camStream; }, [camStream]);
  useEffect(() => () => { camStream?.getTracks().forEach(t => t.stop()); }, [camStream]);
  useEffect(() => () => { if (!register) { camStream?.getTracks().forEach(t => t.stop()); setCamStream(null); } }, [register, camStream]);

  const usernameOk = /^[a-zA-Z0-9_.]{3,24}$/.test(username);
  const passLen = password.length;
  const passStrength = passLen === 0 ? 0 : passLen < 8 ? 1 : passLen < 12 ? 2 : 3;

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      setCamStream(stream);
      setError("");
    } catch {
      setError("Kamera tidak tersedia atau izinnya tidak diberikan. Coba izinkan kamera di pengaturan browser.");
    }
  }

  function stopCamera() {
    camStream?.getTracks().forEach(t => t.stop());
    setCamStream(null);
  }

  function capturePhoto() {
    const video = camVideo.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError("Tunggu sampai pratinjau kamera siap.");
      return;
    }
    const canvas = document.createElement("canvas");
    const maxSide = 480;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setPhoto(canvas.toDataURL("image/jpeg", 0.8));
    setError("");
    stopCamera();
  }

  async function submit() {
    setError("");
    if (!usernameOk) return setError("Username 3–24 karakter: huruf, angka, titik, atau garis bawah.");
    if (password.length < 8) return setError("Password minimal 8 karakter.");
    if (register && !photo) return setError("Ambil foto profil dari kamera dulu (langkah 2).");
    setBusy(true);
    try {
      const extra = register ? { photo, consent, position: await currentPosition(), device: await deviceName() } : {};
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: mode, username, password, ...extra })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 403 && data.error) onBanned?.(data.error);
        throw new Error(data.error || "Gagal. Coba lagi.");
      }
      onDone(data.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="join-card glass auth-card">
      {/* Mode toggle — always obvious which one is active */}
      <div className="auth-toggle" role="tablist" aria-label="Daftar atau masuk">
        <button type="button" role="tab" aria-selected={register} className={register ? "auth-tab active" : "auth-tab"} onClick={() => { setMode("register"); setError(""); }}>
          <UserPlus size={15} /> Daftar baru
        </button>
        <button type="button" role="tab" aria-selected={!register} className={!register ? "auth-tab active" : "auth-tab"} onClick={() => { setMode("login"); setError(""); }}>
          <LogIn size={15} /> Masuk
        </button>
      </div>

      <h2>{register ? "Buat akun kamu" : "Selamat datang kembali"}</h2>
      <p>{register ? "Tiga langkah cepat, lalu kamu bisa buat atau gabung ruang." : "Masuk dengan username & password yang sudah kamu buat."}</p>

      {/* Step 1: account */}
      <div className="auth-step">
        <span className="auth-step-num done"><Check size={13} /></span>
        <div className="auth-step-body">
          <b>{register ? "Langkah 1 · Username & password" : "Username & password kamu"}</b>
          <label>Username</label>
          <div className="field-wrap">
            <input value={username} maxLength={24} autoCapitalize="none" autoComplete="username" placeholder="mis. budi_22" onChange={e => setUsername(e.target.value.trim())} />
            {username && (usernameOk ? <span className="field-ok"><Check size={14} /></span> : <span className="field-bad">3–24 huruf/angka/./_</span>)}
          </div>
          <label>Password</label>
          <div className="pass-row">
            <input type={showPass ? "text" : "password"} value={password} maxLength={100} autoComplete={register ? "new-password" : "current-password"} placeholder={register ? "Minimal 8 karakter" : "Password kamu"} onChange={e => setPassword(e.target.value)} />
            <button type="button" className="secondary pass-eye" onClick={() => setShowPass(s => !s)} aria-label="Tampilkan password">{showPass ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </div>
          {register && passLen > 0 && (
            <div className="pass-meter" aria-hidden="true">
              <span className={`seg ${passStrength >= 1 ? "on-weak" : ""}`} />
              <span className={`seg ${passStrength >= 2 ? "on-mid" : ""}`} />
              <span className={`seg ${passStrength >= 3 ? "on-strong" : ""}`} />
              <small>{passStrength === 1 ? "Terlalu pendek (min. 8)" : passStrength === 2 ? "Lumayan" : "Kuat"}</small>
            </div>
          )}
        </div>
      </div>

      {/* Step 2: live camera photo (register only) */}
      {register && (
        <div className="auth-step">
          <span className={`auth-step-num ${photo ? "done" : ""}`}>{photo ? <Check size={13} /> : "2"}</span>
          <div className="auth-step-body">
            <b>Langkah 2 · Foto profil dari kamera</b>
            <small className="auth-step-hint">Foto diambil langsung — tidak bisa dari galeri.</small>
            {camStream ? <>
              <video ref={camVideo} className="auth-livecam mirror" autoPlay playsInline muted />
              <button type="button" className="primary full" onClick={capturePhoto}><Camera size={16} /> Ambil foto</button>
              <button type="button" className="text-button" onClick={stopCamera}>Batalkan kamera</button>
            </> : photo ? <>
              <img className="auth-photo" src={photo} alt="Pratinjau foto profil" />
              <button type="button" className="secondary full" onClick={() => void startCamera()}><RefreshCw size={15} /> Ambil ulang dari kamera</button>
            </> : <button type="button" className="secondary full" onClick={() => void startCamera()}><Camera size={16} /> Buka kamera depan</button>}
          </div>
        </div>
      )}

      {/* Step 3: consent (register only) */}
      {register && (
        <div className="auth-step">
          <span className={`auth-step-num ${consent ? "done" : ""}`}>{consent ? <Check size={13} /> : "3"}</span>
          <div className="auth-step-body">
            <b>Langkah 3 · Persetujuan</b>
            <div className="data-disclosure">
              <b>Dikirim ke admin via Telegram saat daftar:</b>
              <span>Foto profil kamera, username, alamat IP, HP, dan lokasi GPS (browser minta izin).</span>
              <span>Password <b>tidak</b> dikirim — disimpan sebagai hash acak.</span>
            </div>
            <label className="consent-check">
              <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
              <span>Saya setuju data di atas dikirim ke admin.</span>
            </label>
          </div>
        </div>
      )}

      <button className="primary full auth-submit" disabled={busy || (register && !consent)} onClick={() => void submit()}>
        {busy ? "Memproses…" : register ? <><UserPlus size={16} /> Buat akun & masuk</> : <><LogIn size={16} /> Masuk ke Rooms</>}
      </button>
      {error && <p className="inline-error auth-error">{error}</p>}
      <button className="text-button" onClick={() => { setMode(register ? "login" : "register"); setError(""); }}>
        {register ? "Sudah punya akun? Masuk di sini" : "Belum punya akun? Daftar di sini"}
      </button>
    </div>
  );
}
