"use client";

import { useEffect, useRef, useState } from "react";

export type GestureKind = "peace" | "intro" | "reply";
export type GestureEvent = { id: string; kind: GestureKind; createdAt: number };

/** Low-rate local hand tracking; no frames are uploaded for gesture detection. */
export function useHandGestures(
  stream: MediaStream | null,
  enabled: boolean,
  onGesture: (kind: GestureKind) => void
) {
  const [event, setEvent] = useState<GestureEvent | null>(null);
  const detectorRef = useRef<any>(null);
  const rafRef = useRef<number>(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const candidateRef = useRef<{ kind: GestureKind; since: number } | null>(null);
  const lastSentRef = useRef("");
  const lastFrameRef = useRef(0);
  const callbackRef = useRef(onGesture);
  callbackRef.current = onGesture;

  useEffect(() => {
    if (!enabled || !stream) {
      setEvent(null);
      candidateRef.current = null;
      lastSentRef.current = "";
      return;
    }

    let cancelled = false;

    function classify(landmarks: Array<{ x: number; y: number }>): GestureKind | null {
      const fingerUp = (tip: number, pip: number) => landmarks[tip].y < landmarks[pip].y - 0.025;
      const index = fingerUp(8, 6);
      const middle = fingerUp(12, 10);
      const ring = fingerUp(16, 14);
      const pinky = fingerUp(20, 18);
      const thumbTip = landmarks[4];
      const thumbIp = landmarks[3];
      const indexMcp = landmarks[5];
      const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
      const thumbExtended = distance(thumbTip, indexMcp) > distance(thumbIp, indexMcp) + 0.025;

      // ✌️ is mapped to the requested I LOVE YOU animation.
      if (index && middle && !ring && !pinky) return "peace";
      // 🤟 = thumb + index + pinky; 🤘 = index + pinky without the thumb.
      if (index && pinky && !middle && !ring && thumbExtended) return "intro";
      if (index && pinky && !middle && !ring && !thumbExtended) return "reply";
      return null;
    }

    async function start() {
      try {
        const vision = await import("@mediapipe/tasks-vision");
        const fileset = await vision.FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm"
        );
        if (cancelled) return;
        try {
          detectorRef.current = await vision.HandLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
              delegate: "GPU"
            },
            runningMode: "VIDEO",
            numHands: 1
          });
        } catch {
          detectorRef.current = await vision.HandLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
              delegate: "CPU"
            },
            runningMode: "VIDEO",
            numHands: 1
          });
        }
        if (cancelled) return;

        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        await video.play();
        videoRef.current = video;

        const loop = () => {
          if (cancelled) return;
          const now = performance.now();
          const camera = videoRef.current;
          const detector = detectorRef.current;
          // Around 6–7 detections per second keeps the effect light on mobile devices.
          if (camera && detector && camera.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && now - lastFrameRef.current > 150) {
            lastFrameRef.current = now;
            try {
              const result = detector.detectForVideo(camera, now);
              const hand = result.landmarks?.[0];
              const kind: GestureKind | null = hand ? classify(hand) : null;
              if (!kind) {
                candidateRef.current = null;
                lastSentRef.current = "";
              } else if (candidateRef.current?.kind !== kind) {
                candidateRef.current = { kind, since: now };
              } else if (now - candidateRef.current.since >= 420 && lastSentRef.current !== kind) {
                lastSentRef.current = kind;
                const id = `${kind}-${Date.now()}`;
                setEvent({ id, kind, createdAt: Date.now() });
                callbackRef.current(kind);
              }
            } catch {
              // Ignore occasional dropped frames; the next scheduled frame retries.
            }
          }
          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);
      } catch {
        // Gestures are optional; keep the call working if the model cannot load.
      }
    }

    void start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
      videoRef.current?.pause();
      videoRef.current = null;
      detectorRef.current?.close?.();
      detectorRef.current = null;
    };
  }, [stream, enabled]);

  useEffect(() => {
    if (!event) return;
    const timeout = window.setTimeout(() => setEvent(current => current?.id === event.id ? null : current), 4_800);
    return () => window.clearTimeout(timeout);
  }, [event]);

  return { event };
}
