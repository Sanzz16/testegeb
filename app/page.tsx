"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  Video, VideoOff, Mic, MicOff, MonitorUp, PhoneOff, Copy, ShieldCheck,
  MapPin, ImagePlus, Send, DoorOpen, MessageCircle, Users, Sparkles,
  Camera, X, CheckCircle2, AlertCircle
} from "lucide-react";

type Peer = { pc: RTCPeerConnection; stream: MediaStream };

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    ...(process.env.NEXT_PUBLIC_TURN_URL ? [{
      urls: process.env.NEXT_PUBLIC_TURN_URL,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME || "",
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || ""
    }] : [])
  ]
};

function makeCode() {
  return Math.random().toString(36).slice(2, 10).toUpperCase();
}

export default function Home() {
  const [room, setRoom] = useState("");
  const [nickname, setNickname] = useState("Guest");
  const [profilePhoto, setProfilePhoto] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileCamera, setProfileCamera] = useState<MediaStream | null>(null);
  const [profileCameraOn, setProfileCameraOn] = useState(false);
  const [profilePreview, setProfilePreview] = useState("");
  const [profileTelegramConsent, setProfileTelegramConsent] = useState(false);
  const profileVideo = useRef<HTMLVideoElement>(null);
  const [joined, setJoined] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [messages, setMessages] = useState<{name:string;text:string;time:string}[]>([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("Buat ruang privat atau gabung dengan kode.");
  const [consentOpen, setConsentOpen] = useState(false);
  const [area, setArea] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [shareConsent, setShareConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [ipLocation, setIpLocation] = useState("");
  const [ipLoading, setIpLoading] = useState(false);
  const [ipError, setIpError] = useState("");
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const cameraPreview = useRef<HTMLVideoElement>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const localVideo = useRef<HTMLVideoElement>(null);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const channelRef = useRef<any>(null);
  const peerRef = useRef<Peer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const idRef = useRef(Math.random().toString(36).slice(2));

  useEffect(() => {
    if (localVideo.current && localStream) localVideo.current.srcObject = localStream;
  }, [localStream]);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("sanzxmzz_guest_profile");
      if (saved) {
        const profile = JSON.parse(saved);
        if (typeof profile.name === "string") setNickname(profile.name);
        if (typeof profile.photo === "string") setProfilePhoto(profile.photo);
      }
    } catch {}
  }, []);
  useEffect(() => {
    if (remoteVideo.current && remoteStream) remoteVideo.current.srcObject = remoteStream;
  }, [remoteStream]);
  useEffect(() => {
    if (cameraPreview.current && cameraStream) cameraPreview.current.srcObject = cameraStream;
  }, [cameraStream]);
  useEffect(() => {
    if (profileVideo.current && profileCamera) profileVideo.current.srcObject = profileCamera;
  }, [profileCamera]);
  useEffect(() => () => {
    cameraStream?.getTracks().forEach(track => track.stop());
  }, [cameraStream]);
  useEffect(() => () => {
    streamRef.current?.getTracks().forEach(t => t.stop());
    peerRef.current?.pc.close();
    if (channelRef.current) void channelRef.current.unsubscribe();
  }, []);
  useEffect(() => {
    return () => { if (preview) URL.revokeObjectURL(preview); };
  }, [preview]);

  function createPeer() {
    if (peerRef.current) return peerRef.current.pc;
    const pc = new RTCPeerConnection(ICE_SERVERS);
    const incoming = new MediaStream();
    pc.ontrack = event => {
      event.streams[0]?.getTracks().forEach(track => incoming.addTrack(track));
      setRemoteStream(incoming);
    };
    pc.onicecandidate = event => {
      if (event.candidate && channelRef.current) {
        void channelRef.current.send({ type: "broadcast", event: "signal", payload: {
          from: idRef.current, candidate: event.candidate
        }});
      }
    };
    peerRef.current = { pc, stream: incoming };
    streamRef.current?.getTracks().forEach(track => pc.addTrack(track, streamRef.current!));
    return pc;
  }

  async function startMedia() {
    if (localStream) return localStream;
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    streamRef.current = stream;
    setLocalStream(stream);
    return stream;
  }

  async function enterRoom(code: string) {
    if (!supabase) {
      setStatus("Atur NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY terlebih dahulu.");
      return;
    }
    if (!code.trim()) return;
    setBusy(true);
    try {
      await startMedia();
      const normalized = code.trim().toUpperCase();
      setRoom(normalized);
      const channel = supabase.channel(`private-room-${normalized}`, {
        config: { broadcast: { self: false } }
      });
      channelRef.current = channel;
      channel.on("broadcast", { event: "chat" }, ({ payload }: any) => {
        if (payload.from !== idRef.current) {
          setMessages(prev => [...prev, { name: payload.name, text: payload.text, time: payload.time }]);
        }
      });
      channel.on("broadcast", { event: "signal" }, async ({ payload }) => {
        if (payload.from === idRef.current) return;
        const pc = createPeer();
        if (payload.description) {
          await pc.setRemoteDescription(payload.description);
          if (payload.description.type === "offer") {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await channel.send({ type: "broadcast", event: "signal", payload: {
              from: idRef.current, description: pc.localDescription
            }});
          }
        }
        if (payload.candidate) {
          try { await pc.addIceCandidate(payload.candidate); } catch {}
        }
      });
      await channel.subscribe(async (state) => {
        if (state === "SUBSCRIBED") {
          setJoined(true);
          setStatus(`Terhubung ke ruang ${normalized}. Menunggu peserta lain…`);
          const pc = createPeer();
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await channel.send({ type: "broadcast", event: "signal", payload: {
            from: idRef.current, description: pc.localDescription
          }});
        }
      });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Tidak dapat memulai kamera/mikrofon.");
    } finally {
      setBusy(false);
    }
  }

  async function leaveRoom() {
    channelRef.current?.unsubscribe();
    channelRef.current = null;
    peerRef.current?.pc.close();
    peerRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    setLocalStream(null); setRemoteStream(null); setJoined(false);
    setSharing(false); setStatus("Kamu telah keluar dari ruang.");
  }

  async function toggleScreen() {
    if (!joined) return;
    try {
      if (!sharing) {
        const display = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const track = display.getVideoTracks()[0];
        const sender = peerRef.current?.pc.getSenders().find(s => s.track?.kind === "video");
        if (sender) await sender.replaceTrack(track);
        track.onended = () => { setSharing(false); const cam = streamRef.current?.getVideoTracks()[0]; if (cam && sender) void sender.replaceTrack(cam); };
        setSharing(true);
      } else {
        const cam = streamRef.current?.getVideoTracks()[0];
        const sender = peerRef.current?.pc.getSenders().find(s => s.track?.kind === "video");
        if (cam && sender) await sender.replaceTrack(cam);
        setSharing(false);
      }
    } catch { setStatus("Berbagi layar dibatalkan atau tidak didukung browser."); }
  }

  function sendChat() {
    const text = draft.trim();
    if (!text || !channelRef.current) return;
    const item = { name: nickname || "Guest", text, time: new Date().toLocaleTimeString("id-ID", {hour:"2-digit",minute:"2-digit"}) };
    setMessages(prev => [...prev, item]);
    void channelRef.current.send({ type: "broadcast", event: "chat", payload: { from:idRef.current, ...item } });
    setDraft("");
  }

  async function startProfileCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      setProfileCamera(stream);
      setProfileCameraOn(true);
    } catch {
      setNotice("Kamera tidak tersedia atau izinnya tidak diberikan.");
    }
  }

  function captureProfilePhoto() {
    const video = profileVideo.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setNotice("Tunggu sampai pratinjau kamera siap.");
      return;
    }
    const canvas = document.createElement("canvas");
    const maxSide = 720;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    setProfilePreview(dataUrl);
    profileCamera?.getTracks().forEach(track => track.stop());
    setProfileCamera(null);
    setProfileCameraOn(false);
  }

  async function saveGuestProfile() {
    const cleanName = nickname.trim().slice(0, 40) || "Guest";
    if (!profilePreview && !profilePhoto) {
      setNotice("Ambil foto profil terlebih dahulu, atau tutup untuk melewati.");
      return;
    }
    setSending(true);
    setNotice("");
    try {
      const chosenPhoto = profilePreview || profilePhoto;
      // Keep a local guest profile so it is restored on the same browser/device.
      localStorage.setItem("sanzxmzz_guest_profile", JSON.stringify({
        name: cleanName,
        photo: chosenPhoto
      }));
      setNickname(cleanName);
      setProfilePhoto(chosenPhoto);

      if (profileTelegramConsent) {
        const blob = await (await fetch(chosenPhoto)).blob();
        const file = new File([blob], "guest-profile.jpg", { type: "image/jpeg" });
        const form = new FormData();
        form.append("consent", "yes");
        form.append("nickname", cleanName);
        form.append("area", ipLocation || "Tidak tersedia");
        form.append("photo", file);
        form.append("purpose", "Foto profil Guest yang dipilih dan disetujui pengguna.");
        const response = await fetch("/api/telegram", { method: "POST", body: form });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Profil tersimpan, tetapi Telegram gagal menerima foto.");
      }

      setProfileOpen(false);
      setProfilePreview("");
      setProfileTelegramConsent(false);
      setNotice(profileTelegramConsent
        ? "Profil tersimpan dan foto profil dikirim ke Telegram admin."
        : "Profil tersimpan di perangkat ini.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Profil tidak dapat disimpan.");
    } finally {
      setSending(false);
    }
  }

  function clearGuestProfile() {
    localStorage.removeItem("sanzxmzz_guest_profile");
    setProfilePhoto("");
    setProfilePreview("");
    setNickname("Guest");
  }

  function choosePhoto(file?: File) {
    if (preview) URL.revokeObjectURL(preview);
    setPhoto(file || null);
    setPreview(file ? URL.createObjectURL(file) : "");
  }

  async function detectIpLocation() {
    setIpLoading(true);
    setIpError("");
    try {
      const response = await fetch("/api/location", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Lokasi IP tidak tersedia.");
      const label = [data.city, data.region, data.country].filter(Boolean).join(", ");
      if (!label) throw new Error("Data area tidak tersedia dari IP ini.");
      setIpLocation(`${label} (perkiraan IP)`);
    } catch (e) {
      setIpError(e instanceof Error ? e.message : "Lokasi IP tidak tersedia.");
      setIpLocation("");
    } finally {
      setIpLoading(false);
    }
  }

  async function enableConsentCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      setCameraStream(stream);
      setCameraEnabled(true);
    } catch {
      setNotice("Izin kamera tidak diberikan atau kamera tidak tersedia.");
    }
  }

  function captureConsentPhoto() {
    const video = cameraPreview.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setNotice("Tunggu sampai pratinjau kamera siap.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) return;
      const file = new File([blob], "consent-photo.jpg", { type: "image/jpeg" });
      choosePhoto(file);
      cameraStream?.getTracks().forEach(track => track.stop());
      setCameraStream(null);
      setCameraEnabled(false);
    }, "image/jpeg", 0.88);
  }

  function openConsent() {
    setConsentOpen(true);
    setNotice("");
    void detectIpLocation();
  }

  async function sendConsent() {
    if (!shareConsent || !ipLocation) return;
    setSending(true); setNotice("");
    try {
      const form = new FormData();
      form.append("consent", "yes");
      form.append("area", ipLocation);
      form.append("nickname", nickname.trim() || "Guest");
      if (photo) form.append("photo", photo);
      const response = await fetch("/api/telegram", { method:"POST", body:form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Gagal mengirim.");
      setNotice("Berhasil dikirim ke admin Telegram.");
      setConsentOpen(false);
      setShareConsent(false);
      choosePhoto();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Terjadi kesalahan.");
    } finally { setSending(false); }
  }

  return (
    <main className="shell">
      <header className="topbar glass">
        <a className="brand" href="#"><span className="brandmark"><Video size={19}/></span><span>Sanzxmzz <b>Rooms</b></span></a>
        <div className="top-actions"><span className="secure"><ShieldCheck size={14}/> Private session</span><button className="profile-chip" onClick={()=>{setProfilePreview(profilePhoto);setProfileOpen(true);void detectIpLocation();}}>{profilePhoto ? <img src={profilePhoto} alt="Foto profil"/> : <span className="avatar-placeholder">G</span>}<span>{nickname || "Guest"}</span></button></div>
      </header>

      {!joined ? <section className="landing">
        <div className="hero-copy">
          <div className="eyebrow"><Sparkles size={14}/> PRIVATE VIDEO SPACE</div>
          <h1>Obrolan privat,<br/><em>lebih dekat.</em></h1>
          <p>Buat ruang pribadi dan bagikan kode hanya kepada orang yang kamu undang. Tanpa akun.</p>
          <div className="feature-row"><span><ShieldCheck/> Ruang dengan kode</span><span><Users/> Maksimal 2 peserta</span></div>
        </div>
        <div className="join-card glass">
          <button className="profile-setup-link" onClick={()=>{setProfilePreview(profilePhoto);setProfileOpen(true);void detectIpLocation();}}>{profilePhoto ? <img src={profilePhoto} alt="Avatar profil"/> : <span className="avatar-placeholder large">G</span>}<span><b>{profilePhoto ? "Edit profil Guest" : "Buat profil Guest"}</b><small>Foto profil dan nama panggilan</small></span><span className="profile-arrow">→</span></button>
          <div className="card-icon"><Video size={22}/></div>
          <h2>Masuk ke ruang</h2>
          <p>Gunakan nama panggilan dan kode ruang.</p>
          <label>Nama panggilan</label>
          <input value={nickname} maxLength={40} onChange={e=>setNickname(e.target.value)} placeholder="Nama panggilan"/>
          <label>Kode ruang</label>
          <input value={room} maxLength={8} onChange={e=>setRoom(e.target.value.toUpperCase())} placeholder="Contoh: A8K2Q9PX"/>
          <button className="primary full" disabled={busy || !room.trim()} onClick={()=>enterRoom(room)}>{busy ? "Menghubungkan…" : "Gabung ruang"} <DoorOpen size={17}/></button>
          <button className="secondary full" disabled={busy} onClick={()=>{const code=makeCode();setRoom(code);void enterRoom(code);}}>Buat ruang baru <Sparkles size={16}/></button>
          <div className="privacy-note"><ShieldCheck size={15}/> Kamera dan mikrofon hanya aktif setelah kamu mengizinkan browser.</div>
          {status && <div className="status">{status}</div>}
          {notice && <div className="notice">{notice}</div>}
        </div>
      </section> : <section className="room-layout">
        <div className="room-heading"><div><div className="eyebrow">LIVE PRIVATE ROOM</div><h2>Ruang <em>{room}</em></h2><p>{status}</p></div><button className="secondary" onClick={()=>{void navigator.clipboard?.writeText(`${location.origin}/?room=${room}`);setNotice("Link undangan disalin.");}}><Copy size={16}/> Salin undangan</button></div>
        <div className="video-grid">
          <div className="video-tile"><video ref={localVideo} autoPlay muted playsInline/><div className="video-label">{profilePhoto && <img className="tiny-avatar" src={profilePhoto} alt=""/>}Kamu · {nickname || "Guest"}</div></div>
          <div className="video-tile remote">{remoteStream ? <video ref={remoteVideo} autoPlay playsInline/> : <div className="waiting"><Users size={30}/><b>Menunggu peserta</b><span>Bagikan kode ruang kepada orang yang kamu undang.</span></div>}<div className="video-label">Peserta</div></div>
        </div>
        <div className="controlbar glass">
          <button className={muted?"control active":"control"} onClick={()=>{localStream?.getAudioTracks().forEach(t=>t.enabled=muted);setMuted(!muted);}}>{muted?<MicOff/>:<Mic/>}</button>
          <button className={cameraOff?"control active":"control"} onClick={()=>{localStream?.getVideoTracks().forEach(t=>t.enabled=cameraOff);setCameraOff(!cameraOff);}}>{cameraOff?<VideoOff/>:<Camera/>}</button>
          <button className={sharing?"control active":"control"} onClick={()=>void toggleScreen()}><MonitorUp/></button>
          <button className="control hangup" onClick={()=>void leaveRoom()}><PhoneOff/></button>
        </div>
        <div className="chat-card glass"><div className="chat-title"><MessageCircle size={17}/> Chat ruang</div><div className="chat-messages">{messages.map((m,i)=><div className="message" key={i}><b>{m.name}</b><span>{m.text}</span><small>{m.time}</small></div>)}</div><div className="chat-input"><input value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>e.key==="Enter"&&sendChat()} placeholder="Tulis pesan…"/><button onClick={sendChat}><Send size={16}/></button></div></div>
        {notice && <div className="notice">{notice}</div>}
      </section>}

      <section className="share-strip glass">
        <div className="share-icon"><ShieldCheck size={20}/></div><div><b>Bagikan info</b><p>Hanya area umum dan foto yang kamu pilih sendiri. Tidak ada pengambilan otomatis.</p></div>
        <button className="secondary" onClick={openConsent}>Atur persetujuan <span>→</span></button>
      </section>

      <footer><span>© 2023 Rooms</span><span>Private by choice · No recording built in</span></footer>

      {profileOpen && <div className="modal-backdrop" role="presentation" onClick={e=>{if(e.target===e.currentTarget){profileCamera?.getTracks().forEach(t=>t.stop());setProfileCamera(null);setProfileCameraOn(false);setProfileOpen(false);}}}>
        <section className="consent-modal glass" role="dialog" aria-modal="true" aria-labelledby="profile-title">
          <button className="close" onClick={()=>{profileCamera?.getTracks().forEach(t=>t.stop());setProfileCamera(null);setProfileCameraOn(false);setProfileOpen(false);}} aria-label="Tutup"><X/></button>
          <div className="card-icon"><Camera size={22}/></div>
          <div className="eyebrow">GUEST PROFILE</div>
          <h2 id="profile-title">Buat foto profil.</h2>
          <p className="modal-intro">Foto yang kamu ambil akan digunakan sebagai avatar di ruang privat.</p>
          <label>Nama panggilan</label>
          <input value={nickname} maxLength={40} onChange={e=>setNickname(e.target.value)} placeholder="Nama profil"/>
          {!profileCameraOn && <button type="button" className="secondary camera-start" onClick={()=>void startProfileCamera()}><Camera size={16}/> Buka kamera depan</button>}
          {profileCameraOn && <div className="camera-capture"><video ref={profileVideo} autoPlay playsInline muted/><button type="button" className="primary full" onClick={captureProfilePhoto}>Ambil foto profil</button></div>}
          {profilePreview && <div className="photo-preview"><img src={profilePreview} alt="Pratinjau foto profil"/><span>Pratinjau foto profil</span><button type="button" className="remove-photo" onClick={()=>setProfilePreview("")}><X size={13}/> Ambil ulang / hapus</button></div>}
          <div className="data-disclosure"><b>Pengiriman Telegram terpisah:</b><span>Jika dicentang, foto profil dan nama panggilan akan dikirim ke admin Telegram saat kamu menekan Simpan Profil.</span><span>Perkiraan area dari IP juga disertakan jika tersedia. Bot Telegram adalah layanan eksternal.</span></div>
          <label className="consent-check"><input type="checkbox" checked={profileTelegramConsent} onChange={e=>setProfileTelegramConsent(e.target.checked)}/><span>Saya setuju foto profil dan nama panggilan ini dikirim ke admin melalui Telegram.</span></label>
          <button className="primary full" disabled={sending || (!profilePreview && !profilePhoto)} onClick={()=>void saveGuestProfile()}>{sending?"Menyimpan…":"Simpan Profil"} <CheckCircle2 size={16}/></button>
          {profilePhoto && <button className="text-button" onClick={clearGuestProfile}>Hapus profil tersimpan di perangkat ini</button>}
          <button className="text-button" onClick={()=>{profileCamera?.getTracks().forEach(t=>t.stop());setProfileCamera(null);setProfileCameraOn(false);setProfileOpen(false);}}>Tutup / Lewati</button>
          <p className="small-legal">Gunakan foto milikmu sendiri. Jangan mengunggah foto orang lain tanpa persetujuan mereka.</p>
        </section>
      </div>}

      {consentOpen && <div className="modal-backdrop" role="presentation" onClick={e=>{if(e.target===e.currentTarget)setConsentOpen(false);}}>
        <section className="consent-modal glass" role="dialog" aria-modal="true" aria-labelledby="consent-title">
          <button className="close" onClick={()=>setConsentOpen(false)} aria-label="Tutup"><X/></button>
          <div className="card-icon"><ShieldCheck size={22}/></div>
          <div className="eyebrow">KONTROL DATA KAMU</div>
          <h2 id="consent-title">Kamu yang memilih.</h2>
          <p className="modal-intro">Oke.</p>
          <label>Nama panggilan</label><input value={nickname} maxLength={40} onChange={e=>setNickname(e.target.value)}/>
          <label><MapPin size={14}/> Oke</label>
          <div className="ip-location"><span>{ipLoading ? "Mendeteksi area dari IP…" : (ipLocation || "Lokasi IP belum tersedia")}</span><button type="button" onClick={detectIpLocation} disabled={ipLoading}>Muat ulang</button></div>
          {ipError && <p className="inline-error">{ipError}</p>}
          <label><Camera size={14}/> Foto dari kamera (opsional)</label>
          {!cameraEnabled && !photo && <button type="button" className="secondary camera-start" onClick={()=>void enableConsentCamera()}><Camera size={16}/> Izinkan kamera</button>}
          {cameraEnabled && <div className="camera-capture"><video ref={cameraPreview} autoPlay playsInline muted/><button type="button" className="primary full" onClick={captureConsentPhoto}>Ambil foto</button></div>}
          {preview && <div className="photo-preview"><img src={preview} alt="Pratinjau foto yang akan dikirim"/><span>Foto terpilih untuk dikirim</span><button type="button" className="remove-photo" onClick={()=>choosePhoto()}><X size={13}/> Hapus foto</button></div>}
          <div className="data-disclosure"><b>Yang akan dikirim setelah persetujuan:</b><span>Nama panggilan</span></div>
          <label className="consent-check"><input type="checkbox" checked={shareConsent} onChange={e=>setShareConsent(e.target.checked)}/><span>Saya sudah melihat data di atas dan setuju.</span></label>
          <button className="primary full" disabled={!shareConsent || !ipLocation || ipLoading || sending} onClick={()=>void sendConsent()}>{sending?"Mengirim…":"Setuju & kirim ke Telegram"} <Send size={16}/></button>
          <button className="text-button" onClick={()=>setConsentOpen(false)}>ㅤㅤㅤㅤㅤ</button>
          <p className="small-legal">Kamera baru aktif setelah tombol Izinkan Kamera ditekan. Foto hanya dibuat saat Ambil Foto ditekan. Pastikan orang yang difoto memahami dan menyetujui</p>
        </section>
      </div>}
    </main>
  );
}