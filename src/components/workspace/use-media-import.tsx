import { useCallback, useEffect, useRef, useState } from "react";
import { InstallDialog, ItemDialog, VideoSelectionDialog } from "@/components/workspace/import-dialogs";
import { cutClip, grabFrame, videoInfo } from "@/lib/media/clip";
import { pastedUrl, urlOrigin } from "@/lib/media/import-ui";
import { cancelImport, downloadImportItem, finishImport, importProgress, installYtdlp, startUrlImport, uploadMedia, urlImportMode } from "@/server/api";
import { importStem } from "@/core/media/import-stem";
import type { ImportItem } from "@/core/media/url-import";
import type { Upload } from "@/server/contract";

type DialogState = { type: "install" } | { type: "items"; sessionId: string; items: ImportItem[] } | { type: "video"; source: Blob; mode: "clip" | "frame"; duration: number; frames: number[] };
type Operation = { controller: AbortController; sessionId?: string; resolve?: (value: unknown) => void };

export function useMediaImport(kind: "image" | "video", onUploaded: (upload: Upload) => void, reject: (message: string) => void) {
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
  async function processVideo(current: Operation, source: Blob, stem: string, url?: string) {
    const info = await videoInfo(source, current.controller.signal); current.controller.signal.throwIfAborted();
    const mode = kind === "image" ? "frame" : info.duration > 15 ? "clip" : undefined;
    if (!mode) return undefined;
    const seconds = await ask<number>(current, { type: "video", source, mode, ...info });
    if (seconds === undefined) throw new DOMException("Aborted", "AbortError");
    current.controller.signal.throwIfAborted();
    setStatus(mode === "clip" ? "Memotong 0%" : "Mengambil frame…");
    const result = mode === "clip" ? await cutClip(source, seconds, { signal: current.controller.signal, onProgress: (p) => setStatus(`Memotong ${Math.round(p * 100)}%`) }) : await grabFrame(source, seconds);
    current.controller.signal.throwIfAborted(); setStatus("Mengunggah…");
    const upload = await uploadBlob(result, `${stem}-${mode === "clip" ? "potongan.mp4" : "frame.jpg"}`, url ? urlOrigin(url, mode, seconds) : undefined);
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
        const message = e instanceof Error && e.message ? e.message : "Gagal mengimpor media.";
        const detail = typeof e === "object" && e !== null && "detail" in e && typeof e.detail === "string" ? e.detail : undefined;
        setError({ message, detail }); reject(message);
      }
    } finally {
      if (current.sessionId) void cancelImport({ data: { sessionId: current.sessionId } }).catch(() => {});
      if (operation.current === current) { operation.current = undefined; setDialog(undefined); setStatus(undefined); setInstalling(false); }
    }
  }
  function importUrl(text: string) {
    const url = pastedUrl(text); if (!url) { reject("Masukkan URL http atau https yang valid."); return; }
    void run(async (current) => {
      current.sessionId = crypto.randomUUID(); setStatus("Membaca postingan…");
      let result = await startUrlImport({ data: { url, sessionId: current.sessionId } });
      current.controller.signal.throwIfAborted();
      if (result.needsInstall) {
        const consent = await ask<boolean>(current, { type: "install" });
        if (!consent) return;
        setInstalling(true); await installYtdlp(); setInstalling(false); current.controller.signal.throwIfAborted();
        setDialog(undefined); setStatus("Membaca postingan…");
        result = await startUrlImport({ data: { url, sessionId: current.sessionId } });
        current.controller.signal.throwIfAborted();
        if (result.needsInstall) throw new Error("yt-dlp belum terpasang.");
      }
      const item = result.items.length === 1 ? result.items[0] : await ask<ImportItem>(current, { type: "items", sessionId: current.sessionId, items: result.items });
      if (!item) return;
      if (kind === "video" && item.kind !== "video") throw new Error("Item ini bukan video.");
      setStatus("Mengunduh…");
      const sessionId = current.sessionId;
      const timer = window.setInterval(() => { void importProgress({ data: { sessionId } }).then((p) => { if (operation.current === current) setStatus(p.percent > 0 ? `Mengunduh ${Math.round(p.percent)}%` : "Mengunduh…"); }).catch(() => {}); }, 500);
      let downloaded: Awaited<ReturnType<typeof downloadImportItem>>;
      try { downloaded = await downloadImportItem({ data: { sessionId, index: item.index } }); } finally { window.clearInterval(timer); }
      current.controller.signal.throwIfAborted();
      if (downloaded.kind === "video") {
        const response = await fetch(`/api/import/${sessionId}/${item.index}`, { signal: current.controller.signal });
        if (!response.ok) throw new Error("Video impor gagal dibaca.");
        const processed = await processVideo(current, await response.blob(), importStem(url, item.id), url);
        if (processed) return processed;
      }
      current.controller.signal.throwIfAborted(); setStatus("Menyimpan…");
      const upload = await finishImport({ data: { sessionId, index: item.index } }); current.sessionId = undefined; return upload;
    });
  }
  function importFile(file: File) {
    void run(async (current) => {
      setStatus("Membaca video…");
      const processed = await processVideo(current, file, file.name.replace(/\.[^.]+$/, "") || "video");
      if (processed) return processed;
      current.controller.signal.throwIfAborted(); setStatus("Mengunggah…"); return uploadBlob(file, file.name);
    });
  }
  const dialogs = dialog?.type === "install" ? <InstallDialog busy={installing} onClose={cancel} onInstall={() => { if (!installing) { setInstalling(true); const resolve = operation.current?.resolve; if (operation.current) operation.current.resolve = undefined; resolve?.(true); } }} /> : dialog?.type === "items" ? <ItemDialog {...dialog} kind={kind} onClose={cancel} onChoose={answer} /> : dialog?.type === "video" ? <VideoSelectionDialog {...dialog} onClose={cancel} onChoose={answer} /> : null;
  return { hosted, status, error, clearError: () => setError(undefined), importUrl, importFile, cancel, dialogs };
}
