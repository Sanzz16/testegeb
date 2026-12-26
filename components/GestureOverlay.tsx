"use client";

import { useEffect, useRef, useState } from "react";
import type { GestureEvent } from "@/lib/useRoomCall";

/**
 * Hidden gesture overlays, rendered fullscreen over the call stage.
 *
 * - ✌️ (peace)      -> "I LOVE YOU" cinematic title card
 * - 🤟 (love-you)   -> "HALO, PERKENALKAN NAMA SAYA: <name> / SALAM KENAL"
 * - 🤘 (horns)      -> reply card "SALAM KENAL JUGA, NAMA SAYA: <name> /
 *                      SENANG BERKENALAN DENGAN ANDA"
 *
 * The name is always the username of the person who made the gesture,
 * filled in automatically. Cards auto-dismiss and can be tapped away.
 * Pure CSS transforms (no heavy libs), so it stays smooth on phones.
 */
export default function GestureOverlay({ event, seq }: { event: GestureEvent | null; seq: number }) {
  const [visible, setVisible] = useState<GestureEvent | null>(null);
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastSeq = useRef(0);

  useEffect(() => {
    if (!event || seq === lastSeq.current) return;
    lastSeq.current = seq;
    clearTimeout(timer.current);
    setLeaving(false);
    setVisible(event);
    timer.current = setTimeout(() => dismiss(), 4200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, seq]);

  function dismiss() {
    clearTimeout(timer.current);
    setLeaving(true);
    setTimeout(() => setVisible(null), 320);
  }

  if (!visible) return null;

  if (visible.kind === "love") {
    return (
      <button type="button" className={`gesture-overlay love ${leaving ? "leaving" : ""}`} onClick={dismiss} aria-label="I love you">
        <span className="love-rays" aria-hidden="true" />
        <span className="love-heart" aria-hidden="true">♥</span>
        <span className="love-text">
          <span className="love-line">I</span>
          <span className="love-line love-big">LOVE</span>
          <span className="love-line">YOU</span>
        </span>
        <span className="love-name">{visible.name}</span>
      </button>
    );
  }

  if (visible.kind === "intro") {
    return (
      <button type="button" className={`gesture-overlay card intro ${leaving ? "leaving" : ""}`} onClick={dismiss} aria-label="Perkenalan">
        <span className="card-badge">🤟</span>
        <span className="card-halo">HALO!</span>
        <span className="card-line">Perkenalkan nama saya</span>
        <span className="card-name">{visible.name}</span>
        <span className="card-sub">Salam kenal 👋</span>
      </button>
    );
  }

  return (
    <button type="button" className={`gesture-overlay card greet ${leaving ? "leaving" : ""}`} onClick={dismiss} aria-label="Balasan salam">
      <span className="card-badge">🤘</span>
      <span className="card-halo">SALAM KENAL JUGA!</span>
      <span className="card-line">Nama saya</span>
      <span className="card-name">{visible.name}</span>
      <span className="card-sub">Senang berkenalan dengan Anda 🤝</span>
    </button>
  );
}
