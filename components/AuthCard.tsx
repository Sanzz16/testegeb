"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, RefreshCw } from "lucide-react";

export type Account = { username: string; avatar: string };

export default function AuthCard({ onDone }: { onDone: (user: Account) => void }) {
  const [mode, setMode] = useState<"register" | "login">("register");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [photo, setPhoto] = useState("");
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const register = mode === "register";

  useEffect(() => {
    if (videoRef.current && cameraStream) videoRef.current.srcObject = cameraStream;
  }, [cameraStream, cameraOpen]);

  useEffect(() => () => cameraStream?.getTracks().forEach(track => track.stop()), [cameraStream]);

  async function startCamera() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 720 } },
        audio: false
      });
      setCameraStream(stream);
      setCameraOpen(true);
    } catch {
      setError("Kamera tidak bisa dibuka. Periksa izin kamera browser.");
    }
  }

  function stopCamera() {
    cameraStream?.getTracks().forEach(track => track.stop());
    setCameraStream(null);
    setCameraOpen(false);
  }

  function capturePhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError("Tunggu sampai kamera siap, lalu ambil foto lagi.");
      return;
    }
    const canvas = document.createElement("canvas");
    const maxSide = 720;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    setPhoto(canvas.toDataURL("image/jpeg", 0.78));
    stopCamera();
    setError("");
  }


  async function submit() {
    setError("");
    if (!/^[a-zA-Z0-9_.]{3,24}$/.test(username)) return setError("Username 3–24 karakter: huruf, angka, titik, atau garis bawah.");
    if (password.length < 8) return setError("Password minimal 8 karakter.");
    if (register && !photo) return setError("Buka kamera dan ambil foto profil terlebih dahulu.");
    if (register && !consent) return setError("Persetujuan data diperlukan untuk membuat akun.");
    setBusy(true);
    try {
      const extra = register ? { photo, consent } : {};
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
      <p>{register ? "Buat akun untuk membuat atau bergabung ke ruang." : "Masuk untuk membuat atau bergabung ke ruang."}</p>
      <label>Username</label>
      <input value={username} maxLength={24} autoCapitalize="none" autoComplete="username" onChange={e => setUsername(e.target.value.trim())} />
      <label>Password</label>
      <input type="password" value={password} maxLength={100} autoComplete={register ? "new-password" : "current-password"} onChange={e => setPassword(e.target.value)} />
      {register && <>
        <label>Foto profil · kamera langsung</label>
        {cameraOpen ? <div className="camera-capture auth-camera">
          <video ref={videoRef} className="mirror" autoPlay playsInline muted />
          <button type="button" className="primary full" onClick={capturePhoto}>Ambil foto profil <Camera size={16}/></button>
          <button type="button" className="text-button" onClick={stopCamera}>Tutup kamera</button>
        </div> : <button type="button" className="secondary camera-start" onClick={() => void startCamera()}><Camera size={16}/> {photo ? "Ambil ulang dengan kamera" : "Buka kamera depan"}</button>}
        {photo && <div className="photo-preview"><img src={photo} alt="Pratinjau foto profil"/><span>Foto profil siap digunakan</span><button type="button" className="text-button" onClick={() => setPhoto("")}><RefreshCw size={13}/> Ambil ulang foto</button></div>}
        <div className="data-disclosure">
          <b>Data yang digunakan untuk keamanan akun</b>
          <span>Developer dapat melihat username, foto profil, alamat IP saat pendaftaran, dan perkiraan lokasi umum dari IP (area/kota). Lokasi bukan GPS.</span>
          <span>Password hanya disimpan sebagai hash dan tidak ditampilkan kepada siapa pun.</span>
          <span>Foto hanya diambil saat tombol Ambil Foto ditekan. Tidak ada akses galeri.</span>
        </div>
        <label className="consent-check">
          <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
          <span>Saya memahami dan setuju data tersebut digunakan untuk keamanan serta ditampilkan di dashboard developer.</span>
        </label>
      </>}
      <button className="primary full" disabled={busy || (register && (!consent || !photo))} onClick={() => void submit()}>
        {busy ? "Memproses…" : register ? "Daftar akun" : "Masuk"} {register && <CheckCircle2 size={16}/>}
      </button>
      {error && <p className="inline-error">{error}</p>}
      <button className="text-button" onClick={() => { stopCamera(); setMode(register ? "login" : "register"); setError(""); }}>
        {register ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar"}
      </button>
    </div>
  );
}
