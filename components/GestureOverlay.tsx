"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { GestureEvent } from "@/lib/useRoomCall";

/**
 * Gesture effect overlays, rendered fullscreen over the call stage.
 * Mirrors the reference video exactly:
 *
 * - 👎👎 both thumbs down  -> "rain":   storm clouds + falling rain
 * - 🫶 heart hands        -> "hearts": giant red heart + floating hearts
 * - 🤘🤘 both horns        -> "laser":  concert light beams
 * - ✌️ peace               -> "love":   I LOVE YOU title card
 * - 🤟 love-you            -> "intro":  HALO / PERKENALKAN NAMA SAYA: <name>
 * - 🤘 horns (one hand)    -> "greet":  SALAM KENAL JUGA card
 *
 * Pure CSS transforms (GPU-light), auto-dismiss, tap to dismiss early.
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
    const dur = event.kind === "rain" || event.kind === "hearts" || event.kind === "laser" ? 5200 : 4200;
    timer.current = setTimeout(() => dismiss(), dur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, seq]);

  function dismiss() {
    clearTimeout(timer.current);
    setLeaving(true);
    setTimeout(() => setVisible(null), 320);
  }

  // Deterministic pseudo-random pieces so re-renders never reshuffle them.
  const rainDrops = useMemo(() => Array.from({ length: 42 }, (_, i) => ({
    left: ((i * 37.7) % 100).toFixed(1),
    delay: (-((i * 1.37) % 1.6)).toFixed(2),
    dur: (0.55 + ((i * 13) % 10) / 22).toFixed(2),
    len: 52 + ((i * 29) % 70)
  })), []);
  const floatHearts = useMemo(() => Array.from({ length: 12 }, (_, i) => ({
    left: 6 + ((i * 23.3) % 86),
    size: 18 + ((i * 17) % 30),
    delay: ((i * 0.43) % 2.4).toFixed(2),
    dur: (3 + ((i * 7) % 20) / 10).toFixed(2)
  })), []);

  if (!visible) return null;

  if (visible.kind === "rain") {
    return (
      <button type="button" className={`gesture-overlay fx-rain ${leaving ? "leaving" : ""}`} onClick={dismiss} aria-label="Efek hujan">
        <span className="rain-clouds" aria-hidden="true" />
        <span className="rain-layer" aria-hidden="true">
          {rainDrops.map((d, i) => (
            <span key={i} className="rain-drop" style={{ left: `${d.left}%`, height: d.len, animationDelay: `${d.delay}s`, animationDuration: `${d.dur}s` }} />
          ))}
        </span>
        <span className="fx-caption">👎👎 HUJAN!</span>
      </button>
    );
  }

  if (visible.kind === "hearts") {
    return (
      <button type="button" className={`gesture-overlay fx-hearts ${leaving ? "leaving" : ""}`} onClick={dismiss} aria-label="Efek hati">
        <span className="giant-heart" aria-hidden="true">❤️</span>
        <span className="float-hearts" aria-hidden="true">
          {floatHearts.map((h, i) => (
            <span key={i} className="float-heart" style={{ left: `${h.left}%`, fontSize: h.size, animationDelay: `${h.delay}s`, animationDuration: `${h.dur}s` }}>❤️</span>
          ))}
        </span>
        <span className="fx-caption">🫶</span>
      </button>
    );
  }

  if (visible.kind === "laser") {
    return (
      <button type="button" className={`gesture-overlay fx-laser ${leaving ? "leaving" : ""}`} onClick={dismiss} aria-label="Efek laser konser">
        <span className="laser-beam lb1" aria-hidden="true" />
        <span className="laser-beam lb2" aria-hidden="true" />
        <span className="laser-beam lb3" aria-hidden="true" />
        <span className="laser-beam lb4" aria-hidden="true" />
        <span className="laser-beam lb5" aria-hidden="true" />
        <span className="fx-caption">🤘🤘</span>
      </button>
    );
  }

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
