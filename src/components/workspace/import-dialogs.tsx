import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon, Volume2Icon, VolumeXIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useLocale } from "@/lib/locale";
import { importItemThumbnail } from "@/server/api";
import { cn } from "@/lib/utils";
import type { ImportItem } from "@/core/media/url-import";
import { filmstrip } from "@/lib/media/clip";
import { mediaTime, nearestFrame, panView, revealInView, rulerStep, timecode, timelineFrames, zoomView, type TimelineView } from "@/lib/media/import-ui";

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
  const { t } = useLocale();
  return <Modal title={t("Pasang yt-dlp", "Install yt-dlp")} onClose={onClose}>
    <p>{t("Impor dari URL butuh yt-dlp (~40 MB) dari GitHub resmi. Unduh sekarang?", "URL import needs yt-dlp (~40 MB) from the official GitHub release. Download now?")}</p>
    <div className="flex flex-wrap justify-end gap-3"><Button variant="outline" onClick={onClose}>{t("Batal", "Cancel")}</Button><Button disabled={busy} onClick={onInstall}>{busy ? t("Mengunduh yt-dlp…", "Downloading yt-dlp…") : t("Unduh sekarang", "Download now")}</Button></div>
  </Modal>;
}

function ImportThumbnail({ sessionId, item }: { sessionId: string; item: ImportItem }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => { let active = true; void importItemThumbnail({ data: { sessionId, index: item.index } }).then((image) => { if (active) setSrc(`data:${image.mimeType};base64,${image.base64}`); }).catch(() => {}); return () => { active = false; }; }, [sessionId, item.index]);
  return <div className="relative aspect-square overflow-hidden rounded-xl bg-chip">{src && <img src={src} alt="" className="size-full object-cover" />}{item.kind === "video" && <span className="absolute right-2 bottom-2 rounded-full bg-black/75 px-2 py-1 text-xs text-white">Video{item.durationSeconds != null && ` · ${mediaTime(item.durationSeconds)}`}</span>}</div>;
}

export function ItemDialog({ sessionId, items, kind, onChoose, onClose }: { sessionId: string; items: ImportItem[]; kind: "image" | "video"; onChoose: (item: ImportItem) => void; onClose: () => void }) {
  const { t } = useLocale();
  // The first usable item starts selected, so the focused tile and the confirm button agree.
  const [selected, setSelected] = useState<ImportItem | undefined>(() => items.find((item) => kind !== "video" || item.kind === "video"));
  return <Modal title={t("Pilih media dari postingan", "Choose media from post")} onClose={onClose}>
    <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-4">{items.map((item) => {
      const disabled = kind === "video" && item.kind !== "video";
      return <button key={item.index} type="button" disabled={disabled} aria-pressed={selected?.index === item.index} onClick={() => setSelected(item)} onDoubleClick={() => onChoose(item)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onChoose(item); } }} className="rounded-xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring aria-pressed:ring-3 aria-pressed:ring-primary disabled:opacity-50">
        <ImportThumbnail sessionId={sessionId} item={item} />{disabled && <span className="mt-1 block text-xs">{t("bukan video", "not a video")}</span>}
      </button>;
    })}</div>
    <div className="flex justify-end gap-3"><Button variant="outline" onClick={onClose}>{t("Batal", "Cancel")}</Button><Button disabled={!selected} onClick={() => selected && onChoose(selected)}>{t("Pakai di slot ini", "Use in this slot")}</Button></div>
  </Modal>;
}

const CLIP_SECONDS = 15;

/** Preview, transport and a filmstrip timeline for picking one frame or a 15-second clip start. */
export function VideoSelectionDialog({ source, mode, duration, frames, onChoose, onClose }: { source: Blob; mode: "clip" | "frame"; duration: number; frames: number[]; onChoose: (seconds: number) => void; onClose: () => void }) {
  const { t } = useLocale();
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

  return <Modal title={clip ? t("Pilih potongan video", "Choose video clip") : t("Pilih frame", "Choose frame")} onClose={onClose} wide>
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
        stepLabel={clip ? t("titik mulai", "start point") : "frame"}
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
        {clip
          ? `${timecode(start)} – ${timecode(start + windowSeconds)}${muted ? "" : t(" · disimpan tanpa suara", " · saved without audio")}`
          : t(`Frame di ${timecode(start)}`, `Frame at ${timecode(start)}`)}
      </p>
      <div className="ml-auto flex gap-3">
        <Button variant="outline" onClick={onClose}>{t("Batal", "Cancel")}</Button>
        <Button onClick={() => onChoose(start)}>{clip ? t("Pakai potongan", "Use clip") : t("Pakai frame ini", "Use this frame")}</Button>
      </div>
    </div>
  </Modal>;
}

