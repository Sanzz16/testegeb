"use client";

import { useEffect, useRef, useState } from "react";

type Background =
  | { kind: "none" }
  | { kind: "blur" }
  | { kind: "image"; url: string }
  | { kind: "video"; url: string };

function drawCover(
  ctx: CanvasRenderingContext2D,
  media: CanvasImageSource & { videoWidth?: number; videoHeight?: number; naturalWidth?: number; naturalHeight?: number },
  width: number,
  height: number
) {
  const sourceWidth = media.videoWidth || media.naturalWidth || width;
  const sourceHeight = media.videoHeight || media.naturalHeight || height;
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  ctx.drawImage(media, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

/**
 * Replaces only the camera background. The segmentation mask has its own
 * (smaller) dimensions, so it is expanded to the camera canvas before being
 * applied as an alpha mask. This avoids leaving the full person frame visible
 * over the background or producing black video output.
 */
export function useVirtualBackground(sourceStream: MediaStream | null, background: Background) {
  const [outputStream, setOutputStream] = useState<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const segmenterRef = useRef<any>(null);
  const rafRef = useRef<number>(0);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const bgMediaRef = useRef<HTMLImageElement | HTMLVideoElement | null>(null);

  useEffect(() => {
    if (background.kind === "none" || sourceStream === null) {
      setOutputStream(null);
      setReady(false);
      setError("");
      return;
    }

    // Capture the narrowed non-null stream before entering the async closure.
    const activeSourceStream = sourceStream;
    let cancelled = false;
    let stream: MediaStream | null = null;

    async function setup() {
      try {
        const vision = await import("@mediapipe/tasks-vision");
        const fileset = await vision.FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm"
        );
        if (!segmenterRef.current) {
          try {
            segmenterRef.current = await vision.ImageSegmenter.createFromOptions(fileset, {
              baseOptions: {
                modelAssetPath: "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
                delegate: "GPU"
              },
              runningMode: "VIDEO",
              outputCategoryMask: true,
              outputConfidenceMasks: false
            });
          } catch {
            // A CPU fallback is important for phones whose browser cannot use WebGL compute.
            segmenterRef.current = await vision.ImageSegmenter.createFromOptions(fileset, {
              baseOptions: {
                modelAssetPath: "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
                delegate: "CPU"
              },
              runningMode: "VIDEO",
              outputCategoryMask: true,
              outputConfidenceMasks: false
            });
          }
        }
        if (cancelled) return;

        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.srcObject = activeSourceStream;
        await video.play();
        videoElRef.current = video;

        let bgMedia: HTMLImageElement | HTMLVideoElement | null = null;
        if (background.kind === "image") {
          const img = new Image();
          img.src = background.url;
          await img.decode();
          bgMedia = img;
        } else if (background.kind === "video") {
          const vid = document.createElement("video");
          vid.src = background.url;
          vid.loop = true;
          vid.muted = true;
          vid.playsInline = true;
          vid.preload = "auto";
          await new Promise<void>((resolve, reject) => {
            const timeout = window.setTimeout(() => reject(new Error("Video latar tidak bisa dimuat.")), 12_000);
            const done = () => { window.clearTimeout(timeout); resolve(); };
            vid.addEventListener("loadeddata", done, { once: true });
            vid.addEventListener("error", () => { window.clearTimeout(timeout); reject(new Error("Format video latar tidak didukung.")); }, { once: true });
            vid.load();
          });
          await vid.play();
          bgMedia = vid;
        }
        if (cancelled) return;
        bgMediaRef.current = bgMedia;

        const canvas = document.createElement("canvas");
        const outputCtx = canvas.getContext("2d", { alpha: false });
        const foreground = document.createElement("canvas");
        const foregroundCtx = foreground.getContext("2d");
        const maskCanvas = document.createElement("canvas");
        const maskCtx = maskCanvas.getContext("2d");
        if (!outputCtx || !foregroundCtx || !maskCtx) throw new Error("Canvas tidak didukung browser ini.");

        const audioTracks = activeSourceStream.getAudioTracks();
        setReady(true);
        setError("");

        let lastSegmentationAt = 0;
        const loop = () => {
          if (cancelled) return;
          const camera = videoElRef.current;
          const segmenter = segmenterRef.current;
          const frameTime = performance.now();
          // 15 processed frames/second is a deliberate mobile-friendly balance.
          if (camera && segmenter && camera.videoWidth > 0 && camera.videoHeight > 0 && frameTime - lastSegmentationAt >= 66) {
            lastSegmentationAt = frameTime;
            const width = camera.videoWidth;
            const height = camera.videoHeight;
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width;
              canvas.height = height;
              foreground.width = width;
              foreground.height = height;
            }

            segmenter.segmentForVideo(camera, performance.now(), (result: any) => {
              if (cancelled) return;
              outputCtx.save();
              outputCtx.clearRect(0, 0, width, height);

              // Draw the selected background first, filling the whole canvas.
              if (background.kind === "blur") {
                outputCtx.filter = "blur(18px)";
                outputCtx.drawImage(camera, -18, -18, width + 36, height + 36);
                outputCtx.filter = "none";
              } else if (bgMediaRef.current) {
                const media = bgMediaRef.current;
                const mediaReady = media instanceof HTMLVideoElement
                  ? media.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
                  : media.naturalWidth > 0;
                if (mediaReady) drawCover(outputCtx, media, width, height);
                else {
                  outputCtx.fillStyle = "#11151b";
                  outputCtx.fillRect(0, 0, width, height);
                }
              } else {
                outputCtx.fillStyle = "#11151b";
                outputCtx.fillRect(0, 0, width, height);
              }

              // Build a full-resolution foreground and apply the lower-resolution mask.
              foregroundCtx.clearRect(0, 0, width, height);
              foregroundCtx.drawImage(camera, 0, 0, width, height);
              const categoryMask = result.categoryMask;
              if (categoryMask) {
                const maskWidth = Number(categoryMask.width) || width;
                const maskHeight = Number(categoryMask.height) || height;
                const labels = categoryMask.getAsUint8Array();
                maskCanvas.width = maskWidth;
                maskCanvas.height = maskHeight;
                const pixels = maskCtx.createImageData(maskWidth, maskHeight);
                const pixelCount = Math.min(labels.length, maskWidth * maskHeight);
                for (let i = 0; i < pixelCount; i++) {
                  const offset = i * 4;
                  const person = labels[i] !== 0;
                  pixels.data[offset] = 255;
                  pixels.data[offset + 1] = 255;
                  pixels.data[offset + 2] = 255;
                  pixels.data[offset + 3] = person ? 255 : 0;
                }
                maskCtx.putImageData(pixels, 0, 0);
                foregroundCtx.globalCompositeOperation = "destination-in";
                foregroundCtx.filter = "blur(1px)";
                foregroundCtx.drawImage(maskCanvas, 0, 0, width, height);
                foregroundCtx.filter = "none";
                foregroundCtx.globalCompositeOperation = "source-over";
              }
              outputCtx.drawImage(foreground, 0, 0, width, height);
              outputCtx.restore();
              categoryMask?.close?.();
            });
          }
          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);

        const canvasStream = canvas.captureStream(24);
        audioTracks.forEach(track => canvasStream.addTrack(track));
        stream = canvasStream;
        if (!cancelled) setOutputStream(canvasStream);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Latar belakang virtual tidak tersedia di perangkat ini.");
          setOutputStream(null);
          setReady(false);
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
      // Only stop the canvas-generated video track. The audio tracks are shared
      // with the original camera stream and must stay alive when changing effects.
      stream?.getVideoTracks().forEach(track => track.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceStream, background.kind, background.kind === "image" || background.kind === "video" ? background.url : ""]);

  useEffect(() => () => {
    segmenterRef.current?.close?.();
    segmenterRef.current = null;
  }, []);

  return { outputStream, ready, error };
}

export type { Background };
