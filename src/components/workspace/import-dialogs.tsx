import { Dialog } from "radix-ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { importItemThumbnail } from "@/server/api";
import type { ImportItem } from "@/core/media/url-import";
import { mediaTime, timelineFrames, timelinePosition } from "@/lib/media/import-ui";

function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55" />
    <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-auto rounded-[18px] bg-card p-6 text-foreground shadow-xl outline-none">
      <Dialog.Title className="text-lg font-bold">{title}</Dialog.Title>{children}
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}

export function InstallDialog({ busy, onInstall, onClose }: { busy: boolean; onInstall: () => void; onClose: () => void }) {
  return <Modal title="Pasang yt-dlp" onClose={onClose}>
    <p>Impor dari URL butuh yt-dlp (~40 MB) dari GitHub resmi. Unduh sekarang?</p>
    <div className="flex flex-wrap justify-end gap-3"><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={busy} onClick={onInstall}>{busy ? "Mengunduh yt-dlp…" : "Unduh sekarang"}</Button></div>
  </Modal>;
}

function ImportThumbnail({ sessionId, item }: { sessionId: string; item: ImportItem }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => { let active = true; void importItemThumbnail({ data: { sessionId, index: item.index } }).then((image) => { if (active) setSrc(`data:${image.mimeType};base64,${image.base64}`); }).catch(() => {}); return () => { active = false; }; }, [sessionId, item.index]);
  return <div className="relative aspect-square overflow-hidden rounded-xl bg-chip">{src && <img src={src} alt="" className="size-full object-cover" />}{item.kind === "video" && <span className="absolute right-2 bottom-2 rounded-full bg-black/75 px-2 py-1 text-xs text-white">Video{item.durationSeconds != null && ` · ${mediaTime(item.durationSeconds)}`}</span>}</div>;
}

export function ItemDialog({ sessionId, items, kind, onChoose, onClose }: { sessionId: string; items: ImportItem[]; kind: "image" | "video"; onChoose: (item: ImportItem) => void; onClose: () => void }) {
  const [selected, setSelected] = useState<ImportItem>();
  return <Modal title="Pilih media dari postingan" onClose={onClose}>
    <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-4">{items.map((item) => {
      const disabled = kind === "video" && item.kind !== "video";
      return <button key={item.index} type="button" disabled={disabled} aria-pressed={selected?.index === item.index} onClick={() => setSelected(item)} onDoubleClick={() => onChoose(item)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onChoose(item); } }} className="rounded-xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring aria-pressed:ring-3 aria-pressed:ring-primary disabled:opacity-50">
        <ImportThumbnail sessionId={sessionId} item={item} />{disabled && <span className="mt-1 block text-xs">bukan video</span>}
      </button>;
    })}</div>
    <div className="flex justify-end gap-3"><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={!selected} onClick={() => selected && onChoose(selected)}>Pakai di slot ini</Button></div>
  </Modal>;
}

export function VideoSelectionDialog({ source, mode, duration, frames, onChoose, onClose }: { source: Blob; mode: "clip" | "frame"; duration: number; frames: number[]; onChoose: (seconds: number) => void; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const choices = timelineFrames(frames, duration, mode === "clip");
  const position = choices[index] ?? 0;
  const [url, setUrl] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const playing = useRef(false);
  useEffect(() => { const objectUrl = URL.createObjectURL(source); setUrl(objectUrl); return () => URL.revokeObjectURL(objectUrl); }, [source]);
  function seek(value: number) {
    const nextIndex = timelinePosition(value, choices);
    const next = choices[nextIndex] ?? 0;
    setIndex(nextIndex); playing.current = false;
    if (video.current) { video.current.pause(); video.current.currentTime = next; }
  }
  const max = Math.max(0, choices.length - 1);
  return <Modal title={mode === "clip" ? "Pilih potongan video" : "Pilih frame"} onClose={onClose}>
    <video ref={video} src={url} muted playsInline className="max-h-[45dvh] w-full rounded-xl bg-black object-contain" onTimeUpdate={() => { if (playing.current && video.current && video.current.currentTime >= position + 15) { video.current.pause(); playing.current = false; } }} />
    <div className="flex flex-col gap-3"><label htmlFor="media-timeline" className="font-semibold tabular-nums">{mode === "clip" ? `Mulai ${mediaTime(position)} → ${mediaTime(Math.min(duration, position + 15))}` : `Frame ${mediaTime(position)}`}</label>
      <div className="relative py-2">{mode === "clip" && <div aria-hidden className="pointer-events-none absolute top-1/2 h-5 -translate-y-1/2 rounded bg-primary/25" style={{ left: `${position / duration * 100}%`, width: `${Math.min(15 / duration * 100, 100)}%` }} />}
        <input id="media-timeline" aria-label={mode === "clip" ? "Titik mulai potongan" : "Posisi frame"} type="range" min={0} max={max} step={1} value={index} onChange={(e) => seek(Number(e.target.value))} className="relative w-full accent-primary" />
      </div></div>
    <div className="flex flex-wrap justify-end gap-3">{mode === "clip" && <Button variant="secondary" onClick={() => { if (video.current) { video.current.currentTime = position; playing.current = true; void video.current.play(); } }}>Putar potongan</Button>}<Button variant="outline" onClick={onClose}>Batal</Button><Button onClick={() => onChoose(position)}>{mode === "clip" ? "Pakai potongan" : "Pakai frame ini"}</Button></div>
  </Modal>;
}