function Transport({ current, end, playing, onToggle, muted, onMute, onStep, stepLabel }: { current: number; end: number; playing: boolean; onToggle: () => void; muted: boolean; onMute: () => void; onStep: (delta: number) => void; stepLabel: string }) {
  const { t } = useLocale();
  const icon = "grid size-9 place-items-center rounded-full text-foreground outline-none transition-colors hover:bg-chip focus-visible:ring-3 focus-visible:ring-ring/50";
  // Narrow screens put the buttons on their own row so neither timecode gets cut off.
  return <div className="grid grid-cols-2 items-center gap-x-4 gap-y-3 [grid-template-areas:'controls_controls'_'now_end'] sm:grid-cols-[1fr_auto_1fr] sm:[grid-template-areas:'now_controls_end']">
    <div className="flex items-center gap-3 [grid-area:now] sm:justify-self-end">
      <button type="button" aria-label={muted ? t("Nyalakan suara", "Unmute") : t("Matikan suara", "Mute")} aria-pressed={!muted} onClick={onMute} className={icon}>
        {muted ? <VolumeXIcon className="size-4" /> : <Volume2Icon className="size-4" />}
      </button>
      <span className="text-sm font-semibold tabular-nums">{timecode(current)}</span>
    </div>
    <div className="flex items-center justify-center gap-2 [grid-area:controls]">
      <button type="button" aria-label={t(`${stepLabel} sebelumnya`, `Previous ${stepLabel}`)} onClick={() => onStep(-1)} className={icon}><SkipBackIcon className="size-4" /></button>
      <button type="button" data-autofocus aria-label={playing ? t("Jeda", "Pause") : t("Putar", "Play")} onClick={onToggle} className="grid size-11 place-items-center rounded-full bg-foreground text-background outline-none transition-transform active:scale-95 focus-visible:ring-3 focus-visible:ring-ring/60">
        {playing ? <PauseIcon className="size-5 fill-current" /> : <PlayIcon className="ml-0.5 size-5 fill-current" />}
      </button>
      <button type="button" aria-label={t(`${stepLabel} berikutnya`, `Next ${stepLabel}`)} onClick={() => onStep(1)} className={icon}><SkipForwardIcon className="size-4" /></button>
    </div>
    <span className="justify-self-end text-sm text-muted-foreground tabular-nums [grid-area:end] sm:justify-self-start">{timecode(end)}</span>
  </div>;
}

/** Shortest visible stretch when zoomed all the way in. */
const minSpan = (clip: boolean) => (clip ? CLIP_SECONDS * 3 : 5);
const ZOOM_STEP = 2;

