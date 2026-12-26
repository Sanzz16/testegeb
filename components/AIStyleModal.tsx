"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Sparkles, X } from "lucide-react";

export default function AIStyleModal({
  open,
  onClose,
  captureFrame,
  onSaveAvatar
}: {
  open: boolean;
  onClose: () => void;
  captureFrame: () => string | null;
  onSaveAvatar: (avatar: string) => Promise<void>;
}) {
  const [style, setStyle] = useState("cinematic movie portrait, warm lighting");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState("");
  const [cost, setCost] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setConsent(false);
      setResult("");
      setCost(null);
      setError("");
    }
  }, [open]);

  if (!open) return null;

  async function generate() {
    setError("");
    setResult("");
    setCost(null);
    if (!consent) return setError("Centang persetujuan sebelum mengirim foto ke layanan AI.");
    const image = captureFrame();
    if (!image) return setError("Kamera belum siap. Pastikan video kamu sedang aktif.");
    setBusy(true);
    try {
      const response = await fetch("/api/ai-style", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image, style })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "AI gagal memproses foto.");
      setResult(data.image);
      setCost(typeof data.costUsd === "number" ? data.costUsd : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI gagal memproses foto.");
    } finally {
      setBusy(false);
    }
  }

  async function saveAsAvatar() {
    if (!result) return;
    setSaving(true);
    setError("");
    try {
      const image = new Image();
      image.src = result;
      await image.decode();
      const scale = Math.min(1, 600 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas tidak tersedia.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const avatar = canvas.toDataURL("image/jpeg", 0.76);
      if (avatar.length > 400_000) throw new Error("Hasil foto masih terlalu besar. Coba generate ulang.");
      await onSaveAvatar(avatar);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Foto profil gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

  return <div className="modal-backdrop" role="presentation" onClick={e => { if (e.target === e.currentTarget && !busy && !saving) onClose(); }}>
    <section className="consent-modal glass ai-style-modal" role="dialog" aria-modal="true" aria-labelledby="ai-style-title">
      <button className="close" onClick={onClose} aria-label="Tutup" disabled={busy || saving}><X/></button>
      <div className="card-icon"><Sparkles size={22}/></div>
      <div className="eyebrow">AI PORTRAIT STUDIO</div>
      <h2 id="ai-style-title">Ubah gaya foto kamu.</h2>
      <p className="modal-intro">Ambil satu jepretan dari kamera, lalu AI membuat versi bergaya. Ini bukan filter video frame-by-frame.</p>
      <label>Gaya yang diinginkan</label>
      <input value={style} maxLength={180} onChange={e => setStyle(e.target.value)} placeholder="Contoh: anime sinematik"/>
      <div className="data-disclosure">
        <b>Privasi dan biaya</b>
        <span>Hanya satu foto yang dikirim setelah kamu menekan tombol Buat AI. Foto diproses oleh OpenRouter; hasilnya kembali ke website. Tidak ada streaming kamera ke AI.</span>
        <span>Setiap gambar dapat memakai saldo OpenRouter. Estimasi model bawaan mulai sekitar US$0,018/gambar, tetapi biaya aktual mengikuti model dan provider.</span>
      </div>
      <label className="consent-check"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/><span>Saya setuju mengirim jepretan kamera ini ke layanan AI untuk diedit.</span></label>
      <button className="primary full" onClick={() => void generate()} disabled={busy || saving || !consent}>{busy ? "Membuat gambar…" : "Buat AI Portrait"} <Sparkles size={16}/></button>
      {result && <div className="ai-result"><img src={result} alt="Hasil AI portrait"/><small>{cost !== null ? `Biaya API tercatat: US$${cost.toFixed(4)}` : "Hasil AI siap"}</small><button className="primary full" disabled={saving} onClick={() => void saveAsAvatar()}>{saving ? "Menyimpan…" : "Gunakan sebagai foto profil"} <CheckCircle2 size={16}/></button></div>}
      {error && <p className="inline-error">{error}</p>}
      <button className="text-button" onClick={onClose} disabled={busy || saving}>Tutup</button>
    </section>
  </div>;
}
