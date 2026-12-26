"use client";

import { useEffect, useRef, useState } from "react";
import { useRoomCall } from "@/lib/useRoomCall";
import { useVirtualBackground, type Background } from "@/lib/useVirtualBackground";
import {
  Video, VideoOff, Mic, MicOff, MonitorUp, PhoneOff, Copy, ShieldCheck,
  Send, DoorOpen, MessageCircle, Users, Sparkles,
  Camera, X, CheckCircle2, Maximize, Minimize, MoreHorizontal,
  Trash2, Gauge, ImageUp, Wand2, Wifi
} from "lucide-react";
import Sheet from "@/components/Sheet";
import AuthCard, { type Account } from "@/components/AuthCard";
import AIStyleModal from "@/components/AIStyleModal";
import { useHandGestures } from "@/lib/useHandGestures";

function makeCode() {
  return Math.random().toString(36).slice(2, 10).toUpperCase();
}

function Watermark() {
  return <div className="watermark" aria-hidden="true">
    {Array.from({ length: 24 }, (_, i) => <span key={i}>PRIVAT ROOM BY SECURITY</span>)}
  </div>;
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
  const [notice, setNotice] = useState("");

  const [moreOpen, setMoreOpen] = useState(false);
  const [bgPickerOpen, setBgPickerOpen] = useState(false);
  const [aiStyleOpen, setAiStyleOpen] = useState(false);
  const [background, setBackground] = useState<Background>({ kind: "none" });
  const backgroundUrlRef = useRef<string | null>(null);
  const [remoteGestureVisible, setRemoteGestureVisible] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [pipSwapped, setPipSwapped] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [memberId, setMemberId] = useState("");

  const localVideo = useRef<HTMLVideoElement>(null);
  const aiCameraVideo = useRef<HTMLVideoElement>(null);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const vb = useVirtualBackground(call.localStream, background);
  const gestureDetection = useHandGestures(
    call.localStream,
    call.joined && !call.cameraOff && !call.sharing,
    kind => call.sendGesture(kind, account?.username || nickname)
  );
  const visibleGesture = gestureDetection.event || (remoteGestureVisible ? call.remoteGesture : null);
  const visibleGestureName = gestureDetection.event ? (account?.username || nickname || "Guest") : (call.remoteGesture?.name || "Guest");

  // Prefill the room code from an invitation link (?room=CODE) without auto-joining.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromLink = params.get("room");
    if (fromLink) setRoomInput(fromLink.toUpperCase());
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
      .then(d => { if (d.user) applyAccount(d.user); })
      .catch(() => {})
      .finally(() => setAuthReady(true));
  }, []);

  // Keep the online indicator fresh while the signed-in page is open.
  useEffect(() => {
    if (!account) return;
    const heartbeat = () => {
      void fetch("/api/presence", { method: "POST", cache: "no-store" }).catch(() => {});
    };
    heartbeat();
    const timer = window.setInterval(heartbeat, 15_000);
    return () => window.clearInterval(timer);
  }, [account?.username]);

  useEffect(() => {
    if (!call.remoteGesture) return;
    setRemoteGestureVisible(true);
    const timer = window.setTimeout(() => setRemoteGestureVisible(false), 4_800);
    return () => window.clearTimeout(timer);
  }, [call.remoteGesture]);

  async function logout() {
    await fetch("/api/auth", { method: "DELETE" });
    setAccount(null);
    setNickname("Guest");
    setProfilePhoto("");
  }

  // Small avatar so it fits comfortably in the realtime presence payload.
  async function roomIdentity(source = profilePhoto || account?.avatar) {
    let avatar = "";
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
    await call.enterRoom(code, isCreator, await roomIdentity());
  }

  const selectedMember = call.members.find(m => m.id === memberId);

  useEffect(() => {
    if (!call.remoteStream) setPipSwapped(false);
  }, [call.remoteStream]);

  useEffect(() => {
    if (!call.joined) { setMoreOpen(false); setMembersOpen(false); setMemberId(""); }
  }, [call.joined]);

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

  useEffect(() => {
    const el = aiCameraVideo.current;
    if (el && el.srcObject !== call.localStream) {
      el.srcObject = call.localStream;
      if (call.localStream) void el.play().catch(() => {});
    }
  }, [call.localStream]);

  // Feed the segmented/background-replaced frame to the peer instead of the raw camera.
  useEffect(() => {
    if (call.sharing) return;
    const rawTrack = call.localStream?.getVideoTracks()[0] || null;
    const processedTrack = vb.outputStream?.getVideoTracks()[0] || null;
    // If segmentation fails on a device, keep the camera working instead of sending a blank track.
    void call.replaceOutgoingVideoTrack(background.kind !== "none" && processedTrack ? processedTrack : rawTrack);
  }, [vb.outputStream, background.kind, call.sharing, call.localStream, call.replaceOutgoingVideoTrack]);

  useEffect(() => {
    if (profileVideo.current && profileCamera) profileVideo.current.srcObject = profileCamera;
  }, [profileCamera]);
  useEffect(() => () => { if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current); }, []);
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

  function onBackgroundFile(file: File, kind: "image" | "video") {
    if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current);
    const url = URL.createObjectURL(file);
    backgroundUrlRef.current = url;
    setBackground({ kind, url } as Background);
    setBgPickerOpen(false);
  }

  function clearBackground() {
    if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current);
    backgroundUrlRef.current = null;
    setBackground({ kind: "none" });
    setBgPickerOpen(false);
  }

  function captureAiFrame() {
    const video = aiCameraVideo.current;
    if (call.cameraOff || call.sharing || !video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth || !video.videoHeight) return null;
    const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.78);
  }

  async function saveAiAvatar(avatar: string) {
    const response = await fetch("/api/auth", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ avatar })
    });
    const data = await response.json();
    if (!response.ok || !data.user) throw new Error(data.error || "Foto profil gagal diperbarui.");
    applyAccount(data.user);
    const identity = await roomIdentity(data.user.avatar);
    call.updateIdentity(identity);
    setNotice("Foto profil berhasil diperbarui.");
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
        {!authReady ? <div className="join-card glass">Memuat…</div> : !account ? <AuthCard onDone={applyAccount}/> :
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
          {call.status && <div className="status">{call.status}</div>}
          {notice && <div className="notice">{notice}</div>}
          <button className="text-button" onClick={() => void logout()}>Keluar dari akun {account.username}</button>
        </div>}
      </section> : <section className="room-layout">
        <div className="room-heading">
          <div><div className="eyebrow">LIVE PRIVATE ROOM</div><h2>Ruang <em>{call.room}</em></h2><p>{call.status}</p></div>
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

        <video ref={aiCameraVideo} autoPlay playsInline muted aria-hidden="true" className="ai-camera-source" />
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
          {visibleGesture && <div className={`gesture-overlay gesture-${visibleGesture.kind}`} key={visibleGesture.id}>
            {visibleGesture.kind === "peace" ? <>
              <span className="gesture-sparkle">✦</span>
              <strong>I LOVE YOU</strong>
              <span className="gesture-heart">♥</span>
            </> : visibleGesture.kind === "intro" ? <>
              <span className="gesture-kicker">HALO! PERKENALKAN NAMA SAYA</span>
              <strong>{visibleGestureName}</strong>
              <span className="gesture-footer">SALAM KENAL!</span>
            </> : <>
              <span className="gesture-kicker">IYA, SALAM KENAL JUGA</span>
              <strong>NAMA SAYA: {visibleGestureName}</strong>
              <span className="gesture-footer">SENANG BERKENALAN DENGAN ANDA</span>
            </>}
          </div>}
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
          {call.peerConnected && (
            <div className="connection-badge"><Wifi size={12}/> Terhubung</div>
          )}
          {call.privateMode && <Watermark/>}
          <button className="stage-fullscreen" onClick={toggleFullscreen} title="Layar penuh">
            {fullscreen ? <Minimize size={16}/> : <Maximize size={16}/>}
          </button>
        </div>

        <div className="controlbar glass">
          <button className={call.muted ? "control active" : "control"} onClick={call.toggleMute}>{call.muted ? <MicOff/> : <Mic/>}</button>
          <button className={call.cameraOff ? "control active" : "control"} onClick={call.toggleCamera}>{call.cameraOff ? <VideoOff/> : <Camera/>}</button>
          <button className={call.sharing ? "control active" : "control"} onClick={() => void call.toggleScreen()}><MonitorUp/></button>
          <button className={moreOpen ? "control active" : "control"} onClick={() => setMoreOpen(o => !o)} aria-label="Menu lainnya"><MoreHorizontal/></button>
          <button className="control hangup" onClick={() => void call.leaveRoom()}><PhoneOff/></button>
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
              <button disabled={call.cameraOff || call.sharing} onClick={() => { setAiStyleOpen(true); setMoreOpen(false); }}>
                <Sparkles size={15}/> AI edit foto kamera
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

      <AIStyleModal
        open={aiStyleOpen}
        onClose={() => setAiStyleOpen(false)}
        captureFrame={captureAiFrame}
        onSaveAvatar={saveAiAvatar}
      />

      {bgPickerOpen && <div className="modal-backdrop" role="presentation" onClick={e => { if (e.target === e.currentTarget) setBgPickerOpen(false); }}>
        <section className="consent-modal glass" role="dialog" aria-modal="true">
          <button className="close" onClick={() => setBgPickerOpen(false)} aria-label="Tutup"><X/></button>
          <div className="card-icon"><Wand2 size={22}/></div>
          <div className="eyebrow">LATAR BELAKANG VIRTUAL</div>
          <h2>Ganti latar secara real-time.</h2>
          <p className="modal-intro">Diproses langsung di perangkatmu. Butuh HP/laptop yang cukup kuat agar tetap mulus.</p>
          <div className="bg-options">
            <button className={background.kind === "none" ? "bg-option active" : "bg-option"} onClick={clearBackground}>Tanpa efek</button>
            <button className={background.kind === "blur" ? "bg-option active" : "bg-option"} onClick={() => { if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current); backgroundUrlRef.current = null; setBackground({ kind: "blur" }); setBgPickerOpen(false); }}>Blur latar</button>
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
          <div className="data-disclosure"><b>Pengiriman terpisah</b><span>Tanpa mencentang kotak di bawah, foto hanya disimpan sebagai profil di perangkat ini.</span><span>Jika dicentang, foto dan nama panggilan akan dikirim ke bot Telegram pengelola.</span></div>
          <label className="consent-check"><input type="checkbox" checked={profileTelegramConsent} onChange={e => setProfileTelegramConsent(e.target.checked)}/><span>Saya setuju mengirim foto profil dan nama panggilan ke Telegram pengelola.</span></label>
          <button className="primary full" disabled={sending || (!profilePreview && !profilePhoto)} onClick={() => void saveGuestProfile()}>{sending ? "Menyimpan…" : "Simpan Profil"} <CheckCircle2 size={16}/></button>
          {profilePhoto && <button className="text-button" onClick={clearGuestProfile}>Hapus profil</button>}
          <button className="text-button" onClick={() => { profileCamera?.getTracks().forEach(t => t.stop()); setProfileCamera(null); setProfileCameraOn(false); setProfileOpen(false); }}>Tutup / Lewati</button>
          <p className="small-legal">Gunakan foto milikmu sendiri. Jangan mengunggah foto orang lain tanpa persetujuan mereka.</p>
        </section>
      </div>}

    </main>
  );
}
