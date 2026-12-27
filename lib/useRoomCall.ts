"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

export type ChatMessage = {
  id: string;
  name: string;
  text: string;
  time: string;
  mine: boolean;
  avatar: string;
};

export type Pending = { userId: string; username: string; avatar: string };

export type Member = { id: string; userId: string; name: string; avatar: string; joinedAt: number; isMe: boolean; silent?: boolean };

/** Hidden gesture overlay events exchanged over the signaling channel. */
export type GestureKind = "rain" | "hearts" | "laser" | "love" | "intro" | "greet";
export type GestureEvent = { kind: GestureKind; name: string };

export type RoomIdentity = { name: string; avatar: string; silent?: boolean; userId?: string };

type QualityPreset = { width: number; height: number; frameRate: number; maxBitrate: number };

const QUALITY_NORMAL: QualityPreset = { width: 1280, height: 720, frameRate: 30, maxBitrate: 1_500_000 };
const QUALITY_SAVER: QualityPreset = { width: 320, height: 240, frameRate: 15, maxBitrate: 150_000 };

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    ...(process.env.NEXT_PUBLIC_TURN_URL
      ? [{
          urls: process.env.NEXT_PUBLIC_TURN_URL,
          username: process.env.NEXT_PUBLIC_TURN_USERNAME || "",
          credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || ""
        }]
      : [])
  ]
};

/**
 * Handles the WebRTC peer connection (with the "perfect negotiation" pattern
 * so two guests connecting at almost the same time don't collide and silently
 * fail to show each other's video), screen sharing, data-saver mode, and
 * room chat stored server-side (so messages survive a refresh and
 * both guests actually see the same history instead of per-browser state).
 */

/** Discord-style join/leave chime via WebAudio — no audio assets to load. */
let sharedCtx: AudioContext | null = null;
function playTone(freq: number, start: number, dur: number, gainPeak = 0.16) {
  try {
    sharedCtx = sharedCtx || new (window.AudioContext || (window as any).webkitAudioContext)();
    const ctx = sharedCtx;
    if (ctx.state === "suspended") void ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const t0 = ctx.currentTime + start;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  } catch {}
}
/** Someone joined: bright rising two-note chime (Discord-like). */
function playJoinSound() { playTone(659.25, 0, 0.18); playTone(987.77, 0.09, 0.28); }
/** Someone left: soft falling two-note chime. */
function playLeaveSound() { playTone(587.33, 0, 0.18); playTone(392, 0.09, 0.3); }


/** Soundboard clips, synthesized live with WebAudio (no audio files). */
export const SOUND_CLIPS = ["applause", "drumroll", "tada", "boing", "record-scratch"] as const;
export type SoundClip = (typeof SOUND_CLIPS)[number];

function noiseBuffer(ctx: AudioContext, seconds: number) {
  const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * seconds)), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export function playSoundClip(clip: string) {
  try {
    sharedCtx = sharedCtx || new (window.AudioContext || (window as any).webkitAudioContext)();
    const ctx = sharedCtx;
    if (ctx.state === "suspended") void ctx.resume();
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    const tone = (freq: number, t0: number, dur: number, type: OscillatorType = "sine", peak = 0.22, slideTo?: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g).connect(master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    };
    const noise = (t0: number, dur: number, peak = 0.18, freq = 1800) => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx, dur + 0.1);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter).connect(g).connect(master);
      src.start(t0);
      src.stop(t0 + dur + 0.1);
    };
    switch (clip) {
      case "applause":
        for (let i = 0; i < 22; i++) noise(now + Math.random() * 1.1, 0.07, 0.1 + Math.random() * 0.1, 1200 + Math.random() * 1600);
        break;
      case "drumroll":
        for (let t = 0; t < 1.4; t += 0.055) noise(now + t, 0.05, 0.12, 500);
        noise(now + 1.45, 0.35, 0.3, 300);
        tone(180, now + 1.45, 0.3, "sine", 0.25);
        break;
      case "tada":
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, now + i * 0.11, 0.5, "triangle", 0.2));
        break;
      case "boing":
        tone(140, now, 0.45, "sine", 0.3, 420);
        tone(420, now + 0.22, 0.4, "sine", 0.22, 110);
        break;
      case "record-scratch":
        [0, 0.16, 0.34].forEach((off, i) => noise(now + off, 0.14, 0.28, i % 2 ? 900 : 2400));
        break;
    }
  } catch {}
}

