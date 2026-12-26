"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw } from "lucide-react";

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

export default function AuthCard({ onDone }: { onDone: (user: Account) => void }) {
  const [mode, setMode] = useState<"register" | "login">("register");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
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

  // Profile photo is captured live from the front camera only — no gallery
  // uploads, so every avatar is a real-time selfie.
  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      setCamStream(stream);
      setError("");
    } catch {
      setError("Kamera tidak tersedia atau izinnya tidak diberikan.");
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
    // Mirror so the saved photo matches what the user saw in the preview.
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setPhoto(canvas.toDataURL("image/jpeg", 0.8));
    setError("");
    stopCamera();
  }

  async function submit() {
    setError("");
    if (!/^[a-zA-Z0-9_.]{3,24}$/.test(username)) return setError("Username 3–24 karakter: huruf, angka, titik, atau garis bawah.");
    if (password.length < 8) return setError("Password minimal 8 karakter.");
    if (register && !photo) return setError("Tambahkan foto profil dulu.");
    setBusy(true);
    try {
      // Location and device are only read for registration, after the box is ticked.
      const extra = register ? { photo, consent, position: await currentPosition(), device: await deviceName() } : {};
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: mode, username, password, ...extra })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal. Coba lagi.");
      onDone(data.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="join-card glass">
      <h2>{register ? "Daftar akun" : "Masuk akun"}</h2>
      <p>{register ? "Buat akun dulu sebelum membuat atau gabung ruang." : "Masuk untuk membuat atau gabung ruang."}</p>
      <label>Username</label>
      <input value={username} maxLength={24} autoCapitalize="none" autoComplete="username" onChange={e => setUsername(e.target.value.trim())} />
      <label>Password</label>
      <input type="password" value={password} maxLength={100} autoComplete={register ? "new-password" : "current-password"} onChange={e => setPassword(e.target.value)} />
      {register && <>
        <label>Foto profil (kamera langsung)</label>
        {camStream ? <>
          <video ref={camVideo} className="auth-livecam mirror" autoPlay playsInline muted />
          <button type="button" className="primary full" onClick={capturePhoto}><Camera size={16} /> Ambil foto</button>
          <button type="button" className="text-button" onClick={stopCamera}>Batalkan kamera</button>
        </> : photo ? <>
          <img className="auth-photo" src={photo} alt="Pratinjau foto profil" />
          <button type="button" className="secondary full" onClick={() => void startCamera()}><RefreshCw size={15} /> Ambil ulang dari kamera</button>
        </> : <button type="button" className="secondary full" onClick={() => void startCamera()}><Camera size={16} /> Buka kamera depan</button>}
        <div className="data-disclosure">
          <b>Data yang dikirim ke Telegram admin saat kamu daftar:</b>
          <span>Foto profil dari kamera langsung, username, alamat IP, merek/model HP, dan lokasi GPS kamu saat ini (diambil satu kali, browser akan minta izin).</span>
          <span>Password tidak dikirim ke Telegram dan disimpan dalam bentuk acak (hash).</span>
        </div>
        <label className="consent-check">
          <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
          <span>Saya sudah membaca dan setuju data di atas dikirim ke admin.</span>
        </label>
      </>}
      <button className="primary full" disabled={busy || (register && !consent)} onClick={() => void submit()}>
        {busy ? "Memproses…" : register ? "Daftar akun" : "Masuk"}
      </button>
      {error && <p className="inline-error">{error}</p>}
      <button className="text-button" onClick={() => { setMode(register ? "login" : "register"); setError(""); }}>
        {register ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar"}
      </button>
    </div>
  );
}
