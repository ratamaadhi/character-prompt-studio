import { useCallback, useEffect, useRef, useState } from "react";
import { InstallDialog, ItemDialog, VideoSelectionDialog } from "@/components/workspace/import-dialogs";
import { useLocale } from "@/lib/locale";
import { cutClip, grabFrame, videoInfo } from "@/lib/media/clip";
import { pastedUrl, urlOrigin } from "@/lib/media/import-ui";
import { cancelImport, downloadImportItem, finishImport, importProgress, installYtdlp, startUrlImport, uploadMedia, urlImportMode } from "@/server/api";
import { importStem } from "@/core/media/import-stem";
import type { ImportItem } from "@/core/media/url-import";
import type { Upload } from "@/server/contract";

type DialogState = { type: "install" } | { type: "items"; sessionId: string; items: ImportItem[] } | { type: "video"; source: Blob; mode: "clip" | "frame"; duration: number; frames: number[]; onDismiss?: (() => void) | undefined };
/** Where the video came from: its post URL, the second its clip starts in the original, and what closing the picker returns to. */
type VideoOptions = { url?: string | undefined; offset?: number; onDismiss?: () => void };
type Operation = { controller: AbortController; sessionId?: string; resolve?: (value: unknown) => void };

export function useMediaImport(kind: "image" | "video", onUploaded: (upload: Upload) => void, reject: (message: string) => void) {
  const { t, locale } = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const tRef = useRef(t);
  tRef.current = t;
  const [hosted, setHosted] = useState(true);
  const [status, setStatus] = useState<string>();
  const [dialog, setDialog] = useState<DialogState>();
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string }>();
  const operation = useRef<Operation | undefined>(undefined);
  useEffect(() => { let active = true; void urlImportMode().then((mode) => { if (active) setHosted(mode.hosted); }).catch(() => {}); return () => { active = false; }; }, []);
  const cancel = useCallback(() => {
    const current = operation.current;
    if (!current) return;
    operation.current = undefined;
    current.controller.abort(); current.resolve?.(undefined);
    if (current.sessionId) void cancelImport({ data: { sessionId: current.sessionId } }).catch(() => {});
    setStatus(undefined); setDialog(undefined); setInstalling(false);
  }, []);
  useEffect(() => () => { const current = operation.current; if (current) { current.controller.abort(); current.resolve?.(undefined); if (current.sessionId) void cancelImport({ data: { sessionId: current.sessionId } }).catch(() => {}); operation.current = undefined; } }, []);
  function ask<T>(current: Operation, next: DialogState): Promise<T | undefined> {
    setDialog(next);
    return new Promise((resolve) => { current.resolve = (value) => resolve(value as T | undefined); });
  }
  function answer(value: unknown) { const current = operation.current; if (!current) return; const resolve = current.resolve; current.resolve = undefined; setDialog(undefined); resolve?.(value); }
  async function uploadBlob(blob: Blob, name: string, origin?: ReturnType<typeof urlOrigin>) {
    const data = new FormData(); data.set("file", blob, name); if (origin) data.set("origin", JSON.stringify(origin));
    return uploadMedia({ data });
  }
  /** `stem` names the upload, e.g. "instagram.com-DUfz70WkxKU-potongan.mp4" or "liburan-frame.jpg". */
  async function processVideo(current: Operation, source: Blob, stem: string, { url, offset = 0, onDismiss }: VideoOptions = {}) {
    const info = await videoInfo(source, current.controller.signal, localeRef.current); current.controller.signal.throwIfAborted();
    const mode = kind === "image" ? "frame" : info.duration > 15 ? "clip" : undefined;
    if (!mode) return undefined;
    const seconds = await ask<number>(current, { type: "video", source, mode, onDismiss, ...info });
    if (seconds === undefined) throw new DOMException("Aborted", "AbortError");
    current.controller.signal.throwIfAborted();
    setStatus(mode === "clip" ? tRef.current("Memotong 0%", "Trimming 0%") : tRef.current("Mengambil frame…", "Capturing frame…"));
    const result = mode === "clip" ? await cutClip(source, seconds, { signal: current.controller.signal, locale: localeRef.current, onProgress: (p) => setStatus(tRef.current(`Memotong ${Math.round(p * 100)}%`, `Trimming ${Math.round(p * 100)}%`)) }) : await grabFrame(source, seconds, localeRef.current);
    current.controller.signal.throwIfAborted(); setStatus(tRef.current("Mengunggah…", "Uploading…"));
    const upload = await uploadBlob(result, `${stem}-${mode === "clip" ? "potongan.mp4" : "frame.jpg"}`, url ? urlOrigin(url, mode, offset + seconds) : undefined);
    current.controller.signal.throwIfAborted(); return upload;
  }
  async function run(task: (current: Operation) => Promise<Upload | undefined>) {
    if (operation.current) return;
    const current: Operation = { controller: new AbortController() }; operation.current = current; setError(undefined);
    try {
      const upload = await task(current);
      current.controller.signal.throwIfAborted();
      if (upload) onUploaded(upload);
    } catch (e) {
      if (!current.controller.signal.aborted && !(e instanceof DOMException && e.name === "AbortError")) {
        const message = e instanceof Error && e.message ? e.message : tRef.current("Gagal mengimpor media.", "Failed to import media.");
        const detail = typeof e === "object" && e !== null && "detail" in e && typeof e.detail === "string" ? e.detail : undefined;
        setError({ message, detail }); reject(message);
      }
    } finally {
      if (current.sessionId) void cancelImport({ data: { sessionId: current.sessionId } }).catch(() => {});
      if (operation.current === current) { operation.current = undefined; setDialog(undefined); setStatus(undefined); setInstalling(false); }
    }
  }
  function importUrl(text: string) {
    const url = pastedUrl(text); if (!url) { reject(tRef.current("Masukkan URL http atau https yang valid.", "Enter a valid http or https URL.")); return; }
    void run(async (current) => {
      current.sessionId = crypto.randomUUID(); setStatus(tRef.current("Membaca postingan…", "Reading post…"));
      let result = await startUrlImport({ data: { url, sessionId: current.sessionId } });
      current.controller.signal.throwIfAborted();
      if (result.needsInstall) {
        const consent = await ask<boolean>(current, { type: "install" });
        if (!consent) return;
        setInstalling(true); await installYtdlp(); setInstalling(false); current.controller.signal.throwIfAborted();
        setDialog(undefined); setStatus(tRef.current("Membaca postingan…", "Reading post…"));
        result = await startUrlImport({ data: { url, sessionId: current.sessionId } });
        current.controller.signal.throwIfAborted();
        if (result.needsInstall) throw new Error(tRef.current("yt-dlp belum terpasang.", "yt-dlp is not installed."));
      }
      const item = result.items.length === 1 ? result.items[0] : await ask<ImportItem>(current, { type: "items", sessionId: current.sessionId, items: result.items });
      if (!item) return;
      if (kind === "video" && item.kind !== "video") throw new Error(tRef.current("Item ini bukan video.", "This item is not a video."));
      setStatus(tRef.current("Mengunduh…", "Downloading…"));
      const sessionId = current.sessionId;
      const timer = window.setInterval(() => { void importProgress({ data: { sessionId } }).then((p) => { if (operation.current === current) setStatus(p.percent > 0 ? tRef.current(`Mengunduh ${Math.round(p.percent)}%`, `Downloading ${Math.round(p.percent)}%`) : tRef.current("Mengunduh…", "Downloading…")); }).catch(() => {}); }, 500);
      let downloaded: Awaited<ReturnType<typeof downloadImportItem>>;
      try { downloaded = await downloadImportItem({ data: { sessionId, index: item.index } }); } finally { window.clearInterval(timer); }
      current.controller.signal.throwIfAborted();
      if (downloaded.kind === "video") {
        const response = await fetch(`/api/import/${sessionId}/${item.index}`, { signal: current.controller.signal });
        if (!response.ok) throw new Error(tRef.current("Video impor gagal dibaca.", "Could not read imported video."));
        const processed = await processVideo(current, await response.blob(), importStem(url, item.id), { url });
        if (processed) return processed;
      }
      current.controller.signal.throwIfAborted(); setStatus(tRef.current("Menyimpan…", "Saving…"));
      const upload = await finishImport({ data: { sessionId, index: item.index } }); current.sessionId = undefined; return upload;
    });
  }
  const stemOf = (name: string) => name.replace(/\.[^.]+$/, "") || "video";
  /** A frame of a video already in Galeri, saved as a new image (D50). `onDismiss` runs when the frame picker is closed unused. */
  function importFrame(video: Upload, onDismiss: () => void) {
    void run(async (current) => {
      setStatus(tRef.current("Membaca video…", "Reading video…"));
      const response = await fetch(video.url, { signal: current.controller.signal });
      if (!response.ok) throw new Error(tRef.current("Video gagal dibaca.", "Could not read the video."));
      const origin = video.origin?.kind === "url" ? video.origin : undefined;
      return processVideo(current, await response.blob(), stemOf(video.name), { url: origin?.url, offset: origin?.startSeconds ?? 0, onDismiss });
    });
  }
  function importFile(file: File) {
    void run(async (current) => {
      setStatus(tRef.current("Membaca video…", "Reading video…"));
      const processed = await processVideo(current, file, stemOf(file.name));
      if (processed) return processed;
      current.controller.signal.throwIfAborted(); setStatus(tRef.current("Mengunggah…", "Uploading…")); return uploadBlob(file, file.name);
    });
  }
  const dialogs = dialog?.type === "install" ? <InstallDialog busy={installing} onClose={cancel} onInstall={() => { if (!installing) { setInstalling(true); const resolve = operation.current?.resolve; if (operation.current) operation.current.resolve = undefined; resolve?.(true); } }} /> : dialog?.type === "items" ? <ItemDialog {...dialog} kind={kind} onClose={cancel} onChoose={answer} /> : dialog?.type === "video" ? <VideoSelectionDialog {...dialog} onClose={() => { cancel(); dialog.onDismiss?.(); }} onChoose={answer} /> : null;
  return { hosted, status, error, clearError: () => setError(undefined), importUrl, importFile, importFrame, cancel, dialogs };
}
