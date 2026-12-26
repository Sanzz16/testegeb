"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

export type ChatMessage = {
  id: string;
  name: string;
  text: string;
  time: string;
  mine: boolean;
};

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

function nowLabel() {
  return new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Handles the WebRTC peer connection (with the "perfect negotiation" pattern
 * so two guests connecting at almost the same time don't collide and silently
 * fail to show each other's video), screen sharing, data-saver mode, and
 * room chat backed by a Supabase table (so messages survive a refresh and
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
    return pc;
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

  async function loadHistory(code: string) {
    if (!supabase) return;
    const { data } = await supabase
      .from("room_messages")
      .select("id, sender_id, name, body, created_at")
      .eq("room_code", code)
      .order("created_at", { ascending: true })
      .limit(200);
    if (data) {
      setMessages(
        data.map(row => ({
          id: row.id,
          name: row.name,
          text: row.body,
          time: new Date(row.created_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
          mine: row.sender_id === idRef.current
        }))
      );
    }
  }

  const enterRoom = useCallback(async (code: string, isCreator: boolean) => {
    if (!supabase) {
      setStatus("Atur NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY terlebih dahulu.");
      return;
    }
    const normalized = code.trim().toUpperCase();
    if (!normalized) return;
    setBusy(true);
    politeRef.current = !isCreator;
    try {
      await startMedia();
      setRoom(normalized);
      await loadHistory(normalized);

      const channel = supabase.channel(`private-room-${normalized}`, {
        config: { broadcast: { self: false }, presence: { key: idRef.current } }
      });
      channelRef.current = channel;

      channel.on("broadcast", { event: "signal" }, ({ payload }: any) => void handleSignal(payload));

      if (supabase) {
        channel.on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "room_messages", filter: `room_code=eq.${normalized}` },
          (payload: any) => {
            const row = payload.new;
            setMessages(prev => {
              if (prev.some(m => m.id === row.id)) return prev;
              return [
                ...prev,
                {
                  id: row.id,
                  name: row.name,
                  text: row.body,
                  time: nowLabel(),
                  mine: row.sender_id === idRef.current
                }
              ];
            });
          }
        );
      }

      await channel.subscribe(async state => {
        if (state === "SUBSCRIBED") {
          setJoined(true);
          setStatus(`Terhubung ke ruang ${normalized}. Menunggu peserta lain…`);
          const pc = createPeer();
          const stream = camStreamRef.current;
          stream?.getTracks().forEach(track => pc.addTrack(track, stream));
        }
      });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Tidak dapat memulai kamera/mikrofon.");
    } finally {
      setBusy(false);
    }
  }, []);

  const leaveRoom = useCallback(async () => {
    if (channelRef.current) {
      await channelRef.current.unsubscribe();
      channelRef.current = null;
    }
    pcRef.current?.close();
    pcRef.current = null;
    displayStreamRef.current?.getTracks().forEach(t => t.stop());
    displayStreamRef.current = null;
    camStreamRef.current?.getTracks().forEach(t => t.stop());
    camStreamRef.current = null;
    outgoingVideoTrackRef.current = null;
    pendingCandidatesRef.current = [];
    remoteDescSetRef.current = false;
    setLocalStream(null);
    setRemoteStream(null);
    setDisplayStream(null);
    setJoined(false);
    setPeerConnected(false);
    setSharing(false);
    setMessages([]);
    setStatus("Kamu telah keluar dari ruang.");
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
    const camTrack = camStreamRef.current?.getVideoTracks()[0];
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
    const sender = pcRef.current?.getSenders().find(s => s.track?.kind === "video");
    if (sender && !sharing) {
      try { await sender.replaceTrack(track); } catch {}
    }
  }, [sharing]);

  const sendChat = useCallback(async (text: string, name: string) => {
    const clean = text.trim();
    if (!clean || !room) return;
    if (supabase) {
      await supabase.from("room_messages").insert({
        room_code: room,
        sender_id: idRef.current,
        name: name || "Guest",
        body: clean.slice(0, 2000)
      });
    } else {
      setMessages(prev => [...prev, { id: Math.random().toString(36), name, text: clean, time: nowLabel(), mine: true }]);
    }
  }, [room]);

  useEffect(() => () => {
    pcRef.current?.close();
    camStreamRef.current?.getTracks().forEach(t => t.stop());
    displayStreamRef.current?.getTracks().forEach(t => t.stop());
    if (channelRef.current) void channelRef.current.unsubscribe();
  }, []);

  return {
    joined, room, localStream, remoteStream, peerConnected,
    muted, cameraOff, sharing, displayStream, dataSaver, status, busy, messages,
    myId: idRef.current,
    enterRoom, leaveRoom, toggleMute, toggleCamera, toggleScreen,
    toggleDataSaver, sendChat, replaceOutgoingVideoTrack,
    camStreamRef
  };
}