export function useRoomCall() {
  const [joined, setJoined] = useState(false);
  const [room, setRoom] = useState("");
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [peerConnected, setPeerConnected] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [displayStream, setDisplayStream] = useState<MediaStream | null>(null);
  const [dataSaver, setDataSaver] = useState(false);
  const [status, setStatus] = useState("Buat ruang privat atau gabung dengan kode.");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const peerIdRef = useRef("");
  const [waiting, setWaiting] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [ownerId, setOwnerId] = useState("");
  const [requireApproval, setRequireApproval] = useState(true);
  const [privateMode, setPrivateMode] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [isSilent, setIsSilent] = useState(false);
  const [isWatching, setIsWatching] = useState(false);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const facingRef = useRef<"user" | "environment">("user");
  const prevMemberIdsRef = useRef<Set<string>>(new Set());
  const memberSeededRef = useRef(false);
  const watchingRef = useRef(false);
  const [gestureEvent, setGestureEvent] = useState<GestureEvent | null>(null);
  const [reactionEvent, setReactionEvent] = useState<{ emoji: string; seq: number } | null>(null);
  const [boardEvent, setBoardEvent] = useState<{ stroke: { pts: [number, number][]; color: string; width: number } | null; clear: boolean; seq: number } | null>(null);
  const [gameEvent, setGameEvent] = useState<{ move: unknown; reset: boolean; seq: number } | null>(null);
  const gestureSeqRef = useRef(0);
  const reactionSeqRef = useRef(0);
  const boardSeqRef = useRef(0);
  const gameSeqRef = useRef(0);
  const roomRef = useRef("");
  const sessionRef = useRef(0);
  const channelKeyRef = useRef("");
  const pollRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const identityRef = useRef<{ name: string; avatar: string; userId: string; silent: boolean }>({ name: "", avatar: "", userId: "", silent: false });

  const idRef = useRef(Math.random().toString(36).slice(2));
  const politeRef = useRef(true);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<ReturnType<NonNullable<typeof supabase>["channel"]> | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const outgoingVideoTrackRef = useRef<MediaStreamTrack | null>(null);
  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteDescSetRef = useRef(false);
  const dataSaverRef = useRef(false);

  const sendSignal = useCallback((payload: Record<string, unknown>) => {
    if (!channelRef.current) return;
    void channelRef.current.send({
      type: "broadcast",
      event: "signal",
      payload: { from: idRef.current, ...payload }
    });
  }, []);

  const applyQuality = useCallback(async (preset: QualityPreset) => {
    const track = camStreamRef.current?.getVideoTracks()[0];
    if (track) {
      try {
        await track.applyConstraints({
          width: { ideal: preset.width },
          height: { ideal: preset.height },
          frameRate: { ideal: preset.frameRate }
        });
      } catch {
        // Some cameras reject constraint changes mid-stream; safe to ignore.
      }
    }
    const sender = pcRef.current?.getSenders().find(s => s.track?.kind === "video");
    if (sender) {
      try {
        const params = sender.getParameters();
        params.encodings = params.encodings?.length ? params.encodings : [{}];
        params.encodings[0].maxBitrate = preset.maxBitrate;
        await sender.setParameters(params);
      } catch {
        // setParameters can throw if no encodings are negotiated yet; safe to ignore.
      }
    }
  }, []);

  function createPeer() {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection(ICE_SERVERS);
    const incoming = new MediaStream();

    pc.ontrack = event => {
      event.streams[0]?.getTracks().forEach(track => incoming.addTrack(track));
      setRemoteStream(new MediaStream(incoming.getTracks()));
    };
    pc.onconnectionstatechange = () => {
      setPeerConnected(pc.connectionState === "connected");
      if (pc.connectionState === "connected") setStatus("Terhubung. Panggilan berjalan lancar.");
      if (pc.connectionState === "disconnected") setStatus("Koneksi peserta lain terputus sementara…");
      if (pc.connectionState === "failed") setStatus("Koneksi gagal. Coba keluar dan gabung ulang.");
    };
    pc.onicecandidate = event => {
      if (event.candidate) sendSignal({ candidate: event.candidate.toJSON() });
    };
    pc.onnegotiationneeded = async () => {
      try {
        makingOfferRef.current = true;
        await pc.setLocalDescription();
        sendSignal({ description: pc.localDescription });
      } catch (err) {
        console.error("negotiation error", err);
      } finally {
        makingOfferRef.current = false;
      }
    };

    pcRef.current = pc;

    if (!watchingRef.current) {
      const stream = camStreamRef.current;
      stream?.getTracks().forEach(track => {
        // Keep screen share / virtual background if it was turned on before the peer arrived.
        const outgoing = track.kind === "video"
          ? displayStreamRef.current?.getVideoTracks()[0] ?? outgoingVideoTrackRef.current ?? track
          : track;
        pc.addTrack(outgoing, stream);
      });
    }
    // Silent watcher: no local tracks at all — the peer's media arrives via
    // ontrack and plays receive-only. Nothing of the developer is sent.
    return pc;
  }

  function resetPeer() {
    pcRef.current?.close();
    pcRef.current = null;
    pendingCandidatesRef.current = [];
    remoteDescSetRef.current = false;
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    setRemoteStream(null);
    setPeerConnected(false);
  }

  async function handleSignal(payload: any) {
    if (payload.from === idRef.current) return;
    const pc = createPeer();
    try {
      if (payload.description) {
        const description = payload.description as RTCSessionDescriptionInit;
        const offerCollision =
          description.type === "offer" &&
          (makingOfferRef.current || pc.signalingState !== "stable");
        ignoreOfferRef.current = !politeRef.current && offerCollision;
        if (ignoreOfferRef.current) return;

        await pc.setRemoteDescription(description);
        remoteDescSetRef.current = true;
        for (const candidate of pendingCandidatesRef.current.splice(0)) {
          try { await pc.addIceCandidate(candidate); } catch {}
        }
        if (description.type === "offer") {
          await pc.setLocalDescription();
          sendSignal({ description: pc.localDescription });
        }
      } else if (payload.candidate) {
        if (!remoteDescSetRef.current) {
          pendingCandidatesRef.current.push(payload.candidate);
        } else {
          try {
            await pc.addIceCandidate(payload.candidate);
          } catch (err) {
            if (!ignoreOfferRef.current) console.error("ICE add error", err);
          }
        }
      }
    } catch (err) {
      console.error("signal handling error", err);
    }
  }

  async function startMedia() {
    if (camStreamRef.current) return camStreamRef.current;
    const preset = dataSaverRef.current ? QUALITY_SAVER : QUALITY_NORMAL;
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: facingRef.current,
        width: { ideal: preset.width },
        height: { ideal: preset.height },
        frameRate: { ideal: preset.frameRate }
      },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    camStreamRef.current = stream;
    outgoingVideoTrackRef.current = stream.getVideoTracks()[0] ?? null;
    setLocalStream(stream);
    return stream;
  }

  async function api(body: Record<string, unknown>) {
    const res = await fetch("/api/room", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: roomRef.current, ...body })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Permintaan gagal.");
    return data;
  }

  async function dropChannel() {
    const channel = channelRef.current;
    channelRef.current = null;
    channelKeyRef.current = "";
    peerIdRef.current = "";
    resetPeer();
    setMembers([]);
    if (channel) await supabase?.removeChannel(channel);
  }

  /** Joins the signaling channel. The key is only handed out to accepted members. */
  async function connect(key: string) {
    if (!supabase) return;
    await dropChannel();
    channelKeyRef.current = key;
    const channel = supabase.channel(`private-room-${key}`, {
      config: { broadcast: { self: false }, presence: { key: idRef.current } }
    });
    channelRef.current = channel;
    channel.on("broadcast", { event: "signal" }, ({ payload }: any) => {
      if (channelRef.current === channel) void handleSignal(payload);
    });
    channel.on("broadcast", { event: "gesture" }, ({ payload }: any) => {
      if (channelRef.current !== channel) return;
      if (payload?.from === idRef.current) return;
      const kind = payload?.kind;
      if (kind === "love" || kind === "intro" || kind === "greet" || kind === "rain" || kind === "hearts" || kind === "laser") {
        gestureSeqRef.current += 1;
        setGestureEvent({ kind, name: String(payload.name || "Guest").slice(0, 40) });
      }
    });
    // v7: floating reactions, shared whiteboard strokes, mini-game moves,
    // and soundboard clips all ride the same broadcast channel.
    channel.on("broadcast", { event: "reaction" }, ({ payload }: any) => {
      if (channelRef.current !== channel) return;
      if (payload?.from === idRef.current) return;
      const emoji = String(payload?.emoji || "");
      if (["❤️", "🔥", "👏", "😂"].includes(emoji)) {
        reactionSeqRef.current += 1;
        setReactionEvent({ emoji, seq: reactionSeqRef.current });
      }
    });
    channel.on("broadcast", { event: "board" }, ({ payload }: any) => {
      if (channelRef.current !== channel) return;
      if (payload?.from === idRef.current) return;
      boardSeqRef.current += 1;
      setBoardEvent({ stroke: payload?.stroke || null, clear: !!payload?.clear, seq: boardSeqRef.current });
    });
    channel.on("broadcast", { event: "game" }, ({ payload }: any) => {
      if (channelRef.current !== channel) return;
      if (payload?.from === idRef.current) return;
      gameSeqRef.current += 1;
      setGameEvent({ move: payload?.move ?? null, reset: !!payload?.reset, seq: gameSeqRef.current });
    });
    channel.on("broadcast", { event: "sound" }, ({ payload }: any) => {
      if (channelRef.current !== channel) return;
      if (payload?.from === idRef.current) return;
      const clip = String(payload?.clip || "");
      if ((SOUND_CLIPS as readonly string[]).includes(clip)) playSoundClip(clip);
    });
    channel.on("presence", { event: "sync" }, () => {
      if (channelRef.current !== channel) return;
      const state = channel.presenceState() as Record<string, any[]>;
      const all: Member[] = Object.entries(state)
        .map(([id, metas]) => ({
          id,
          userId: String(metas[0]?.userId || ""),
          name: String(metas[0]?.name || "Guest"),
          avatar: String(metas[0]?.avatar || ""),
          joinedAt: Number(metas[0]?.joinedAt || 0),
          isMe: id === idRef.current,
          silent: !!metas[0]?.silent
        }))
        .sort((a, b) => a.joinedAt - b.joinedAt);
      // Silent observers (the developer watching invisibly) are hidden from
      // everyone except themselves: they never appear in member lists, and
      // a silent client never treats a silent peer as its call partner.
      const list = all.filter(m => m.isMe || !m.silent);
      setMembers(list);
      // Discord-style sounds: chime when a visible participant arrives or
      // leaves. First sync only seeds the baseline (no sound for people
      // who were already there when you joined). Silent watchers and
      // yourself never trigger a sound.
      const visibleIds = new Set(list.filter(m => !m.isMe).map(m => m.id));
      if (memberSeededRef.current) {
        let arrived = false;
        let left = false;
        visibleIds.forEach(id => { if (!prevMemberIdsRef.current.has(id)) arrived = true; });
        prevMemberIdsRef.current.forEach(id => { if (!visibleIds.has(id)) left = true; });
        if (arrived) playJoinSound();
        if (left) playLeaveSound();
      }
      prevMemberIdsRef.current = visibleIds;
      memberSeededRef.current = true;

      const others = all.filter(m => !m.isMe && !m.silent);
      if (peerIdRef.current && !others.some(m => m.id === peerIdRef.current)) {
        peerIdRef.current = "";
        resetPeer();
        setStatus("Peserta lain keluar. Menunggu peserta…");
      }
      const peer = others[0];
      if (peer && !peerIdRef.current) {
        peerIdRef.current = peer.id;
        // Exactly one side must be "polite", decided the same way on both devices.
        politeRef.current = idRef.current > peer.id;
        setStatus(`${peer.name} sudah masuk. Menghubungkan video…`);
        createPeer();
      }
    });
    channel.subscribe(async state => {
      if (state === "SUBSCRIBED" && channelRef.current === channel) {
        await channel.track({ ...identityRef.current, silent: !!identityRef.current.silent, joinedAt: Date.now() });
      }
    });
  }

  async function exit(message: string) {
    sessionRef.current++;
    clearTimeout(pollRef.current);
    roomRef.current = "";
    await dropChannel();
    displayStreamRef.current?.getTracks().forEach(t => t.stop());
    displayStreamRef.current = null;
    camStreamRef.current?.getTracks().forEach(t => t.stop());
    camStreamRef.current = null;
    outgoingVideoTrackRef.current = null;
    setLocalStream(null);
    setDisplayStream(null);
    setJoined(false);
    setWaiting(false);
    setSharing(false);
    setMessages([]);
    setPending([]);
    setIsAdmin(false);
    setPrivateMode(false);
    setIsSilent(false);
    setIsWatching(false);
    watchingRef.current = false;
    memberSeededRef.current = false;
    prevMemberIdsRef.current = new Set();
    setGestureEvent(null);
    setStatus(message);
  }

  /** Asks the server for the room state, then schedules the next check. */
  async function sync(session: number) {
    clearTimeout(pollRef.current);
    if (session !== sessionRef.current) return;
    try {
      const res = await fetch(`/api/room?code=${roomRef.current}`, { cache: "no-store" });
      const data = await res.json();
      if (session !== sessionRef.current) return;
      if (res.status === 401 || res.status === 404) return void exit(data.error);
      if (res.ok) {
        if (data.status === "declined") return void exit("Permintaan masuk kamu ditolak admin.");
        if (data.status === "kicked") return void exit("Anda di-kick dari ruang oleh admin.");
        if (data.status === "kicked_silent") return void exit("Buat ruang privat atau gabung dengan kode.");
        if (data.status === "left") return void exit("Kamu sudah tidak ada di ruang ini.");
        if (data.status === "closed") return void exit("Ruang ini telah ditutup.");
        if (data.status === "accepted") {
          identityRef.current.userId = data.me;
          setWaiting(false);
          setJoined(true);
          setIsAdmin(data.isAdmin);
          setIsSilent(!!data.isSilent);
          setOwnerId(data.owner);
          setRequireApproval(data.requireApproval);
          setPrivateMode(data.privateMode);
          setPending(data.pending);
          setMessages(data.messages.map((row: any) => ({
            id: row.id,
            name: row.name,
            text: row.body,
            time: new Date(row.created_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
            mine: row.sender_id === data.me,
            avatar: data.avatars[row.sender_id] || ""
          })));
          if (data.channelKey !== channelKeyRef.current) {
            setStatus(`Terhubung ke ruang ${roomRef.current}. Menunggu peserta lain…`);
            await connect(data.channelKey);
          }
        }
      }
    } catch {
      // Temporary network problem: try again on the next tick.
    }
    if (session === sessionRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = setTimeout(() => void sync(session), 2000);
    }
  }

  const enterRoom = useCallback(async (code: string, isCreator: boolean, me: RoomIdentity) => {
    if (!supabase) {
      setStatus("Atur NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY terlebih dahulu.");
      return;
    }
    const normalized = code.trim().toUpperCase();
    if (!normalized) return;
    setBusy(true);
    try {
      await startMedia();
      roomRef.current = normalized;
      identityRef.current = { name: me.name, avatar: me.avatar, userId: me.userId || "", silent: !!me.silent };
      setRoom(normalized);
      const result = await api({ action: isCreator ? "create" : "join", avatar: me.avatar, silent: !!me.silent });
      const session = ++sessionRef.current;
      if (result.status === "pending") {
        setWaiting(true);
        setStatus("Menunggu persetujuan admin ruang…");
      }
      await sync(session);
    } catch (error) {
      await exit(error instanceof Error ? error.message : "Tidak dapat memulai kamera/mikrofon.");
    } finally {
      setBusy(false);
    }
  }, []);

  /**
   * Silent watcher join (developer panel): joins the room WITHOUT camera or
   * microphone, as an invisible receive-only observer. The server marks the
   * member silent (developer session required), and presence hides them
   * from the real participants.
   */
  const enterRoomSilent = useCallback(async (code: string, name: string) => {
    if (!supabase) {
      setStatus("Atur NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY terlebih dahulu.");
      return;
    }
    const normalized = code.trim().toUpperCase();
    if (!normalized) return;
    setBusy(true);
    try {
      watchingRef.current = true;
      setIsWatching(true);
      roomRef.current = normalized;
      identityRef.current = { name: name || "developer", avatar: "", userId: "", silent: true };
      setRoom(normalized);
      const result = await api({ action: "join", avatar: "", silent: true });
      const session = ++sessionRef.current;
      if (result.status === "pending") {
        setWaiting(true);
        setStatus("Menunggu persetujuan admin ruang…");
      }
      await sync(session);
    } catch (error) {
      watchingRef.current = false;
      setIsWatching(false);
      await exit(error instanceof Error ? error.message : "Gagal masuk mode senyap.");
    } finally {
      setBusy(false);
    }
  }, []);

  const leaveRoom = useCallback(async () => {
    await api({ action: "leave" }).catch(() => {});
    await exit("Kamu telah keluar dari ruang.");
  }, []);

  /** Admin actions and chat: send, then refresh right away. */
  const roomAction = useCallback(async (body: Record<string, unknown>) => {
    try {
      await api(body);
      await sync(sessionRef.current);
      return true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Permintaan gagal.");
      return false;
    }
  }, []);

  const toggleMute = useCallback(() => {
    camStreamRef.current?.getAudioTracks().forEach(t => (t.enabled = muted));
    setMuted(m => !m);
  }, [muted]);


  /**
   * Flip front <-> back camera. Gets a fresh video track from the other
   * facing mode, swaps it into the live peer connection (and into the
   * virtual-background pipeline via localStream), and stops the old track.
   * Silent watchers have no camera, so this is a no-op for them.
   */
  const flipCamera = useCallback(async () => {
    if (watchingRef.current || !camStreamRef.current) return;
    const next: "user" | "environment" = facingRef.current === "user" ? "environment" : "user";
    try {
      const preset = dataSaverRef.current ? QUALITY_SAVER : QUALITY_NORMAL;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: next, width: { ideal: preset.width }, height: { ideal: preset.height }, frameRate: { ideal: preset.frameRate } },
        audio: false
      });
      const newTrack = stream.getVideoTracks()[0];
      if (!newTrack) { stream.getTracks().forEach(t => t.stop()); return; }
      const oldTrack = camStreamRef.current.getVideoTracks()[0];
      // Rebuild the camera stream: keep the mic track, swap the video track.
      const combined = new MediaStream([
        ...camStreamRef.current.getAudioTracks(),
        newTrack
      ]);
      camStreamRef.current = combined;
      outgoingVideoTrackRef.current = newTrack;
      facingRef.current = next;
      setFacingMode(next);
      setLocalStream(combined);
      if (oldTrack && oldTrack !== newTrack) {
        if (!sharing) {
          const sender = pcRef.current?.getSenders().find(sd => sd.track?.kind === "video");
          if (sender) { try { await sender.replaceTrack(newTrack); } catch {} }
        }
        oldTrack.stop();
      }
      setStatus(next === "environment" ? "Kamera belakang aktif." : "Kamera depan aktif.");
    } catch {
      setStatus("Kamera lawan tidak tersedia di perangkat ini.");
    }
  }, [sharing]);

  const toggleCamera = useCallback(() => {
    camStreamRef.current?.getVideoTracks().forEach(t => (t.enabled = cameraOff));
    setCameraOff(c => !c);
  }, [cameraOff]);

  const toggleScreen = useCallback(async () => {
    if (!joined) return;
    try {
      if (!sharing) {
        const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        const track = display.getVideoTracks()[0];
        displayStreamRef.current = display;
        setDisplayStream(display);
        const sender = pcRef.current?.getSenders().find(s => s.track?.kind === "video");
        if (sender) await sender.replaceTrack(track);
        track.onended = () => void stopScreenShare();
        setSharing(true);
      } else {
        await stopScreenShare();
      }
    } catch {
      setStatus("Berbagi layar dibatalkan atau tidak didukung browser ini.");
    }
  }, [joined, sharing]);

  async function stopScreenShare() {
    const camTrack = outgoingVideoTrackRef.current ?? camStreamRef.current?.getVideoTracks()[0];
    const sender = pcRef.current?.getSenders().find(s => s.track?.kind === "video");
    if (camTrack && sender) {
      try { await sender.replaceTrack(camTrack); } catch {}
    }
    displayStreamRef.current?.getTracks().forEach(t => t.stop());
    displayStreamRef.current = null;
    setDisplayStream(null);
    setSharing(false);
  }

  const toggleDataSaver = useCallback(async () => {
    const next = !dataSaver;
    dataSaverRef.current = next;
    setDataSaver(next);
    await applyQuality(next ? QUALITY_SAVER : QUALITY_NORMAL);
  }, [dataSaver, applyQuality]);

  /** Swap the track actually sent to the peer (used by virtual background). */
  const replaceOutgoingVideoTrack = useCallback(async (track: MediaStreamTrack | null) => {
    outgoingVideoTrackRef.current = track;
    const sender = pcRef.current?.getSenders().find(s => s.track?.kind === "video");
    if (sender && !sharing) {
      try { await sender.replaceTrack(track); } catch {}
    }
  }, [sharing]);

  /** Broadcast a floating reaction emoji to the other side. */
  const sendReaction = useCallback((emoji: string) => {
    if (!channelRef.current) return;
    void channelRef.current.send({ type: "broadcast", event: "reaction", payload: { from: idRef.current, emoji } });
    reactionSeqRef.current += 1;
    setReactionEvent({ emoji, seq: reactionSeqRef.current });
  }, []);

  /** Broadcast a whiteboard stroke (or a clear command) to the other side. */
  const sendBoard = useCallback((stroke: { pts: [number, number][]; color: string; width: number } | null, clear = false) => {
    if (!channelRef.current) return;
    void channelRef.current.send({ type: "broadcast", event: "board", payload: { from: idRef.current, stroke, clear } });
    boardSeqRef.current += 1;
    setBoardEvent({ stroke, clear, seq: boardSeqRef.current });
  }, []);

  /** Broadcast a mini-game move (or a reset) to the other side. */
  const sendGame = useCallback((move: unknown, reset = false) => {
    if (!channelRef.current) return;
    void channelRef.current.send({ type: "broadcast", event: "game", payload: { from: idRef.current, move, reset } });
    gameSeqRef.current += 1;
    setGameEvent({ move, reset, seq: gameSeqRef.current });
  }, []);

  /** Broadcast a soundboard clip so both phones play it together. */
  const sendSound = useCallback((clip: string) => {
    playSoundClip(clip);
    if (!channelRef.current) return;
    void channelRef.current.send({ type: "broadcast", event: "sound", payload: { from: idRef.current, clip } });
  }, []);

  /** Broadcast a hidden gesture overlay event to the other side. */
  const sendGesture = useCallback((kind: GestureEvent["kind"], name: string) => {
    if (!channelRef.current) return;
    void channelRef.current.send({
      type: "broadcast",
      event: "gesture",
      payload: { from: idRef.current, kind, name: (name || "Guest").slice(0, 40) }
    });
    gestureSeqRef.current += 1;
    setGestureEvent({ kind, name: (name || "Guest").slice(0, 40) });
  }, []);

  const sendChat = useCallback(async (text: string, name: string) => {
    const clean = text.trim();
    if (!clean || !roomRef.current) return;
    await roomAction({ action: "message", text: clean, name: name || "Guest" });
  }, [roomAction]);

  useEffect(() => () => {
    sessionRef.current++;
    clearTimeout(pollRef.current);
    pcRef.current?.close();
    camStreamRef.current?.getTracks().forEach(t => t.stop());
    displayStreamRef.current?.getTracks().forEach(t => t.stop());
    if (channelRef.current) void channelRef.current.unsubscribe();
  }, []);

  return {
    joined, room, localStream, remoteStream, peerConnected,
    muted, cameraOff, sharing, displayStream, dataSaver, status, busy, messages,
    myId: idRef.current,
    members, waiting, isAdmin, ownerId, requireApproval, privateMode, pending, isSilent, isWatching, gestureEvent, reactionEvent, boardEvent, gameEvent, roomAction,
    enterRoom, enterRoomSilent, leaveRoom, toggleMute, toggleCamera, flipCamera, facingMode, toggleScreen,
    toggleDataSaver, sendChat, sendGesture, sendReaction, sendBoard, sendGame, sendSound, replaceOutgoingVideoTrack,
    camStreamRef
  };
}
