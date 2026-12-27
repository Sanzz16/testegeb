"use client";

import { useEffect, useRef } from "react";

/**
 * On-device two-hand gesture detection with MediaPipe HandLandmarker.
 *
 * Pose vocabulary (mirrors the reference video, in order):
 * - 👎👎 both thumbs DOWN                       -> "rain"  (hujan)
 * - 🫶 both hands forming a HEART (thumbs+index
 *   touching across hands, other fingers curled) -> "hearts" (hati raksasa)
 * - 🤘🤘 BOTH hands horns                       -> "laser" (lampu konser)
 * - ✌️ peace (one hand)                          -> "love"
 * - 🤟 love-you (one hand)                       -> "intro"
 * - 🤘 horns (one hand)                          -> "greet"
 *
 * Runs entirely on the device (no video leaves the phone), throttled to
 * ~8 inferences/second, numHands: 2. Falls back silently without a model.
 */
export type GestureKind = "rain" | "hearts" | "laser" | "love" | "intro" | "greet";

export function useGestureDetect(
  stream: MediaStream | null,
  enabled: boolean,
  onGesture: (kind: GestureKind) => void
) {
  const cbRef = useRef(onGesture);
  cbRef.current = onGesture;
  const lastFire = useRef(0);
  const landmarkerRef = useRef<any>(null);

  useEffect(() => {
    if (!enabled || !stream) return;
    let cancelled = false;
    let raf = 0;
    let lastInfer = 0;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;

    (async () => {
      try {
        const vision = await import("@mediapipe/tasks-vision");
        const fileset = await vision.FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
        );
        if (!landmarkerRef.current) {
          landmarkerRef.current = await vision.HandLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task",
              delegate: "GPU"
            },
            runningMode: "VIDEO",
            numHands: 2
          });
        }
        if (cancelled) return;
        await video.play().catch(() => {});
        const lm = landmarkerRef.current;

        const fingerUp = (pts: any[], tip: number, pip: number) => pts[tip].y < pts[pip].y;
        const dist = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);

        // Per-hand pose flags.
        const handFlags = (pts: any[]) => {
          const index = fingerUp(pts, 8, 6);
          const middle = fingerUp(pts, 12, 10);
          const ring = fingerUp(pts, 16, 14);
          const pinky = fingerUp(pts, 20, 18);
          const thumbSide = Math.abs(pts[4].x - pts[17].x) > Math.abs(pts[3].x - pts[17].x);
          const thumbDown = pts[4].y > pts[2].y + 0.04 && !fingerUp(pts, 4, 2);
          const curled = [8, 12, 16, 20].every(t => !fingerUp(pts, t, t - 2));
          const horns = index && pinky && !middle && !ring;
          return { index, middle, ring, pinky, thumbSide, thumbDown, curled, horns };
        };

        const classify = (hands: any[][]): GestureKind | null => {
          if (!hands.length) return null;
          const flags = hands.map(handFlags);

          if (hands.length === 2) {
            const [a, b] = hands;
            const [fa, fb] = flags;
            // 👎👎 — kedua jempol ke bawah (video: sebelum efek hujan)
            if (fa.thumbDown && fb.thumbDown) return "rain";
            // 🤘🤘 — kedua tangan horns (video: sebelum lampu laser)
            if (fa.horns && fb.horns) return "laser";
            // 🫶 — hati dua tangan: jempol berhadapan berdekatan, index
            // berhadapan berdekatan, jari lain menekuk (video: hati raksasa)
            const thumbClose = dist(a[4], b[4]) < 0.09;
            const indexClose = dist(a[8], b[8]) < 0.11;
            if (thumbClose && indexClose && fa.curled && fb.curled) return "hearts";
          }

          // Satu tangan (atau pose dominan satu tangan)
          const f = flags[0];
          if (f.index && f.middle && !f.ring && !f.pinky) return "love"; // ✌️
          if (f.thumbSide && f.index && f.pinky && !f.middle && !f.ring) return "intro"; // 🤟
          if (f.horns) return "greet"; // 🤘
          return null;
        };

        const loop = () => {
          if (cancelled) return;
          const now = performance.now();
          if (video.videoWidth && now - lastInfer > 120) {
            lastInfer = now;
            try {
              const result = lm.detectForVideo(video, now);
              const hands = (result?.landmarks || []).filter((h: any) => h && h.length >= 21);
              if (hands.length) {
                const kind = classify(hands);
                if (kind && now - lastFire.current > 2500) {
                  lastFire.current = now;
                  cbRef.current(kind);
                }
              }
            } catch { /* transient inference errors are fine */ }
          }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch {
        // Gesture detection is a bonus feature — fail silently.
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      video.pause();
    };
  }, [stream, enabled]);
}
