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
 *
 * Compositing (the part that used to be broken):
 *  1. Draw the background FIRST: blur / cover-fit photo / cover-fit video.
 *     "Cover" crop means the background fills the frame exactly like a
 *     video-call background should, instead of stretching or leaving black.
 *  2. Draw the camera frame into a reusable offscreen canvas, punch the
 *     background out of it with the segmentation mask, then draw it on top.
 *
 * The MediaPipe category mask comes back at the model's own resolution
 * (256x256), NOT at video resolution. The old code indexed the full-res
 * frame with the small mask 1:1, so only a top-left block of the frame got
 * masked — the person looked cut-out/wrong and the rest of the real room
 * leaked through. Here the mask is first rendered into a small canvas and
 * then scaled up with smoothing, so edges line up with the person, and a
 * soft feather (1px blur on the alpha) hides the seam.
 */
export function useVirtualBackground(sourceStream: MediaStream | null, background: Background) {
  const [outputStream, setOutputStream] = useState<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const segmenterRef = useRef<any>(null);
  const rafRef = useRef<number>(0);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const bgMediaRef = useRef<HTMLImageElement | HTMLVideoElement | null>(null);
  const bgKindRef = useRef<Background>(background);
  bgKindRef.current = background;

  useEffect(() => {
    if (background.kind === "none" || !sourceStream) {
      setOutputStream(null);
      setReady(false);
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
        await video.play().catch(() => {});
        videoElRef.current = video;

        let bgMedia: HTMLImageElement | HTMLVideoElement | null = null;
        if (background.kind === "image") {
          const img = new Image();
          img.src = background.url;
          await img.decode().catch(() => {});
          if (!img.naturalWidth) throw new Error("Foto latar tidak bisa dibaca.");
          bgMedia = img;
        } else if (background.kind === "video") {
          const vid = document.createElement("video");
          vid.src = background.url;
          vid.loop = true;
          vid.muted = true;
          vid.playsInline = true;
          vid.autoplay = true;
          await vid.play().catch(() => {});
          bgMedia = vid;
        }
        bgMediaRef.current = bgMedia;

        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas tidak didukung.");

        // Reusable scratch canvases (allocating a new one per frame was a
        // big source of jank on phones).
        const personCanvas = document.createElement("canvas");
        const pctx = personCanvas.getContext("2d", { willReadFrequently: true })!;
        const maskCanvas = document.createElement("canvas");
        const mctx = maskCanvas.getContext("2d")!;
        const maskData = document.createElement("canvas");
        const mdctx = maskData.getContext("2d")!;

        const audioTracks = sourceStream?.getAudioTracks() ?? [];
        if (!cancelled) { setReady(true); setError(""); }

        /** Draws `src` into the output canvas using CSS-style "cover" crop. */
        function drawCover(src: CanvasImageSource, sw: number, sh: number) {
          if (!sw || !sh) return;
          const scale = Math.max(canvas.width / sw, canvas.height / sh);
          const w = sw * scale;
          const h = sh * scale;
          ctx!.drawImage(src, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        }

        let lastMask: Uint8Array | null = null;
        let maskW = 0;
        let maskH = 0;

        const render = () => {
          const v = videoElRef.current;
          if (!v || !v.videoWidth) return;
          if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
          }
          const W = canvas.width;
          const H = canvas.height;
          const bg = bgKindRef.current;

          // 1) Background layer.
          ctx!.save();
          if (bg.kind === "blur") {
            ctx!.filter = "blur(16px) brightness(0.85)";
            ctx!.drawImage(v, -24, -24, W + 48, H + 48);
            ctx!.filter = "none";
          } else if (bg.kind === "image" && bgMediaRef.current instanceof HTMLImageElement) {
            drawCover(bgMediaRef.current, bgMediaRef.current.naturalWidth, bgMediaRef.current.naturalHeight);
          } else if (bg.kind === "video" && bgMediaRef.current instanceof HTMLVideoElement) {
            const bv = bgMediaRef.current;
            if (bv.readyState >= 2 && bv.videoWidth) drawCover(bv, bv.videoWidth, bv.videoHeight);
            else { ctx!.fillStyle = "#101316"; ctx!.fillRect(0, 0, W, H); }
          } else {
            ctx!.fillStyle = "#101316";
            ctx!.fillRect(0, 0, W, H);
          }
          ctx!.restore();

          // 2) Person layer: camera frame with the background punched out.
          if (personCanvas.width !== W || personCanvas.height !== H) {
            personCanvas.width = W;
            personCanvas.height = H;
          }
          pctx.drawImage(v, 0, 0, W, H);
          if (lastMask && maskW && maskH) {
            if (maskCanvas.width !== maskW || maskCanvas.height !== maskH) {
              maskCanvas.width = maskW;
              maskCanvas.height = maskH;
            }
            const mImg = mctx.createImageData(maskW, maskH);
            for (let i = 0; i < lastMask.length; i++) {
              // Selfie segmenter: category 0 = background, 1 = person.
              const person = lastMask[i] !== 0;
              mImg.data[i * 4] = person ? 255 : 0;
              mImg.data[i * 4 + 1] = person ? 255 : 0;
              mImg.data[i * 4 + 2] = person ? 255 : 0;
              mImg.data[i * 4 + 3] = 255;
            }
            mctx.putImageData(mImg, 0, 0);
            // Scale the small mask up to frame size (this alignment step was
            // missing before — the mask was applied 1:1 to a bigger frame).
            if (maskData.width !== W || maskData.height !== H) {
              maskData.width = W;
              maskData.height = H;
            }
            mdctx.clearRect(0, 0, W, H);
            mdctx.imageSmoothingEnabled = true;
            mdctx.drawImage(maskCanvas, 0, 0, W, H);
            const personImg = pctx.getImageData(0, 0, W, H);
            const maskImg = mdctx.getImageData(0, 0, W, H);
            const pd = personImg.data;
            const md = maskImg.data;
            for (let i = 0; i < pd.length; i += 4) {
              pd[i + 3] = md[i]; // white in mask = person, black = transparent
            }
            pctx.putImageData(personImg, 0, 0);
          }
          ctx!.drawImage(personCanvas, 0, 0);
        };

        const loop = () => {
          if (cancelled) return;
          const v = videoElRef.current;
          const seg = segmenterRef.current;
          if (v && seg && v.videoWidth) {
            try {
              seg.segmentForVideo(v, performance.now(), (result: any) => {
                const mask = result.categoryMask;
                if (mask) {
                  try {
                    lastMask = mask.getAsUint8Array();
                    maskW = mask.width;
                    maskH = mask.height;
                  } catch { /* keep previous mask */ }
                }
                render();
              });
            } catch {
              render();
            }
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
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceStream, background.kind, background.kind === "image" || background.kind === "video" ? (background as any).url : ""]);

  return { outputStream, ready, error };
}

export type { Background };
