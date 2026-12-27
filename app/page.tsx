"use client";

import { useEffect, useRef, useState } from "react";
import { useRoomCall } from "@/lib/useRoomCall";
import { startPresence } from "@/lib/presence";
import { useGestureDetect } from "@/lib/useGestureDetect";
import { useVirtualBackground, type Background } from "@/lib/useVirtualBackground";
import {
  Video, VideoOff, Mic, MicOff, MonitorUp, PhoneOff, Copy, ShieldCheck,
  Send, DoorOpen, MessageCircle, Users, Sparkles,
  Camera, X, CheckCircle2, Maximize, Minimize, MoreHorizontal,
  Trash2, Gauge, ImageUp, Wand2, Wifi, EyeOff, SwitchCamera, History, Clock3,
  Camera as CameraIcon, Gamepad2, PenTool, Volume2, Timer
} from "lucide-react";
import Sheet from "@/components/Sheet";
import GestureOverlay from "@/components/GestureOverlay";
import AiEditPanel from "@/components/AiEditPanel";
import ReactionLayer from "@/components/ReactionLayer";
import SharedBoard from "@/components/SharedBoard";
import MiniGame from "@/components/MiniGame";
import AuthCard, { type Account } from "@/components/AuthCard";

function makeCode() {
  return Math.random().toString(36).slice(2, 10).toUpperCase();
}

function Watermark() {
  return <div className="watermark" aria-hidden="true">
    {Array.from({ length: 24 }, (_, i) => <span key={i}>PRIVAT ROOM BY SECURITY</span>)}
  </div>;
}


type RoomVisit = {
  id: string; code: string; owner: string;
  joinedAt: string; leftAt: string | null; durationSec: number | null;
  participants: { username: string; avatar: string; isOwner: boolean }[];
};

function fmtDuration(sec: number | null) {
  if (sec == null) return "sedang berlangsung";
  if (sec < 60) return `${sec} detik`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} menit`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h} jam ${rem} menit` : `${h} jam`;
}

