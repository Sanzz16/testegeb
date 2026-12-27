"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles, X, RefreshCw } from "lucide-react";

/**
 * AI Edit panel: sends the current camera frame to the server, which calls
 * OpenRouter (key lives in the server environment — the user never types a
 * key). The edited still is shown as a live-style overlay on the call stage
 * and can be refreshed frame-by-frame ("real-time" style editing).
 */

const PRESETS = [
  { label: "Cinematic", prompt: "cinematic movie still, dramatic soft lighting, shallow depth of field" },
  { label: "Anime", prompt: "beautiful anime style, vibrant colors, studio ghibli inspired" },
  { label: "3D Pixar", prompt: "3D Pixar animation style character, soft studio light" },
  { label: "Cyberpunk", prompt: "cyberpunk neon city style, pink and blue neon lights" },
  { label: "Retro Film", prompt: "vintage 35mm film photo, warm tones, slight grain" },
  { label: "Fantasy", prompt: "ethereal fantasy painting, glowing magical light, dreamy" }
];

type Props = {
  open: boolean;
  onClose: () => void;
  getFrame: () => string | null;
  onApply: (image: string) => void;
  activeImage: string | null;
  onClear: () => void;
};

export default function AiEditPanel({ open, onClose, getFrame, onApply, activeImage, onClear }: Props) {
  const [prompt, setPrompt] = useState(PRESETS[0].prompt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [model, setModel] = useState("");
  const liveRef = useRef(false);

  async function run(custom?: string) {
    const frame = getFrame();
    if (!frame) { setError("Kamera belum siap. Tunggu sebentar lalu coba lagi."); return; }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/ai-edit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image: frame, prompt: (custom ?? prompt).slice(0, 300) })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "AI Edit gagal.");
      onApply(data.image);
      if (data.model) setModel(data.model);
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI Edit gagal.");
    } finally {
      setBusy(false);
    }
  }

  // "Live" mode: re-edit the current frame every few seconds while enabled.
  useEffect(() => {
    if (!open) return;
    if (!liveRef.current) return;
    const t = setInterval(() => { if (!busy) void run(); }, 6000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, liveRef.current, busy]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="consent-modal glass ai-panel" role="dialog" aria-modal="true" aria-labelledby="ai-title">
        <button className="close" onClick={onClose} aria-label="Tutup"><X /></button>
        <div className="card-icon"><Sparkles size={22} /></div>
        <div className="eyebrow">AI EDIT · OPENROUTER</div>
        <h2 id="ai-title">Edit tampilanmu dengan AI.</h2>
        <p className="modal-intro">Frame kameramu dikirim ke server lalu diedit model gambar. Hasilnya langsung tampil di layar panggilan. Tidak perlu memasukkan API key.</p>

        <label>Gaya cepat</label>
        <div className="ai-presets">
          {PRESETS.map(p => (
            <button key={p.label} type="button" className={prompt === p.prompt ? "bg-option active" : "bg-option"} disabled={busy}
              onClick={() => { setPrompt(p.prompt); void run(p.prompt); }}>
              {p.label}
            </button>
          ))}
        </div>

        <label>Atau tulis gaya sendiri</label>
        <input value={prompt} maxLength={300} onChange={e => setPrompt(e.target.value)} placeholder="mis. lukisan minyak klasik, latar pantai sunset…" />

        {activeImage && <div className="photo-preview"><img src={activeImage} alt="Hasil AI Edit" /><span>Hasil AI Edit terakhir</span></div>}

        <button type="button" className="primary full" disabled={busy} onClick={() => void run()}>
          {busy ? "Mengedit…" : <><Sparkles size={16} /> Edit frame sekarang</>}
        </button>
        <button type="button" className={`secondary full ${liveRef.current ? "live-on" : ""}`} disabled={busy}
          onClick={() => { liveRef.current = !liveRef.current; setError(""); }}>
          <RefreshCw size={15} /> {liveRef.current ? "Mode live: aktif (tap untuk berhenti)" : "Mode live: edit otomatis tiap 6 detik"}
        </button>
        {activeImage && <button type="button" className="text-button" onClick={onClear}>Hapus hasil AI (kembali ke kamera asli)</button>}
        {error && <p className="inline-error">{error}</p>}
        {model && <p className="small-legal">Model: {model}</p>}
        <p className="small-legal">Edit AI memakan kredit OpenRouter server. Gunakan seperlunya.</p>
      </section>
    </div>
  );
}
