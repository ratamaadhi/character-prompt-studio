import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { cutClip, grabFrame, videoInfo } from "@/lib/media/clip";
import { nearestFrame, timelineFrames } from "@/lib/media/import-ui";

export const Route = createFileRoute("/media-helper")({
  component: MediaHelperRoute,
});

interface HelperParams {
  token: string;
  kind: "frame" | "clip";
  seconds: number;
}

function parseHelperParams(hash: string): HelperParams {
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const token = params.get("token") ?? "";
  const kind = params.get("kind");
  const seconds = Number(params.get("seconds"));
  if (!token || (kind !== "frame" && kind !== "clip") || !Number.isFinite(seconds) || seconds < 0) {
    throw new Error("Parameter helper media tidak valid.");
  }
  return { token, kind, seconds };
}

function MediaHelperRoute() {
  const [status, setStatus] = useState("init");

  useEffect(() => {
    const controller = new AbortController();
    let token = "";

    async function run() {
      const params = parseHelperParams(window.location.hash);
      token = params.token;
      setStatus("loading");

      const response = await fetch("/__media-helper/source", {
        headers: { "x-media-helper-token": token },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Video sumber gagal dibaca.");

      const source = await response.blob();
      const info = await videoInfo(source, controller.signal);
      controller.signal.throwIfAborted();
      setStatus("processing");

      let output: Blob;
      let selectedSeconds: number;
      if (params.kind === "frame") {
        if (params.seconds > info.duration + 0.05) {
          throw new Error("Waktu frame melebihi durasi video.");
        }
        const stops = timelineFrames(info.frames, info.duration, false);
        const target = stops.length
          ? stops[nearestFrame(stops, params.seconds)]!
          : Math.min(params.seconds, info.duration);
        selectedSeconds = target;
        output = await grabFrame(source, target);
      } else {
        if (info.duration > 15 && params.seconds > info.duration - 15 + 0.05) {
          throw new Error("Titik mulai potongan melebihi batas durasi video.");
        }
        if (info.duration <= 15 && params.seconds >= info.duration) {
          throw new Error("Titik mulai potongan melebihi durasi video.");
        }
        const stops = timelineFrames(info.frames, info.duration, true);
        const start = info.duration > 15 && stops.length
          ? stops[nearestFrame(stops, params.seconds)]!
          : Math.max(0, Math.min(params.seconds, Math.max(0, info.duration - 0.05)));
        selectedSeconds = start;
        output = await cutClip(source, start, { signal: controller.signal });
      }

      controller.signal.throwIfAborted();
      setStatus("uploading");

      const upload = await fetch("/__media-helper/result", {
        method: "POST",
        headers: {
          "x-media-helper-token": token,
          "x-media-selection-seconds": String(selectedSeconds),
          "content-type": params.kind === "clip" ? "video/mp4" : "image/jpeg",
        },
        body: output,
        signal: controller.signal,
      });
      if (!upload.ok) throw new Error("Hasil pemrosesan media gagal disimpan.");
      setStatus("done");
    }

    void run().catch(async (error: unknown) => {
      if (controller.signal.aborted) return;
      setStatus("error");
      const message = error instanceof Error && error.message ? error.message : "Gagal memproses media.";
      if (!token) return;
      await fetch("/__media-helper/error", {
        method: "POST",
        headers: {
          "x-media-helper-token": token,
          "content-type": "application/json",
        },
        body: JSON.stringify({ message }),
      }).catch(() => {});
    });

    return () => controller.abort();
  }, []);

  return <main data-media-helper={status} className="sr-only" />;
}
