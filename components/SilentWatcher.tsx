"use client";

import { useEffect, useRef } from "react";
import { EyeOff, PhoneOff, Users } from "lucide-react";
import { useRoomCall } from "@/lib/useRoomCall";

/**
 * Inline silent watcher for the developer panel.
 * Stays on the developer page: requests the silent-join (server sets the
 * developer session + silent member row), then joins the room receive-only
 * — no camera, no microphone, invisible to participants.
 */
export default function SilentWatcher({ code, username, onClose }: { code: string; username: string; onClose: () => void }) {
  const call = useRoomCall();
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const res = await fetch("/api/developer", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "silentJoin", code })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Gagal join senyap.");
        await call.enterRoomSilent(code, data.username || username || "developer");
      } catch (e) {
        onClose();
        window.alert(e instanceof Error ? e.message : "Gagal join senyap.");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  useEffect(() => {
    if (remoteVideo.current && remoteVideo.current.srcObject !== call.remoteStream) {
      remoteVideo.current.srcObject = call.remoteStream;
    }
  }, [call.remoteStream, call.joined]);

  async function leave() {
    await call.leaveRoom();
    onClose();
  }

  return (
    <div className="watcher glass">
      <div className="watcher-head">
        <span className="watcher-title"><EyeOff size={15} /> Menonton senyap · Ruang {code}</span>
        <span className="silent-note"><EyeOff size={12} /> Peserta tidak bisa melihat kamu</span>
        <button className="secondary danger-outline" onClick={() => void leave()}><PhoneOff size={14} /> Keluar senyap</button>
      </div>
      <div className="watcher-stage">
        <video ref={remoteVideo} autoPlay playsInline />
        {!call.remoteStream && (
          <div className="waiting-overlay">
            <Users size={26} />
            <b>{call.busy ? "Menghubungkan…" : "Menunggu video peserta…"}</b>
            <span>{call.status}</span>
          </div>
        )}
      </div>
      <div className="watcher-meta">
        <span>{call.peerConnected ? "Terhubung — kamu hanya menonton, tidak mengirim video/audio." : call.status}</span>
        <span>{call.members.filter(m => !m.silent).length} peserta terlihat</span>
      </div>
    </div>
  );
}
