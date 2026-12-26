"use client";

import { useEffect, useRef, useState } from "react";

type Background =
  | { kind: "none" }
  | { kind: "blur" }
  | { kind: "image"; url: string }
  | { kind: "video"; url: string };

/**
 * Takes the raw camera MediaStream and, when enabled, returns a processed
 * MediaStream whose video track is a canvas feed with the person segmented
 * out in real time and composited over a custom photo/video background
 * (or a blurred version of the real room). Falls back to the original
 * stream whenever segmentation isn't available or fails, so the call never
 * breaks because of this feature.
 */
export function useVirtualBackground(sourceStream: MediaStream | null, background: Background) {
  const [outputStream, setOutputStream] = useState<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const segmenterRef = useRef<any>(null);
  const rafRef = useRef<number>(0);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const bgMediaRef = useRef<HTMLImageElement | HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (background.kind === "none" || !sourceStream) {
      setOutputStream(null);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;

    async function setup() {
      try {
        const vision = await import("@mediapipe/tasks-vision");
        const fileset = await vision.FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
        );
        if (!segmenterRef.current) {
          segmenterRef.current = await vision.ImageSegmenter.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
              delegate: "GPU"
            },
            runningMode: "VIDEO",
            outputCategoryMask: true,
            outputConfidenceMasks: false
          });
        }
        if (cancelled) return;

        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.srcObject = sourceStream;
        await video.play();
        videoElRef.current = video;

        let bgMedia: HTMLImageElement | HTMLVideoElement | null = null;
        if (background.kind === "image") {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.src = background.url;
          await img.decode().catch(() => {});
          bgMedia = img;
        } else if (background.kind === "video") {
          const vid = document.createElement("video");
          vid.src = background.url;
          vid.loop = true;
          vid.muted = true;
          vid.playsInline = true;
          await vid.play().catch(() => {});
          bgMedia = vid;
        }
        bgMediaRef.current = bgMedia;

        const canvas = document.createElement("canvas");
        canvasRef.current = canvas;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas tidak didukung.");

        const audioTracks = sourceStream?.getAudioTracks() ?? [];
        setReady(true);
        setError("");

        const loop = () => {
          if (cancelled) return;
          const v = videoElRef.current;
          const seg = segmenterRef.current;
          if (v && seg && v.videoWidth) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            seg.segmentForVideo(v, performance.now(), (result: any) => {
              const mask = result.categoryMask?.getAsUint8Array();
              ctx.save();
              // Background layer
              if (background.kind === "blur") {
                ctx.filter = "blur(18px)";
                ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
                ctx.filter = "none";
              } else if (bgMediaRef.current) {
                ctx.drawImage(bgMediaRef.current, 0, 0, canvas.width, canvas.height);
              } else {
                ctx.fillStyle = "#101316";
                ctx.fillRect(0, 0, canvas.width, canvas.height);
              }
              // Foreground: draw camera frame, then punch out background pixels using the mask
              if (mask) {
                const frame = document.createElement("canvas");
                frame.width = canvas.width;
                frame.height = canvas.height;
                const fctx = frame.getContext("2d")!;
                fctx.drawImage(v, 0, 0, canvas.width, canvas.height);
                const imgData = fctx.getImageData(0, 0, canvas.width, canvas.height);
                for (let i = 0; i < mask.length; i++) {
                  // category 0 = background in the selfie segmenter model
                  if (mask[i] === 0) imgData.data[i * 4 + 3] = 0;
                }
                fctx.putImageData(imgData, 0, 0);
                ctx.drawImage(frame, 0, 0);
              } else {
                ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              }
              ctx.restore();
            });
          }
          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);

        const canvasStream = canvas.captureStream(30);
        audioTracks.forEach(t => canvasStream.addTrack(t));
        stream = canvasStream;
        if (!cancelled) setOutputStream(canvasStream);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Latar belakang virtual tidak tersedia di perangkat ini.");
          setOutputStream(null);
        }
      }
    }

    void setup();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
      videoElRef.current?.pause();
      videoElRef.current = null;
      if (bgMediaRef.current instanceof HTMLVideoElement) bgMediaRef.current.pause();
      bgMediaRef.current = null;
      stream?.getVideoTracks().forEach(t => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceStream, background.kind, background.kind === "image" || background.kind === "video" ? (background as any).url : ""]);

  return { outputStream, ready, error };
}

export type { Background };
