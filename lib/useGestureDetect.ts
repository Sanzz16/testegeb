"use client";

import { useEffect, useRef } from "react";

/**
 * On-device hand gesture detection with MediaPipe HandLandmarker.
 *
 * Detects three hidden gestures from the live camera feed:
 * - ✌️ peace  (index + middle up, ring + pinky down)      -> "love"
 * - 🤟 love-you (thumb + index + pinky up, middle + ring down) -> "intro"
 * - 🤘 horns (index + pinky up, middle + ring + thumb down)    -> "greet"
 *
 * Runs entirely on the device (no video leaves the phone), throttled to
 * ~8 inferences/second, and fires once per gesture with a 2.5s cooldown so
 * holding a pose does not spam the other side. Falls back silently when
 * the model cannot load.
 */
export function useGestureDetect(
  stream: MediaStream | null,
  enabled: boolean,
  onGesture: (kind: "love" | "intro" | "greet") => void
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
            numHands: 1
          });
        }
        if (cancelled) return;
        await video.play().catch(() => {});
        const lm = landmarkerRef.current;

        const fingerUp = (pts: any[], tip: number, pip: number) => pts[tip].y < pts[pip].y;
        const classify = (pts: any[]) => {
          const index = fingerUp(pts, 8, 6);
          const middle = fingerUp(pts, 12, 10);
          const ring = fingerUp(pts, 16, 14);
          const pinky = fingerUp(pts, 20, 18);
          const thumb = Math.abs(pts[4].x - pts[17].x) > Math.abs(pts[3].x - pts[17].x);
          if (index && middle && !ring && !pinky) return "love" as const; // ✌️
          if (thumb && index && pinky && !middle && !ring) return "intro" as const; // 🤟
          if (index && pinky && !middle && !ring && !thumb) return "greet" as const; // 🤘
          return null;
        };

        const loop = () => {
          if (cancelled) return;
          const now = performance.now();
          if (video.videoWidth && now - lastInfer > 120) {
            lastInfer = now;
            try {
              const result = lm.detectForVideo(video, now);
              const landmarks = result?.landmarks?.[0];
              if (landmarks) {
                const kind = classify(landmarks);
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
