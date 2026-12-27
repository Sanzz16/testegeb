"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Eraser, Trash2 } from "lucide-react";

export type BoardStroke = { pts: [number, number][]; color: string; width: number };

const COLORS = ["#c8f36a", "#ff5b66", "#ffd27a", "#7cc7ff", "#ffffff"];

/**
 * Shared whiteboard: draw with finger/mouse, strokes stream to the peer
 * over the signaling channel and render on both screens. Coordinates are
 * normalized (0..1) so different screen sizes match exactly.
 */
export default function SharedBoard({
  remoteEvent,
  onStroke,
  onClear
}: {
  remoteEvent: { stroke: BoardStroke | null; clear: boolean; seq: number } | null;
  onStroke: (s: BoardStroke) => void;
  onClear: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<BoardStroke | null>(null);
  const lastSeq = useRef(0);
  const [color, setColor] = useState(COLORS[0]);

  function fitCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    if (canvas.width !== w || canvas.height !== h) {
      const snapshot = document.createElement("canvas");
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      if (canvas.width && canvas.height) snapshot.getContext("2d")?.drawImage(canvas, 0, 0);
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (ctx && snapshot.width) ctx.drawImage(snapshot, 0, 0, w, h);
    }
  }

  function drawStroke(s: BoardStroke) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || s.pts.length < 1) return;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width * canvas.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    s.pts.forEach(([x, y], i) => {
      const px = x * canvas.width;
      const py = y * canvas.height;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  function clearBoard() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  // Remote strokes/clears from the peer.
  useEffect(() => {
    if (!remoteEvent || remoteEvent.seq === lastSeq.current) return;
    lastSeq.current = remoteEvent.seq;
    fitCanvas();
    if (remoteEvent.clear) clearBoard();
    else if (remoteEvent.stroke) drawStroke(remoteEvent.stroke);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteEvent]);

  useEffect(() => {
    fitCanvas();
    const onResize = () => fitCanvas();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pos(e: PointerEvent): [number, number] {
    const rect = canvasRef.current!.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height))
    ];
  }

  function down(e: PointerEvent) {
    fitCanvas();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drawing.current = { pts: [pos(e)], color, width: 0.006 };
    drawStroke(drawing.current);
  }

  function move(e: PointerEvent) {
    if (!drawing.current) return;
    drawing.current.pts.push(pos(e));
    drawStroke({ pts: drawing.current.pts.slice(-2), color: drawing.current.color, width: drawing.current.width });
  }

  function up() {
    if (!drawing.current) return;
    onStroke(drawing.current);
    drawing.current = null;
  }

  return (
    <div className="shared-board">
      <div className="board-tools">
        {COLORS.map(c => (
          <button key={c} type="button" aria-label={`Warna ${c}`} className={color === c ? "board-color active" : "board-color"}
            style={{ background: c }} onClick={() => setColor(c)} />
        ))}
        <button type="button" className="secondary board-tool" onClick={() => { clearBoard(); onClear(); }}>
          <Trash2 size={14} /> Hapus papan
        </button>
        <span className="board-hint"><Eraser size={12} /> Gambar dengan jari — temanmu melihat langsung</span>
      </div>
      <div className="board-canvas-wrap">
        <canvas ref={canvasRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      </div>
    </div>
  );
}
