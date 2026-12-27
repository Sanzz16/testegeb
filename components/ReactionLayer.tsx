"use client";

import { useEffect, useRef, useState } from "react";

type Floater = { id: number; emoji: string; left: number; drift: number; size: number; dur: number };

/**
 * Floating reaction emojis over the call stage (❤️ 🔥 👏 😂).
 * Own taps and the peer's taps both spawn floaters that rise, sway, and
 * fade — pure CSS transforms so low-end phones stay at 60 fps.
 */
export default function ReactionLayer({ event }: { event: { emoji: string; seq: number } | null }) {
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const idRef = useRef(0);
  const lastSeq = useRef(0);

  useEffect(() => {
    if (!event || event.seq === lastSeq.current) return;
    lastSeq.current = event.seq;
    const id = ++idRef.current;
    const f: Floater = {
      id,
      emoji: event.emoji,
      left: 8 + Math.random() * 76,
      drift: (Math.random() * 2 - 1) * 44,
      size: 30 + Math.random() * 22,
      dur: 2.6 + Math.random() * 1.2
    };
    setFloaters(prev => [...prev.slice(-14), f]);
    const t = setTimeout(() => setFloaters(prev => prev.filter(x => x.id !== id)), f.dur * 1000 + 100);
    return () => clearTimeout(t);
  }, [event]);

  if (!floaters.length) return null;
  return (
    <div className="reaction-layer" aria-hidden="true">
      {floaters.map(f => (
        <span
          key={f.id}
          className="reaction-float"
          style={{
            left: `${f.left}%`,
            fontSize: f.size,
            ["--drift" as string]: `${f.drift}px`,
            animationDuration: `${f.dur}s`
          }}
        >
          {f.emoji}
        </span>
      ))}
    </div>
  );
}
