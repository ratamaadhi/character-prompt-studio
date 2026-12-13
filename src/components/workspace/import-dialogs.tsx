import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon, Volume2Icon, VolumeXIcon } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { importItemThumbnail } from "@/server/api";
import { cn } from "@/lib/utils";
import type { ImportItem } from "@/core/media/url-import";
import { filmstrip } from "@/lib/media/clip";
import { mediaTime, nearestFrame, rulerStep, timecode, timelineFrames } from "@/lib/media/import-ui";

function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  return <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55" />
    <Dialog.Content
      aria-describedby={undefined}
      // Start on a marked control (the play button) instead of the first one in the tree.
      onOpenAutoFocus={(event) => { const target = (event.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-autofocus]"); if (target) { event.preventDefault(); target.focus(); } }}
      className={cn("fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-auto rounded-[18px] bg-card p-6 text-foreground shadow-xl outline-none", wide ? "max-w-5xl" : "max-w-2xl")}>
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
  // The first usable item starts selected, so the focused tile and the confirm button agree.
  const [selected, setSelected] = useState<ImportItem | undefined>(() => items.find((item) => kind !== "video" || item.kind === "video"));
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

const CLIP_SECONDS = 15;

/** Preview, transport and a filmstrip timeline for picking one frame or a 15-second clip start. */
export function VideoSelectionDialog({ source, mode, duration, frames, onChoose, onClose }: { source: Blob; mode: "clip" | "frame"; duration: number; frames: number[]; onChoose: (seconds: number) => void; onClose: () => void }) {
  const clip = mode === "clip";
  // Frame mode picks any frame; clip mode picks a start that leaves a whole window.
  const stops = timelineFrames(frames, duration, clip);
  const windowSeconds = clip ? Math.min(CLIP_SECONDS, duration) : 0;
  const [selected, setSelected] = useState(0);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [url, setUrl] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => { const objectUrl = URL.createObjectURL(source); setUrl(objectUrl); return () => URL.revokeObjectURL(objectUrl); }, [source]);

  const start = stops[selected] ?? 0;
  const show = (seconds: number) => {
    setPlayhead(seconds);
    // A hair past the timestamp so the element shows this frame rather than the one before it.
    if (video.current) video.current.currentTime = Math.min(duration, seconds + 0.001);
  };
  const select = (index: number) => {
    const next = Math.max(0, Math.min(stops.length - 1, index));
    setSelected(next);
    show(stops[next] ?? 0);
  };
  const selectAt = (seconds: number) => select(nearestFrame(stops, seconds));

  useEffect(() => {
    const element = video.current;
    if (!playing || !element) return;
    let frame = 0;
    const tick = () => {
      if (clip && element.currentTime >= start + windowSeconds) element.currentTime = start;
      setPlayhead(element.currentTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, clip, start, windowSeconds]);

  function toggle() {
    const element = video.current;
    if (!element) return;
    if (playing) {
      element.pause();
      setPlaying(false);
      // Land on a real frame so the picture and the chosen time agree.
      if (clip) show(start);
      else selectAt(element.currentTime);
      return;
    }
    const from = clip ? (playhead >= start && playhead < start + windowSeconds ? playhead : start) : playhead >= duration - 0.05 ? 0 : playhead;
    element.currentTime = from;
    void element.play().then(() => setPlaying(true), () => setPlaying(false));
  }
  function pauseAt(seconds: number) {
    video.current?.pause();
    setPlaying(false);
    selectAt(seconds);
  }

  return <Modal title={clip ? "Pilih potongan video" : "Pilih frame"} onClose={onClose} wide>
    <div
      className="flex flex-col gap-5 outline-none"
      onKeyDown={(event) => {
        if (event.key !== " " || event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        toggle();
      }}
    >
      <div className="grid place-items-center rounded-[14px] bg-background p-3">
        <video
          ref={video}
          src={url}
          muted={muted}
          playsInline
          onEnded={() => { setPlaying(false); selectAt(duration); }}
          className="max-h-[44dvh] w-auto max-w-full rounded-[10px] object-contain"
        />
      </div>
      <Transport
        current={playhead}
        end={clip ? start + windowSeconds : duration}
        playing={playing}
        onToggle={toggle}
        muted={muted}
        onMute={() => setMuted((value) => !value)}
        onStep={(delta) => { if (playing) { video.current?.pause(); setPlaying(false); } select(selected + delta); }}
        stepLabel={clip ? "titik mulai" : "frame"}
      />
      <Timeline
        source={source}
        duration={duration}
        playhead={playhead}
        start={start}
        windowSeconds={windowSeconds}
        onSeek={pauseAt}
        onStep={(delta) => select(selected + delta)}
        onJump={(edge) => select(edge === "start" ? 0 : stops.length - 1)}
      />
    </div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-4">
      <p className="basis-full text-sm text-muted-foreground tabular-nums sm:basis-auto">
        {clip ? `${timecode(start)} – ${timecode(start + windowSeconds)}${muted ? "" : " · disimpan tanpa suara"}` : `Frame di ${timecode(start)}`}
      </p>
      <div className="ml-auto flex gap-3">
        <Button variant="outline" onClick={onClose}>Batal</Button>
        <Button onClick={() => onChoose(start)}>{clip ? "Pakai potongan" : "Pakai frame ini"}</Button>
      </div>
    </div>
  </Modal>;
}

function Transport({ current, end, playing, onToggle, muted, onMute, onStep, stepLabel }: { current: number; end: number; playing: boolean; onToggle: () => void; muted: boolean; onMute: () => void; onStep: (delta: number) => void; stepLabel: string }) {
  const icon = "grid size-9 place-items-center rounded-full text-foreground outline-none transition-colors hover:bg-chip focus-visible:ring-3 focus-visible:ring-ring/50";
  // Narrow screens put the buttons on their own row so neither timecode gets cut off.
  return <div className="grid grid-cols-2 items-center gap-x-4 gap-y-3 [grid-template-areas:'controls_controls'_'now_end'] sm:grid-cols-[1fr_auto_1fr] sm:[grid-template-areas:'now_controls_end']">
    <div className="flex items-center gap-3 [grid-area:now] sm:justify-self-end">
      <button type="button" aria-label={muted ? "Nyalakan suara" : "Matikan suara"} aria-pressed={!muted} onClick={onMute} className={icon}>
        {muted ? <VolumeXIcon className="size-4" /> : <Volume2Icon className="size-4" />}
      </button>
      <span className="text-sm font-semibold tabular-nums">{timecode(current)}</span>
    </div>
    <div className="flex items-center justify-center gap-2 [grid-area:controls]">
      <button type="button" aria-label={`${stepLabel} sebelumnya`} onClick={() => onStep(-1)} className={icon}><SkipBackIcon className="size-4" /></button>
      <button type="button" data-autofocus aria-label={playing ? "Jeda" : "Putar"} onClick={onToggle} className="grid size-11 place-items-center rounded-full bg-foreground text-background outline-none transition-transform active:scale-95 focus-visible:ring-3 focus-visible:ring-ring/60">
        {playing ? <PauseIcon className="size-5 fill-current" /> : <PlayIcon className="ml-0.5 size-5 fill-current" />}
      </button>
      <button type="button" aria-label={`${stepLabel} berikutnya`} onClick={() => onStep(1)} className={icon}><SkipForwardIcon className="size-4" /></button>
    </div>
    <span className="justify-self-end text-sm text-muted-foreground tabular-nums [grid-area:end] sm:justify-self-start">{timecode(end)}</span>
  </div>;
}

function Timeline({ source, duration, playhead, start, windowSeconds, onSeek, onStep, onJump }: {
  source: Blob; duration: number; playhead: number; start: number; windowSeconds: number;
  onSeek: (seconds: number) => void; onStep: (delta: number) => void; onJump: (edge: "start" | "end") => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const thumbs = useFilmstrip(source, duration, width);
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const clip = windowSeconds > 0;
  const percent = (seconds: number) => `${(seconds / duration) * 100}%`;
  const step = width ? rulerStep(duration, width) : duration;
  const ticks = Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step);
  // Dragging the clip window keeps the grab point under the pointer.
  const grab = useRef(0);
  const timeAt = (clientX: number) => {
    const rect = track.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * duration;
  };

  return <div className="rounded-[14px] bg-background px-4 pt-2 pb-4">
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-label={clip ? "Titik mulai potongan" : "Posisi frame"}
      aria-valuemin={0}
      aria-valuemax={Number(duration.toFixed(3))}
      aria-valuenow={Number(start.toFixed(3))}
      aria-valuetext={timecode(start)}
      className="relative cursor-pointer touch-none rounded-[10px] outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        const at = timeAt(event.clientX);
        grab.current = clip && at >= start && at <= start + windowSeconds ? at - start : clip ? windowSeconds / 2 : 0;
        onSeek(at - grab.current);
      }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) onSeek(timeAt(event.clientX) - grab.current); }}
      onKeyDown={(event) => {
        const moves: Record<string, () => void> = {
          ArrowLeft: () => onStep(event.shiftKey ? -10 : -1),
          ArrowRight: () => onStep(event.shiftKey ? 10 : 1),
          Home: () => onJump("start"),
          End: () => onJump("end"),
        };
        const move = moves[event.key];
        if (!move) return;
        event.preventDefault();
        move();
      }}
    >
      <div aria-hidden className="relative h-7 text-[11px] text-muted-foreground tabular-nums">
        {ticks.map((tick) => (
          <span key={tick} className="absolute top-0 bottom-0 border-l border-foreground/10" style={{ left: percent(tick) }}>
            {/* The label sits right of its tick, except where that would run past the strip. */}
            <span className={cn("absolute top-1.5", (duration - tick) / duration * width < 28 ? "right-1.5" : "left-1.5")}>{rulerLabel(tick, duration)}</span>
          </span>
        ))}
      </div>
      <div aria-hidden className="relative h-16 overflow-hidden rounded-[10px] bg-chip">
        <div className="flex h-full">
          {thumbs.map((thumb, i) => <img key={i} src={thumb} alt="" draggable={false} className="h-full min-w-0 flex-1 object-cover" />)}
        </div>
        {clip && <>
          <div className="absolute inset-y-0 left-0 bg-black/60" style={{ width: percent(start) }} />
          <div className="absolute inset-y-0 right-0 bg-black/60" style={{ left: percent(start + windowSeconds) }} />
          <div className="absolute inset-y-0 cursor-grab rounded-[10px] ring-3 ring-foreground ring-inset active:cursor-grabbing" style={{ left: percent(start), width: percent(windowSeconds) }} />
        </>}
      </div>
      <div aria-hidden className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: percent(playhead) }}>
        <span className="absolute -top-1 left-1/2 size-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-foreground" />
      </div>
    </div>
  </div>;
}

function rulerLabel(seconds: number, duration: number) {
  if (duration < 60) return Number.isInteger(seconds) ? String(seconds).padStart(2, "0") : seconds.toFixed(1);
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

const THUMB_HEIGHT = 64;

/** Object URLs for enough thumbnails to tile a strip `width` pixels wide; [] until ready. */
function useFilmstrip(source: Blob, duration: number, width: number) {
  const [thumbs, setThumbs] = useState<string[]>([]);
  // Decode once per tenth of the width so window resizes do not redecode on every pixel.
  const count = width ? Math.min(40, Math.max(4, Math.ceil(width / (THUMB_HEIGHT * 0.75)))) : 0;
  const bucket = Math.ceil(count / 4) * 4;
  useEffect(() => {
    if (!bucket) return;
    const controller = new AbortController();
    let urls: string[] = [];
    void filmstrip(source, duration, bucket, THUMB_HEIGHT * 2, controller.signal).then((blobs) => {
      urls = blobs.map((blob) => URL.createObjectURL(blob));
      setThumbs(urls);
    }, () => {});
    return () => { controller.abort(); urls.forEach((url) => URL.revokeObjectURL(url)); };
  }, [source, duration, bucket]);
  return thumbs;
}