function Timeline({ source, duration, playhead, start, windowSeconds, onSeek, onStep, onJump }: {
  source: Blob; duration: number; playhead: number; start: number; windowSeconds: number;
  onSeek: (seconds: number) => void; onStep: (delta: number) => void; onJump: (edge: "start" | "end") => void;
}) {
  const { t } = useLocale();
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const clip = windowSeconds > 0;
  const [view, setView] = useState<TimelineView>({ start: 0, span: duration });
  const thumbs = useFilmstrip(source, duration, view, width);
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Keep the chosen frame or clip window, and the playhead while playing, on screen.
  useEffect(() => { setView((current) => revealInView(current, duration, start, start + windowSeconds)); }, [duration, start, windowSeconds]);
  useEffect(() => { setView((current) => revealInView(current, duration, playhead, playhead)); }, [duration, playhead]);

  const zoomable = duration > minSpan(clip);
  const zoomedIn = view.span < duration;
  const canZoomIn = view.span > Math.min(duration, minSpan(clip)) + 1e-6;
  // The buttons and keys zoom around the selection and keep all of it in view.
  const zoom = (factor: number) => {
    const anchor = clip ? start + windowSeconds / 2 : playhead;
    setView((current) => revealInView(zoomView(current, duration, factor, anchor, minSpan(clip)), duration, start, start + windowSeconds));
  };

  // ⌘/Ctrl + scroll (and trackpad pinch) zooms at the pointer; sideways or Shift + scroll pans.
  // Registered by hand because React's wheel listener is passive and cannot stop the page zooming.
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    function onWheel(event: WheelEvent) {
      const rect = element!.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        setView((current) => zoomView(current, duration, Math.exp(-event.deltaY * 0.01), current.start + ((event.clientX - rect.left) / rect.width) * current.span, minSpan(clip)));
        return;
      }
      const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      if (!delta) return;
      event.preventDefault();
      setView((current) => panView(current, duration, (delta / rect.width) * current.span));
    }
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [duration, clip]);

  const position = (seconds: number) => `${((seconds - view.start) / view.span) * 100}%`;
  const length = (seconds: number) => `${(seconds / view.span) * 100}%`;
  const step = width ? rulerStep(view.span, width) : view.span;
  const firstTick = Math.ceil(view.start / step - 1e-9) * step;
  const ticks = Array.from({ length: Math.max(0, Math.floor((view.start + view.span - firstTick) / step + 1e-9) + 1) }, (_, i) => firstTick + i * step);
  // Dragging the clip window keeps the grab point under the pointer.
  const grab = useRef(0);
  const timeAt = (clientX: number) => {
    const rect = track.current!.getBoundingClientRect();
    return view.start + Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * view.span;
  };

  return <div className="flex flex-col gap-2 rounded-[14px] bg-background px-4 pt-2 pb-4">
    {zoomable && (
      <div className="flex items-center justify-end gap-1">
        {zoomedIn && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setView({ start: 0, span: duration })}>{t("Seluruh video", "Full video")}</Button>
        )}
        <ZoomButton label={t("Perkecil timeline", "Zoom out timeline")} disabled={!zoomedIn} onClick={() => zoom(1 / ZOOM_STEP)}><ZoomOutIcon className="size-4" /></ZoomButton>
        <ZoomButton label={t("Perbesar timeline", "Zoom in timeline")} disabled={!canZoomIn} onClick={() => zoom(ZOOM_STEP)}><ZoomInIcon className="size-4" /></ZoomButton>
      </div>
    )}
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-label={clip ? t("Titik mulai potongan", "Clip start position") : t("Posisi frame", "Frame position")}
      aria-valuemin={0}
      aria-valuemax={Number(duration.toFixed(3))}
      aria-valuenow={Number(start.toFixed(3))}
      aria-valuetext={timecode(start)}
      aria-keyshortcuts={zoomable ? "+ -" : undefined}
      className="relative cursor-pointer touch-none overflow-x-clip rounded-[10px] outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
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
          ...(zoomable ? { "+": () => zoom(ZOOM_STEP), "=": () => zoom(ZOOM_STEP), "-": () => zoom(1 / ZOOM_STEP) } : {}),
        };
        const move = moves[event.key];
        if (!move) return;
        event.preventDefault();
        move();
      }}
    >
      <div aria-hidden className="relative h-7 text-[11px] text-muted-foreground tabular-nums">
        {ticks.map((tick) => (
          <span key={tick} className="absolute top-0 bottom-0 border-l border-foreground/10" style={{ left: position(tick) }}>
            {/* A label too close to the end to fit is left out rather than crowding its neighbour. */}
            {((view.start + view.span - tick) / view.span) * width >= 44 && <span className="absolute top-1.5 left-1.5 whitespace-nowrap">{rulerLabel(tick, duration, step)}</span>}
          </span>
        ))}
      </div>
      <div aria-hidden className="relative h-16 overflow-hidden rounded-[10px] bg-chip">
        {thumbs.map((thumb) => (
          <img key={thumb.url} src={thumb.url} alt="" draggable={false} className="absolute inset-y-0 h-full object-cover" style={{ left: position(thumb.seconds - thumb.span / 2), width: length(thumb.span) }} />
        ))}
        {clip && <>
          <div className="absolute inset-y-0 left-0 bg-black/60" style={{ width: position(start) }} />
          <div className="absolute inset-y-0 right-0 bg-black/60" style={{ left: position(start + windowSeconds) }} />
          <div className="absolute inset-y-0 cursor-grab rounded-[10px] ring-3 ring-foreground ring-inset active:cursor-grabbing" style={{ left: position(start), width: length(windowSeconds) }} />
        </>}
      </div>
      <div aria-hidden className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: position(playhead) }}>
        <span className="absolute -top-1 left-1/2 size-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-foreground" />
      </div>
    </div>
    {zoomedIn && <Overview duration={duration} view={view} start={start} windowSeconds={windowSeconds} playhead={playhead} onPan={(seconds) => setView((current) => panView(current, duration, seconds - current.start))} />}
  </div>;
}

function ZoomButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  const { t } = useLocale();
  return <Tooltip>
    <TooltipTrigger asChild>
      <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="grid size-8 place-items-center rounded-full text-foreground outline-none transition-colors hover:bg-chip focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40 disabled:hover:bg-transparent">
        {children}
      </button>
    </TooltipTrigger>
    <TooltipContent side="top">{label} (⌘/Ctrl + {t("gulir", "scroll")})</TooltipContent>
  </Tooltip>;
}

/** The whole video in miniature: where the zoomed view, the selection and the playhead sit. Drag to pan. */
function Overview({ duration, view, start, windowSeconds, playhead, onPan }: { duration: number; view: TimelineView; start: number; windowSeconds: number; playhead: number; onPan: (viewStart: number) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const grab = useRef(0);
  const percent = (seconds: number) => `${(seconds / duration) * 100}%`;
  const timeAt = (clientX: number) => {
    const rect = bar.current!.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * duration;
  };
  return <div
    ref={bar}
    aria-hidden
    className="relative h-3 cursor-grab touch-none rounded-full bg-chip active:cursor-grabbing"
    onPointerDown={(event) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      const at = timeAt(event.clientX);
      grab.current = at >= view.start && at <= view.start + view.span ? at - view.start : view.span / 2;
      onPan(at - grab.current);
    }}
    onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) onPan(timeAt(event.clientX) - grab.current); }}
  >
    {windowSeconds > 0 && <div className="absolute inset-y-0.5 rounded-full bg-foreground/60" style={{ left: percent(start), width: `max(${percent(windowSeconds)}, 4px)` }} />}
    <div className="absolute inset-y-0 rounded-full bg-foreground/10 ring-1 ring-foreground/50 ring-inset" style={{ left: percent(view.start), width: percent(view.span) }} />
    <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: percent(playhead) }} />
  </div>;
}

function rulerLabel(seconds: number, duration: number, step: number) {
  const decimals = step < 1 ? 1 : 0;
  if (duration < 60) return decimals ? seconds.toFixed(1) : String(Math.round(seconds)).padStart(2, "0");
  const rest = (seconds % 60).toFixed(decimals).padStart(decimals ? 4 : 2, "0");
  return `${Math.floor(seconds / 60)}:${rest}`;
}

const THUMB_HEIGHT = 64;

/** Thumbnails tiling the visible part of the timeline. The previous set stays, correctly placed, until the next is decoded. */
function useFilmstrip(source: Blob, duration: number, view: TimelineView, width: number) {
  const [thumbs, setThumbs] = useState<Array<{ seconds: number; span: number; url: string }>>([]);
  const shown = useRef<string[]>([]);
  // Coarse keys so panning by a few pixels or resizing slightly does not decode again.
  const count = width ? Math.min(40, Math.max(4, Math.ceil(width / (THUMB_HEIGHT * 0.75)))) : 0;
  const bucket = Math.ceil(count / 4) * 4;
  const span = view.span;
  const thumbSpan = bucket ? span / bucket : 0;
  const first = thumbSpan ? Math.floor(view.start / thumbSpan) : 0;
  useEffect(() => {
    if (!bucket) return;
    const controller = new AbortController();
    let urls: string[] = [];
    // Wait for zooming or panning to settle before decoding.
    const timer = window.setTimeout(() => {
      // One extra thumbnail each side so a small pan shows no gap.
      const times = Array.from({ length: bucket + 2 }, (_, i) => (first - 1 + i + 0.5) * thumbSpan).filter((t) => t >= 0 && t <= duration);
      void filmstrip(source, times, THUMB_HEIGHT * 2, controller.signal).then((frames) => {
        urls = frames.map(({ blob }) => URL.createObjectURL(blob));
        shown.current.forEach((url) => URL.revokeObjectURL(url));
        shown.current = urls;
        setThumbs(frames.map(({ seconds }, i) => ({ seconds, span: thumbSpan, url: urls[i]! })));
        urls = [];
      }, () => {});
    }, 150);
    return () => { window.clearTimeout(timer); controller.abort(); urls.forEach((url) => URL.revokeObjectURL(url)); };
  }, [source, duration, bucket, span, first, thumbSpan]);
  useEffect(() => () => shown.current.forEach((url) => URL.revokeObjectURL(url)), []);
  return thumbs;
}
