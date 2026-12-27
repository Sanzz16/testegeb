"use client";

import { useEffect, useRef, useState, type ReactNode, type PointerEvent } from "react";

/** WhatsApp-style bottom sheet: springs up, follows the finger, closes on swipe down or backdrop tap. */
export default function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [drag, setDrag] = useState(0);
  const start = useRef<{ y: number; time: number } | null>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (open) { setMounted(true); setDrag(0); return; }
    const timer = setTimeout(() => setMounted(false), 260);
    return () => clearTimeout(timer);
  }, [open]);

  if (!mounted) return null;

  function down(e: PointerEvent) {
    start.current = { y: e.clientY, time: Date.now() };
    moved.current = false;
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!start.current) return;
    const distance = Math.max(0, e.clientY - start.current.y);
    if (distance > 6 && !moved.current) {
      moved.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (moved.current) setDrag(distance);
  }
  function up() {
    if (!start.current) return;
    const speed = drag / Math.max(1, Date.now() - start.current.time);
    start.current = null;
    if (drag > 90 || (drag > 30 && speed > 0.5)) onClose();
    else setDrag(0);
  }

  return (
    <div className={`sheet-backdrop ${open ? "" : "closing"}`} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="sheet" role="dialog" aria-modal="true" aria-label={label}
        style={drag && open ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onClickCapture={e => { if (moved.current) { e.stopPropagation(); moved.current = false; } }}
      >
        <div className="sheet-grabber" />
        {children}
      </div>
    </div>
  );
}