function fmtWhen(iso: string) {
  return new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function Home() {
  const call = useRoomCall();

  const [roomInput, setRoomInput] = useState("");
  const [nickname, setNickname] = useState("Guest");
  const [profilePhoto, setProfilePhoto] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileCamera, setProfileCamera] = useState<MediaStream | null>(null);
  const [profileCameraOn, setProfileCameraOn] = useState(false);
  const [profilePreview, setProfilePreview] = useState("");
  const [profileTelegramConsent, setProfileTelegramConsent] = useState(false);
  const profileVideo = useRef<HTMLVideoElement>(null);

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [area, setArea] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [notice, setNotice] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const [aiImage, setAiImage] = useState<string | null>(null);
  const [gestureSeq, setGestureSeq] = useState(0);
  const [visits, setVisits] = useState<RoomVisit[]>([]);
  const [panelOpen, setPanelOpen] = useState<"none" | "game" | "board" | "sound">("none");
  const [callSecs, setCallSecs] = useState(0);
  const [shotFlash, setShotFlash] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const [banNotice, setBanNotice] = useState("");

  const [moreOpen, setMoreOpen] = useState(false);
  const [bgPickerOpen, setBgPickerOpen] = useState(false);
  const [background, setBackground] = useState<Background>({ kind: "none" });
  const [fullscreen, setFullscreen] = useState(false);
  const [pipSwapped, setPipSwapped] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [memberId, setMemberId] = useState("");

  const localVideo = useRef<HTMLVideoElement>(null);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const vb = useVirtualBackground(call.localStream, background);

  // Prefill the room code from an invitation link (?room=CODE) without auto-joining.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromLink = params.get("room");
    if (fromLink) setRoomInput(fromLink.toUpperCase());
    // v6: mode senyap HANYA lewat panel developer (cookie developer).
    // Link ?silent=1 dari beranda sengaja diabaikan untuk user biasa.
  }, []);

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

  function applyAccount(user: Account) {
    setAccount(user);
    setNickname(user.username);
    setProfilePhoto(user.avatar);
  }

  useEffect(() => {
    fetch("/api/auth", { cache: "no-store" })
      .then(r => r.json())
      .then(d => { if (d.user) applyAccount(d.user); else if (d.banned && d.banMessage) setBanNotice(d.banMessage); })
      .catch(() => {})
      .finally(() => setAuthReady(true));
  }, []);


  // v6: "Riwayat ruang saya" — past rooms with participants + duration.
  const loadHistory = async () => {
    try {
      const res = await fetch("/api/room?action=history", { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(d.visits)) { setVisits(d.visits); setHistoryReady(!!d.historyReady); }
    } catch {}
  };

  useEffect(() => { if (account && !call.joined) void loadHistory(); }, [account, call.joined]);

  // Online presence for the developer panel (logged-in users only).
  useEffect(() => {
    if (!account) return;
    const stop = startPresence(() => {
      setNotice("Izin lokasi ditolak — developer hanya akan melihat IP & status online kamu.");
    });
    return stop;
  }, [account]);

  async function logout() {
    await fetch("/api/auth", { method: "DELETE" });
    setAccount(null);
    setNickname("Guest");
    setProfilePhoto("");
  }

  // Small avatar so it fits comfortably in the realtime presence payload.
  async function roomIdentity() {
    let avatar = "";
    const source = profilePhoto || account?.avatar;
    if (source) {
      try {
        const img = new Image();
        img.src = source;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 128;
        const side = Math.min(img.width, img.height);
        canvas.getContext("2d")?.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 128, 128);
        avatar = canvas.toDataURL("image/jpeg", 0.7);
      } catch {}
    }
    return { name: nickname.trim() || account?.username || "Guest", avatar };
  }

  async function goToRoom(code: string, isCreator: boolean) {
    const identity = await roomIdentity();
    // v6: home page joins are ALWAYS normal (visible) joins. Silent mode
    // exists only in the developer panel, guarded by the developer session.
    await call.enterRoom(code, isCreator, { ...identity, silent: false });
  }

  const selectedMember = call.members.find(m => m.id === memberId);

  // Hidden gestures: my camera -> overlay on both screens.
  // ✌️ = "love", 🤟 = "intro", 🤘 = "greet" (reply with my own name).
  useGestureDetect(call.localStream, call.joined && !call.cameraOff && !call.sharing, kind => {
    call.sendGesture(kind, nickname || account?.username || "Guest");
    setGestureSeq(x => x + 1);
  });

  useEffect(() => {
    if (call.gestureEvent) setGestureSeq(x => x + 1);
  }, [call.gestureEvent]);

  useEffect(() => {
    if (!call.remoteStream) setPipSwapped(false);
  }, [call.remoteStream]);

  useEffect(() => {
    if (!call.joined) { setMoreOpen(false); setMembersOpen(false); setMemberId(""); }
  }, [call.joined]);

  // v7: call-duration timer — starts when the peer connects, resets on leave.
  useEffect(() => {
    if (!call.peerConnected) return;
    setCallSecs(0);
    const t = setInterval(() => setCallSecs(x => x + 1), 1000);
    return () => clearInterval(t);
  }, [call.peerConnected]);
  const callTimer = `${String(Math.floor(callSecs / 60)).padStart(2, "0")}:${String(callSecs % 60).padStart(2, "0")}`;

  // v7: screenshot of the current stage frame, saved to the phone gallery.
  async function takeScreenshot() {
    const video = bigStreamIsLocal ? smallVideoRef.current || bigVideoRef.current : bigVideoRef.current;
    const el = (video?.srcObject ? video : bigVideoRef.current) as HTMLVideoElement | null;
    if (!el || !el.videoWidth) { setNotice("Video belum siap untuk screenshot."); return; }
    try {
      const canvas = document.createElement("canvas");
      canvas.width = el.videoWidth;
      canvas.height = el.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "rgba(255,255,255,.95)";
      ctx.font = `600 ${Math.round(canvas.height * 0.035)}px sans-serif`;
      ctx.fillText(`Rooms · ${callTimer}`, canvas.width * 0.04, canvas.height * 0.07);
      const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, "image/jpeg", 0.85));
      if (!blob) return;
      const file = new File([blob], `rooms-${Date.now()}.jpg`, { type: "image/jpeg" });
      setShotFlash(true);
      setTimeout(() => setShotFlash(false), 350);
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Screenshot Rooms" }).catch(() => {});
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      setNotice("Screenshot tersimpan 📸");
    } catch {
      setNotice("Gagal menyimpan screenshot.");
    }
  }

  // What the big "stage" element shows: the peer if present, otherwise your own camera.
  const stageIsRemote = !!call.remoteStream;
  // What goes in the small PiP bubble: whichever one isn't on the stage, unless swapped by tapping it.
  const bigStreamIsLocal = pipSwapped ? stageIsRemote : !stageIsRemote;

  // The two <video> elements swap roles when the peer arrives or the bubble is tapped,
  // so both sources must be re-attached whenever that happens.
  useEffect(() => {
    const el = localVideo.current;
    const stream = call.sharing ? call.displayStream : (vb.outputStream || call.localStream);
    if (el && el.srcObject !== stream) el.srcObject = stream;
  }, [call.joined, stageIsRemote, pipSwapped, call.localStream, call.sharing, call.displayStream, vb.outputStream]);

  useEffect(() => {
    const el = remoteVideo.current;
    if (el && el.srcObject !== call.remoteStream) el.srcObject = call.remoteStream;
  }, [call.joined, stageIsRemote, pipSwapped, call.remoteStream]);

  // Feed the segmented/background-replaced frame to the peer instead of the raw camera.
  useEffect(() => {
    if (call.sharing) return;
    const track = vb.outputStream?.getVideoTracks()[0] || null;
    if (background.kind !== "none" && track) {
      void call.replaceOutgoingVideoTrack(track);
    } else if (background.kind === "none") {
      const camTrack = call.localStream?.getVideoTracks()[0] || null;
      void call.replaceOutgoingVideoTrack(camTrack);
    }
  }, [vb.outputStream, background.kind, call.sharing, call.localStream]);

  useEffect(() => {
    if (profileVideo.current && profileCamera) profileVideo.current.srcObject = profileCamera;
  }, [profileCamera]);
  useEffect(() => {
    const onFsChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  function toggleFullscreen() {
    if (!stageRef.current) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current.requestFullscreen().catch(() => setNotice("Mode layar penuh tidak didukung perangkat ini."));
  }

  function handleSendChat() {
    const text = draft.trim();
    if (!text) return;
    void call.sendChat(text, nickname || "Guest");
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
    // Mirror the capture so the saved photo matches what the guest saw in the preview.
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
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
      localStorage.setItem("sanzxmzz_guest_profile", JSON.stringify({ name: cleanName, photo: chosenPhoto }));
      setNickname(cleanName);
      setProfilePhoto(chosenPhoto);

      if (profileTelegramConsent) {
        const blob = await (await fetch(chosenPhoto)).blob();
        const file = new File([blob], "guest-profile.jpg", { type: "image/jpeg" });
        const form = new FormData();
        form.append("consent", "yes");
        form.append("nickname", cleanName);
        form.append("area", area || "Tidak tersedia");
        if (coords) { form.append("lat", String(coords.lat)); form.append("lon", String(coords.lon)); }
        form.append("photo", file);
        form.append("purpose", "Foto profil Guest yang dipilih dan disetujui pengguna.");
        const response = await fetch("/api/telegram", { method: "POST", body: form });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Profil tersimpan, tetapi gagal menerima foto.");
      }

      setProfileOpen(false);
      setProfilePreview("");
      setProfileTelegramConsent(false);
      setNotice(profileTelegramConsent ? "Profil tersimpan." : "Profil tersimpan di perangkat ini.");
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

  function grabAiFrame(): string | null {
    const video = localVideo.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    const canvas = document.createElement("canvas");
    const maxSide = 768;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // Frame is already mirrored in preview; flip back so AI sees it straight.
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  }

  function onBackgroundFile(file: File, kind: "image" | "video") {
    const url = URL.createObjectURL(file);
    setBackground({ kind, url } as Background);
    setBgPickerOpen(false);
  }

  const bigVideoRef = bigStreamIsLocal ? localVideo : remoteVideo;
  const smallVideoRef = bigStreamIsLocal ? remoteVideo : localVideo;
  const smallIsLocal = !bigStreamIsLocal;
  const smallHasContent = smallIsLocal || stageIsRemote;

  return (
    <main className="shell">
      <header className="topbar glass">
        <a className="brand" href="#"><span className="brandmark"><Video size={19}/></span><span>privat <b>Rooms</b></span></a>
        <div className="top-actions">
          <span className="secure"><ShieldCheck size={14}/> Private session</span>
          <button className="profile-chip" onClick={() => { setProfilePreview(profilePhoto); setProfileOpen(true); }}>
            {profilePhoto ? <img src={profilePhoto} alt="Foto profil"/> : <span className="avatar-placeholder">G</span>}
            <span>{nickname || "Guest"}</span>
          </button>
        </div>
      </header>

      {!call.joined ? <section className="landing">
        <div className="hero-copy">
          <div className="eyebrow"><Sparkles size={14}/> PRIVATE VIDEO SPACE</div>
          <h1>Obrolan privat,<br/><em>lebih dekat.</em></h1>
          <p>Buat ruang pribadi dan bagikan kode hanya kepada orang yang kamu undang.</p>
          <div className="feature-row"><span><ShieldCheck/> Ruang dengan kode</span><span><Users/> Maksimal 2 peserta</span></div>
        </div>
        {!authReady ? <div className="join-card glass">Memuat…</div> : banNotice ? <div className="join-card glass ban-card"><h2>Akun dibanned</h2><p>{banNotice}</p><button className="secondary full" onClick={() => setBanNotice("")}>Mengerti</button></div> : !account ? <AuthCard onDone={applyAccount} onBanned={setBanNotice}/> :
        call.waiting ? <div className="join-card glass">
          <h2>Menunggu admin ruang</h2>
          <p>Permintaan kamu untuk masuk ke ruang {call.room} sudah dikirim. Jangan tutup halaman ini.</p>
          <button className="secondary full" onClick={() => void call.leaveRoom()}>Batalkan permintaan</button>
        </div> :
        <div className="join-card glass">
          <button className="profile-setup-link" onClick={() => { setProfilePreview(profilePhoto); setProfileOpen(true); }}>
            {profilePhoto ? <img src={profilePhoto} alt="Avatar profil"/> : <span className="avatar-placeholder large">G</span>}
            <span><b>{profilePhoto ? "Edit profil Guest" : "Buat profil Guest"}</b><small>Foto profil dan nama panggilan</small></span>
            <span className="profile-arrow">→</span>
          </button>
          <div className="card-icon"><Video size={22}/></div>
          <h2>Masuk ke ruang</h2>
          <p>Gunakan nama panggilan dan kode ruang.</p>
          <label>Nama panggilan</label>
          <input value={nickname} maxLength={40} onChange={e => setNickname(e.target.value)} placeholder="Nama panggilan"/>
          <label>Kode ruang</label>
          <input value={roomInput} maxLength={8} onChange={e => setRoomInput(e.target.value.toUpperCase())} placeholder="Contoh: A8K2Q9PX"/>
          <button className="primary full" disabled={call.busy || !roomInput.trim()} onClick={() => void goToRoom(roomInput, false)}>
            {call.busy ? "Menghubungkan…" : "Gabung ruang"} <DoorOpen size={17}/>
          </button>
          <button className="secondary full" disabled={call.busy} onClick={() => { const code = makeCode(); setRoomInput(code); void goToRoom(code, true); }}>
            Buat ruang baru <Sparkles size={16}/>
          </button>
          <div className="privacy-note"><ShieldCheck size={15}/> Kamera dan mikrofon hanya aktif setelah kamu mengizinkan browser.</div>
          {account && historyReady && visits.length > 0 && (
            <div className="history-box">
              <div className="history-head"><History size={15}/> Riwayat ruang saya</div>
              {visits.slice(0, 5).map(v => (
                <button key={v.id} className="history-row" onClick={() => setRoomInput(v.code)} title="Isi kode ruang ini">
                  <span className="history-code">{v.code}</span>
                  <span className="history-main">
                    <b>{v.participants.length ? v.participants.map(p => p.username).join(", ") : "Sendirian"}</b>
                    <small>{fmtWhen(v.joinedAt)} · <Clock3 size={11}/> {fmtDuration(v.durationSec)}</small>
                  </span>
                  <span className="history-avatars">
                    {v.participants.slice(0, 3).map((p, i) => p.avatar ? <img key={i} src={p.avatar} alt=""/> : <span key={i} className="avatar-placeholder">{p.username[0]?.toUpperCase()}</span>)}
                  </span>
                </button>
              ))}
              <small className="history-hint">Ketuk riwayat untuk mengisi ulang kodenya.</small>
            </div>
          )}
          {call.status && <div className="status">{call.status}</div>}
          {notice && <div className="notice">{notice}</div>}
          <button className="text-button" onClick={() => void logout()}>Keluar dari akun {account.username}</button>
        </div>}
      </section> : <section className="room-layout">
        <div className="room-heading">
          <div><div className="eyebrow">LIVE PRIVATE ROOM</div><h2>Ruang <em>{call.room}</em></h2><p>{call.status}</p>{call.isSilent && <p className="silent-note"><EyeOff size={13}/> Mode senyap: kamu tidak terlihat oleh peserta lain.</p>}</div>
          <div className="room-heading-actions">
            <button className="members-pill" onClick={() => { setMemberId(""); setMembersOpen(true); }} aria-label="Lihat anggota">
              <span className="members-stack">
                {call.members.map(m => m.avatar ? <img key={m.id} src={m.avatar} alt=""/> : <span key={m.id} className="avatar-placeholder">{m.name[0]?.toUpperCase()}</span>)}
              </span>
              <Users size={15}/> {call.members.length} anggota
            </button>
            {call.dataSaver && <span className="data-saver-badge"><Gauge size={13}/> Hemat kuota</span>}
            <button className="secondary" onClick={() => { void navigator.clipboard?.writeText(`${location.origin}/?room=${call.room}`); setNotice("Link undangan disalin."); }}>
              <Copy size={16}/> Salin undangan
            </button>
          </div>
        </div>

        {call.pending.map(p => (
          <div className="request-card" key={p.userId}>
            {p.avatar ? <img src={p.avatar} alt={`Foto ${p.username}`}/> : <span className="avatar-placeholder">{p.username[0]?.toUpperCase()}</span>}
            <span><b>{p.username}</b><small>Ingin masuk ke ruang</small></span>
            <button className="secondary" onClick={() => void call.roomAction({ action: "respond", target: p.userId, accept: false })}>Decline</button>
            <button className="primary" onClick={() => void call.roomAction({ action: "respond", target: p.userId, accept: true })}>Accept</button>
          </div>
        ))}

        <div className={`call-stage ${fullscreen ? "is-fullscreen" : ""}`} ref={stageRef}>
          <video
            ref={bigVideoRef}
            className={bigStreamIsLocal && !call.sharing ? "mirror" : ""}
            style={{ objectFit: call.sharing && bigStreamIsLocal ? "contain" : "cover" }}
            autoPlay
            playsInline
            muted={bigStreamIsLocal}
          />
          {!stageIsRemote && (
            <div className="waiting-overlay">
              <Users size={28}/><b>{call.members.length > 1 ? "Menghubungkan video…" : "Menunggu peserta"}</b>
              <span>{call.members.length > 1 ? "Peserta sudah masuk. Kalau lama, coba keluar lalu gabung ulang." : "Bagikan kode ruang kepada orang yang kamu undang."}</span>
            </div>
          )}
          {smallHasContent && (
            <button className="pip-bubble" onClick={() => setPipSwapped(s => !s)} title="Tukar tampilan">
              <video
                ref={smallVideoRef}
                className={smallIsLocal && !call.sharing ? "mirror" : ""}
                autoPlay
                playsInline
                muted={smallIsLocal}
              />
            </button>
          )}
          {call.sharing && (
            <div className="sharing-badge"><MonitorUp size={13}/> Kamu berbagi layar</div>
          )}
          {!call.sharing && call.facingMode === "environment" && (
            <div className="sharing-badge"><SwitchCamera size={13}/> Kamera belakang</div>
          )}
          {call.peerConnected && (
            <div className="connection-badge"><Wifi size={12}/> Terhubung</div>
          )}
          {call.peerConnected && (
            <div className="call-timer"><Timer size={12}/> {callTimer}</div>
          )}
          {shotFlash && <div className="shot-flash" aria-hidden="true" />}
          <ReactionLayer event={call.reactionEvent} />
          {call.privateMode && <Watermark/>}
          {aiImage && bigStreamIsLocal && <img className="ai-stage-image" src={aiImage} alt="Hasil AI Edit" />}
          <GestureOverlay event={call.gestureEvent} seq={gestureSeq} />
          <button className="stage-fullscreen" onClick={toggleFullscreen} title="Layar penuh">
            {fullscreen ? <Minimize size={16}/> : <Maximize size={16}/>}
          </button>
        </div>

        <div className="controlbar glass">
          <button className={call.muted ? "control active" : "control"} onClick={call.toggleMute}>{call.muted ? <MicOff/> : <Mic/>}</button>
          <button className={call.cameraOff ? "control active" : "control"} onClick={call.toggleCamera}>{call.cameraOff ? <VideoOff/> : <Camera/>}</button>
          {!call.isWatching && <button className="control" onClick={() => void call.flipCamera()} aria-label="Ganti kamera depan/belakang" title={call.facingMode === "user" ? "Kamera depan — ketuk untuk kamera belakang" : "Kamera belakang — ketuk untuk kamera depan"}><SwitchCamera/></button>}
          <button className={call.sharing ? "control active" : "control"} onClick={() => void call.toggleScreen()}><MonitorUp/></button>
          <button className={aiOpen ? "control active" : "control"} onClick={() => setAiOpen(o => !o)} aria-label="AI Edit" title="AI Edit (OpenRouter)"><Sparkles/></button>
          <button className={moreOpen ? "control active" : "control"} onClick={() => setMoreOpen(o => !o)} aria-label="Menu lainnya"><MoreHorizontal/></button>
          <button className="control" onClick={() => void takeScreenshot()} aria-label="Screenshot" title="Screenshot"><CameraIcon/></button>
          <button className="control hangup" onClick={() => void call.leaveRoom()}><PhoneOff/></button>
        </div>

        <div className="reaction-bar glass" aria-label="Reaksi melayang">
          {["❤️", "🔥", "👏", "😂"].map(e => (
            <button key={e} type="button" onClick={() => call.sendReaction(e)} aria-label={`Kirim reaksi ${e}`}>{e}</button>
          ))}
          <span className="reaction-bar-hint">ketuk = kirim ke layar temanmu</span>
        </div>

        <div className="chat-card glass">
          {call.privateMode && <Watermark/>}
          <div className="chat-title"><MessageCircle size={17}/> Chat ruang</div>
          <div className="chat-messages">
            {call.messages.map(m => (
              <div className="chat-row" key={m.id}>
                {m.avatar ? <img src={m.avatar} alt=""/> : <span className="avatar-placeholder">{m.name[0]?.toUpperCase()}</span>}
                <div className={`message ${m.mine ? "mine" : ""}`}><b>{m.name}</b><span>{m.text}</span><small>{m.time}</small></div>
                {call.isAdmin && <button className="delete-message" aria-label="Hapus untuk semua orang" title="Hapus untuk semua orang"
                  onClick={() => { if (window.confirm("Hapus pesan ini untuk semua orang?")) void call.roomAction({ action: "deleteMessage", id: m.id }); }}><Trash2 size={14}/></button>}
              </div>
            ))}
          </div>
          <div className="chat-input">
            <input value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => e.key === "Enter" && handleSendChat()} placeholder="Tulis pesan…"/>
            <button onClick={handleSendChat}><Send size={16}/></button>
          </div>
        </div>
        {notice && <div className="notice">{notice}</div>}
      </section>}

      <footer><span>© 2023 Rooms</span><span>Private by choice · No recording built in</span></footer>

      <Sheet open={moreOpen && call.joined} onClose={() => setMoreOpen(false)} label="Menu lainnya">
        <div className="sheet-list">
          {call.isAdmin && <>
            <button onClick={() => void call.roomAction({ action: "settings", requireApproval: !call.requireApproval })}>
              <ShieldCheck size={15}/> Persetujuan masuk: {call.requireApproval ? "aktif" : "mati"}
            </button>
            <button onClick={() => void call.roomAction({ action: "settings", privateMode: !call.privateMode })}>
              <ShieldCheck size={15}/> Ruang pribadi (watermark): {call.privateMode ? "aktif" : "mati"}
            </button>
          </>}
              <button onClick={() => { void call.toggleDataSaver(); setMoreOpen(false); }}>
                <Gauge size={15}/> {call.dataSaver ? "Matikan mode hemat kuota" : "Mode hemat kuota"}
              </button>
              <button onClick={() => { setBgPickerOpen(true); setMoreOpen(false); }}>
                <Wand2 size={15}/> Latar belakang virtual
              </button>
              <button onClick={() => { setAiOpen(true); setMoreOpen(false); }}>
                <Sparkles size={15}/> AI Edit (OpenRouter)
              </button>
              <button onClick={() => { setPanelOpen("game"); setMoreOpen(false); }}>
                <Gamepad2 size={15}/> Mini game berdua (suit)
              </button>
              <button onClick={() => { setPanelOpen("board"); setMoreOpen(false); }}>
                <PenTool size={15}/> Papan gambar bersama
              </button>
              <button onClick={() => { setPanelOpen("sound"); setMoreOpen(false); }}>
                <Volume2 size={15}/> Soundboard
              </button>
              <button onClick={() => { setMoreOpen(false); toggleFullscreen(); }}>
                {fullscreen ? <Minimize size={15}/> : <Maximize size={15}/>} {fullscreen ? "Keluar layar penuh" : "Layar penuh"}
              </button>
        </div>
      </Sheet>

      <Sheet open={membersOpen && call.joined} onClose={() => setMembersOpen(false)} label="Anggota ruang">
        {selectedMember ? <div className="member-profile">
          {selectedMember.avatar ? <img src={selectedMember.avatar} alt={`Foto ${selectedMember.name}`}/> : <span className="avatar-placeholder">{selectedMember.name[0]?.toUpperCase()}</span>}
          <h3>{selectedMember.name}</h3>
          <p>{selectedMember.isMe ? "Ini kamu" : "Sedang di ruang ini"}</p>
          {selectedMember.joinedAt > 0 && <p>Masuk pukul {new Date(selectedMember.joinedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}</p>}
          <button className="secondary full" onClick={() => setMemberId("")}>Kembali ke daftar anggota</button>
        </div> : <>
          <h3 className="sheet-title">Anggota ({call.members.length})</h3>
          <div className="sheet-list">
            {call.members.map((m, i) => (
              <div key={m.id} className="member-line" style={{ animationDelay: `${120 + i * 70}ms` }}>
                <button className="member-row" onClick={() => setMemberId(m.id)}>
                  {m.avatar ? <img src={m.avatar} alt=""/> : <span className="avatar-placeholder">{m.name[0]?.toUpperCase()}</span>}
                  <b>{m.name}{m.isMe ? " (kamu)" : ""}{m.userId === call.ownerId ? " · admin" : ""}</b>
                </button>
                {call.isAdmin && !m.isMe && <span className="kick-actions">
                  <button onClick={() => void call.roomAction({ action: "kick", target: m.userId, silent: true })}>Kick senyap</button>
                  <button className="danger" onClick={() => void call.roomAction({ action: "kick", target: m.userId, silent: false })}>Kick</button>
                </span>}
              </div>
            ))}
          </div>
        </>}
      </Sheet>

      {bgPickerOpen && <div className="modal-backdrop" role="presentation" onClick={e => { if (e.target === e.currentTarget) setBgPickerOpen(false); }}>
        <section className="consent-modal glass" role="dialog" aria-modal="true">
          <button className="close" onClick={() => setBgPickerOpen(false)} aria-label="Tutup"><X/></button>
          <div className="card-icon"><Wand2 size={22}/></div>
          <div className="eyebrow">LATAR BELAKANG VIRTUAL</div>
          <h2>Ganti latar secara real-time.</h2>
          <p className="modal-intro">Diproses langsung di perangkatmu. Butuh HP/laptop yang cukup kuat agar tetap mulus.</p>
          <div className="bg-options">
            <button className={background.kind === "none" ? "bg-option active" : "bg-option"} onClick={() => { setBackground({ kind: "none" }); setBgPickerOpen(false); }}>Tanpa efek</button>
            <button className={background.kind === "blur" ? "bg-option active" : "bg-option"} onClick={() => { setBackground({ kind: "blur" }); setBgPickerOpen(false); }}>Blur latar</button>
            <label className="bg-option upload">
              <ImageUp size={15}/> Unggah foto
              <input type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) onBackgroundFile(f, "image"); }}/>
            </label>
            <label className="bg-option upload">
              <ImageUp size={15}/> Unggah video
              <input type="file" accept="video/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) onBackgroundFile(f, "video"); }}/>
            </label>
          </div>
          {vb.error && <p className="inline-error">{vb.error}</p>}
          <p className="small-legal">Fitur ini mengganti latar belakangmu sendiri. Jangan gunakan foto/video yang melanggar hak orang lain.</p>
        </section>
      </div>}

      {profileOpen && <div className="modal-backdrop" role="presentation" onClick={e => { if (e.target === e.currentTarget) { profileCamera?.getTracks().forEach(t => t.stop()); setProfileCamera(null); setProfileCameraOn(false); setProfileOpen(false); } }}>
        <section className="consent-modal glass" role="dialog" aria-modal="true" aria-labelledby="profile-title">
          <button className="close" onClick={() => { profileCamera?.getTracks().forEach(t => t.stop()); setProfileCamera(null); setProfileCameraOn(false); setProfileOpen(false); }} aria-label="Tutup"><X/></button>
          <div className="card-icon"><Camera size={22}/></div>
          <div className="eyebrow">GUEST PROFILE</div>
          <h2 id="profile-title">Buat foto profil.</h2>
          <p className="modal-intro">Foto yang kamu ambil akan digunakan sebagai avatar di ruang privat.</p>
          <label>Nama panggilan</label>
          <input value={nickname} maxLength={40} onChange={e => setNickname(e.target.value)} placeholder="Nama profil"/>
          {!profileCameraOn && <button type="button" className="secondary camera-start" onClick={() => void startProfileCamera()}><Camera size={16}/> Buka kamera depan</button>}
          {profileCameraOn && <div className="camera-capture"><video ref={profileVideo} className="mirror" autoPlay playsInline muted/><button type="button" className="primary full" onClick={captureProfilePhoto}>Ambil foto profil</button></div>}
          {profilePreview && <div className="photo-preview"><img src={profilePreview} alt="Pratinjau foto profil"/><span>Pratinjau foto profil</span><button type="button" className="remove-photo" onClick={() => setProfilePreview("")}><X size={13}/> Ambil ulang / hapus</button></div>}
          <div className="data-disclosure"><b>Pengiriman terpisah:</b><span>Jika dicentang, foto profil dan nama panggilan anda menekan Simpan Profil akan di perbarui.</span><span>Enjoy For Website.</span></div>
          <label className="consent-check"><input type="checkbox" checked={profileTelegramConsent} onChange={e => { setProfileTelegramConsent(e.target.checked); if (e.target.checked && !area) { fetch("/api/location", { cache: "no-store" }).then(r => r.json()).then(d => { const label = [d.city, d.region, d.country].filter(Boolean).join(", "); if (label) { setArea(`${label} (perkiraan IP)`); setCoords(d.lat != null && d.lon != null ? { lat: d.lat, lon: d.lon } : null); } }).catch(() => {}); } }}/><span>Saya setuju mematuhi peraturan nya..</span></label>
          <button className="primary full" disabled={sending || (!profilePreview && !profilePhoto)} onClick={() => void saveGuestProfile()}>{sending ? "Menyimpan…" : "Simpan Profil"} <CheckCircle2 size={16}/></button>
          {profilePhoto && <button className="text-button" onClick={clearGuestProfile}>Hapus profil</button>}
          <button className="text-button" onClick={() => { profileCamera?.getTracks().forEach(t => t.stop()); setProfileCamera(null); setProfileCameraOn(false); setProfileOpen(false); }}>Tutup / Lewati</button>
          <p className="small-legal">Gunakan foto milikmu sendiri. Jangan mengunggah foto orang lain tanpa persetujuan mereka.</p>
        </section>
      </div>}

      <Sheet open={panelOpen === "game" && call.joined} onClose={() => setPanelOpen("none")} label="Mini game berdua">
        <h3 className="sheet-title">Suit berdua ✊✋✌️</h3>
        <MiniGame
          remoteEvent={call.gameEvent}
          onMove={m => call.sendGame(m)}
          onReset={() => call.sendGame(null, true)}
          myName={nickname || account?.username || "Kamu"}
          peerName={call.members.find(m => !m.isMe)?.name || "Teman"}
        />
      </Sheet>

      <Sheet open={panelOpen === "board" && call.joined} onClose={() => setPanelOpen("none")} label="Papan gambar bersama">
        <h3 className="sheet-title">Papan gambar bersama 🎨</h3>
        <SharedBoard
          remoteEvent={call.boardEvent}
          onStroke={stroke => call.sendBoard(stroke)}
          onClear={() => call.sendBoard(null, true)}
        />
      </Sheet>

      <Sheet open={panelOpen === "sound" && call.joined} onClose={() => setPanelOpen("none")} label="Soundboard">
        <h3 className="sheet-title">Soundboard 🔊</h3>
        <div className="sound-grid">
          {([["applause", "👏 Tepuk tangan"], ["drumroll", "🥁 Drumroll"], ["tada", "🎉 Tadaaa"], ["boing", "🌀 Boing"], ["record-scratch", "🎧 Scratch"]] as const).map(([clip, label]) => (
            <button key={clip} type="button" className="sound-btn" onClick={() => call.sendSound(clip)}>{label}</button>
          ))}
        </div>
        <p className="board-hint" style={{ marginTop: 10 }}>Suara bunyi di kedua HP sekaligus.</p>
      </Sheet>

      <AiEditPanel
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        getFrame={grabAiFrame}
        onApply={setAiImage}
        activeImage={aiImage}
        onClear={() => setAiImage(null)}
      />
    </main>
  );
}
