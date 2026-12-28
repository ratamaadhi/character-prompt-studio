import { MinusIcon, PlusIcon } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";
import { FIT, MAX_ZOOM, pan, swipeStep, zoomAt, type Point, type ZoomFrame, type ZoomView } from "@/lib/zoom";

const STEP = 1.5;
const DOUBLE_CLICK_SCALE = 2.5;

export interface Zoom {
  image: RefObject<HTMLImageElement | null>;
  view: ZoomView;
  /** Zoom towards a spot on screen, or the centre when none is given. */
  by: (factor: number, at?: Point) => void;
  move: (dx: number, dy: number) => void;
  stepIn: () => void;
  stepOut: () => void;
  reset: () => void;
}

/** Zoom state of the photo at `src`; another photo starts whole again. */
export function useZoom(src: string): Zoom {
  const image = useRef<HTMLImageElement>(null);
  const [state, setState] = useState({ src, view: FIT });
  const view = state.src === src ? state.view : FIT;

  function update(change: (view: ZoomView, frame: ZoomFrame, box: DOMRect) => ZoomView) {
    const element = image.current;
    const box = element?.parentElement?.getBoundingClientRect();
    if (!element?.naturalWidth || !box?.width) return;
    const frame = { width: box.width, height: box.height, imageWidth: element.naturalWidth, imageHeight: element.naturalHeight };
    setState((previous) => ({ src, view: change(previous.src === src ? previous.view : FIT, frame, box) }));
  }

  const by: Zoom["by"] = (factor, at) =>
    update((current, frame, box) =>
      zoomAt(current, factor, at ? { x: at.x - box.left - box.width / 2, y: at.y - box.top - box.height / 2 } : { x: 0, y: 0 }, frame),
    );
  return {
    image,
    view,
    by,
    move: (dx, dy) => update((current, frame) => pan(current, dx, dy, frame)),
    stepIn: () => by(STEP),
    stepOut: () => by(1 / STEP),
    reset: () => setState({ src, view: FIT }),
  };
}

export function ZoomControls({ zoom }: { zoom: Zoom }) {
  const { intlLocale, t } = useLocale();
  const { scale } = zoom.view;
  // aria-disabled, because a button that turns disabled drops the focus and the arrow keys with it.
  return (
    <div role="group" aria-label={t("Zoom gambar", "Image zoom")} className="flex shrink-0 items-center gap-1 *:aria-disabled:opacity-50">
      <Button type="button" variant="ghost" size="icon" aria-label={t("Perkecil", "Zoom out")} aria-disabled={scale <= 1} onClick={zoom.stepOut}>
        <MinusIcon />
      </Button>
      <Button type="button" variant="ghost" size="sm" className="min-w-11 tabular-nums" aria-label={t("Tampilkan utuh", "Fit image")} aria-disabled={scale <= 1} onClick={zoom.reset}>
        {scale.toLocaleString(intlLocale, { maximumFractionDigits: 1 })}×
      </Button>
      <Button type="button" variant="ghost" size="icon" aria-label={t("Perbesar", "Zoom in")} aria-disabled={scale >= MAX_ZOOM} onClick={zoom.stepIn}>
        <PlusIcon />
      </Button>
    </div>
  );
}

/** A photo that zooms with the wheel, a pinch or a double click, and drags once zoomed. A swipe on the whole photo calls `onSwipe`. */
export function ZoomablePhoto({ src, name, zoom, onSwipe, onError }: { src: string; name: string; zoom: Zoom; onSwipe?: ((step: -1 | 1) => void) | undefined; onError: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const swipeStart = useRef<Point | null>(null);
  const { scale, x, y } = zoom.view;
  const zoomBy = useRef(zoom.by);
  useEffect(() => { zoomBy.current = zoom.by; });

  // React's wheel listener is passive, so it could not keep the page from zooming on a trackpad pinch.
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY;
      zoomBy.current(Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.002)), { x: event.clientX, y: event.clientY });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, point);
    swipeStart.current = event.pointerType !== "mouse" && scale === 1 && pointers.current.size === 1 ? point : null;
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    // A release can go missing, e.g. behind the context menu; the photo must not stick to the mouse.
    if (!event.buttons) return void pointers.current.delete(event.pointerId);
    const point = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, point);
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    if (!other) return zoom.move(point.x - before.x, point.y - before.y);
    // The midpoint moves half as far as the one finger that moved.
    zoom.move((point.x - before.x) / 2, (point.y - before.y) / 2);
    const distance = Math.hypot(before.x - other.x, before.y - other.y);
    if (distance) zoom.by(Math.hypot(point.x - other.x, point.y - other.y) / distance, { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 });
  }

  function up(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || event.type === "pointercancel") return;
    const step = swipeStep(event.clientX - start.x, event.clientY - start.y);
    if (step) onSwipe?.(step);
  }

  return (
    <div
      ref={stage}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={(event) => (scale > 1 ? zoom.reset() : zoom.by(DOUBLE_CLICK_SCALE, { x: event.clientX, y: event.clientY }))}
      className={cn("size-full min-h-0 min-w-0 touch-none select-none", scale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in")}
    >
      <img
        ref={zoom.image}
        src={src}
        alt={name}
        draggable={false}
        style={{ transform: `translate(${x}px, ${y}px) scale(${scale})` }}
        className="block size-full object-contain"
        onError={onError}
      />
    </div>
  );
}
