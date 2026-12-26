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
export type GestureEvent = { kind: "love" | "intro" | "greet"; name: string };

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
  const [gestureEvent, setGestureEvent] = useState<GestureEvent | null>(null);
  const gestureSeqRef = useRef(0);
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

    const stream = camStreamRef.current;
    stream?.getTracks().forEach(track => {
      // Keep screen share / virtual background if it was turned on before the peer arrived.
      const outgoing = track.kind === "video"
        ? displayStreamRef.current?.getVideoTracks()[0] ?? outgoingVideoTrackRef.current ?? track
        : track;
      pc.addTrack(outgoing, stream);
    });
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
        facingMode: "user",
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
      if (kind === "love" || kind === "intro" || kind === "greet") {
        gestureSeqRef.current += 1;
        setGestureEvent({ kind, name: String(payload.name || "Guest").slice(0, 40) });
      }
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
    members, waiting, isAdmin, ownerId, requireApproval, privateMode, pending, isSilent, gestureEvent, roomAction,
    enterRoom, leaveRoom, toggleMute, toggleCamera, toggleScreen,
    toggleDataSaver, sendChat, sendGesture, replaceOutgoingVideoTrack,
    camStreamRef
  };
}
