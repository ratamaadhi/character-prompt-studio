// The goo skin's signature move: an SVG blur + alpha-threshold filter applied to small
// liquid shapes only. It is never applied to an element that contains text; text sits
// on a separate layer above the filtered shapes.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { handleSelectionKeys } from "@/lib/selection-keyboard";

export function GooDefs() {
  return (
    <svg aria-hidden width="0" height="0" className="absolute">
      <defs>
        <filter id="goo" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="blur" />
          <feColorMatrix in="blur" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" />
        </filter>
      </defs>
    </svg>
  );
}

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// ---------- Selection pill with a trailing drop ----------

const pillMotion = { duration: 300, easing: "cubic-bezier(.6,0,.2,1)" };
const trailMotion = { delay: 140, duration: 500, easing: "cubic-bezier(.5,0,.2,1)" };
const trailSize = 24;

export interface GooTabItem {
  key: string;
  label: ReactNode;
  render: (props: { className: string; children: ReactNode }) => ReactNode;
}

type Box = { left: number; top: number; width: number; height: number };

/**
 * Navigation items with a sodium pill that melts between them. Horizontal in the
 * narrow top strip, vertical in the sidebar; `itemClassName` sizes the items.
 */
export function GooTabs({ items, activeKey, vertical = false, itemClassName }: {
  items: GooTabItem[];
  activeKey: string | undefined;
  vertical?: boolean;
  itemClassName?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const refs = useRef(new Map<string, HTMLElement>());
  const [box, setBox] = useState<Box | null>(null);
  const [trail, setTrail] = useState<Box | null>(null);

  useLayoutEffect(() => {
    const parent = wrap.current;
    const measure = () => {
      const el = activeKey ? refs.current.get(activeKey) : undefined;
      if (!el || !parent || el.getClientRects().length === 0 || parent.getClientRects().length === 0) return setBox(null);
      const a = el.getBoundingClientRect();
      const p = parent.getBoundingClientRect();
      setBox({ left: a.left - p.left, top: a.top - p.top, width: a.width, height: a.height });
    };
    measure();
    // The sidebar changes width when it opens or closes, which moves and resizes the items.
    const ro = parent ? new ResizeObserver(measure) : null;
    if (parent) ro?.observe(parent);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [activeKey]);

  // The trailing drop follows the pill a beat later; under the goo filter the two
  // read as one body of liquid stretching across and snapping back.
  useEffect(() => {
    // No active tab (e.g. on Pengaturan): drop the trailing blob with the pill, or it
    // lingers on its own as a stray dot.
    if (!box || prefersReducedMotion()) return setTrail(box);
    const t = setTimeout(() => setTrail(box), trailMotion.delay);
    return () => clearTimeout(t);
  }, [box]);

  // The filtered layer overhangs the items by 16px so the blur is not clipped.
  const pad = 16;
  return (
    <div ref={wrap} className={cn("relative flex", vertical ? "flex-col gap-1" : "items-center")}>
      <div aria-hidden className="pointer-events-none absolute -inset-4" style={{ filter: "url(#goo)" }}>
        {box && (
          <span
            className="absolute rounded-full bg-sodium transition-[left,top,width,height]"
            style={{
              left: box.left + pad,
              top: box.top + pad,
              width: box.width,
              height: box.height,
              transitionDuration: `${pillMotion.duration}ms`,
              transitionTimingFunction: pillMotion.easing,
            }}
          />
        )}
        {trail && (
          <span
            className="absolute rounded-full bg-sodium transition-[left,top]"
            style={{
              left: trail.left + pad + (trail.width - trailSize) / 2,
              top: trail.top + pad + (trail.height - trailSize) / 2,
              width: trailSize,
              height: trailSize,
              transitionDuration: `${trailMotion.duration}ms`,
              transitionTimingFunction: trailMotion.easing,
            }}
          />
        )}
      </div>
      {items.map((item) => (
        <span key={item.key} ref={(el) => void (el ? refs.current.set(item.key, el) : refs.current.delete(item.key))} className={cn("relative", vertical && "flex")}>
          {item.render({
            className: cn(
              "relative z-10 inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              item.key === activeKey ? "text-on-sodium" : "text-muted-foreground hover:text-foreground",
              itemClassName,
            ),
            children: item.label,
          })}
        </span>
      ))}
    </div>
  );
}

/** Animates the fill between radio buttons (or tabs) that sit in one row or a grid. */
export function GooSegments({ label, value, className, children, kind = "radio", activation = "auto" }: {
  label: string;
  value: string | number;
  className: string;
  children: ReactNode;
  /** "tab" renders a tablist and follows the `aria-selected` tab instead of the checked radio. */
  kind?: "radio" | "tab";
  activation?: "auto" | "manual";
}) {
  const track = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const trail = useRef<HTMLSpanElement>(null);
  const selected = useRef<Element | null>(null);
  const animations = useRef<Animation[]>([]);

  const stop = useCallback(() => {
    for (const animation of animations.current) {
      animation.onfinish = null;
      animation.cancel();
    }
    animations.current = [];
    track.current?.removeAttribute("data-goo-moving");
  }, []);

  useLayoutEffect(() => {
    const group = track.current;
    const from = selected.current;
    const to = group?.querySelector(kind === "tab" ? '[role="tab"][aria-selected="true"]' : '[role="radio"][aria-checked="true"]') ?? null;
    selected.current = to;
    if (!group || !from || !to || from === to || !pill.current || !trail.current) return;
    if (prefersReducedMotion()) {
      stop();
      return;
    }

    // A scrolling track moves its absolute layer with the content, so measure from the
    // content origin rather than the visible edge.
    const box = group.getBoundingClientRect();
    const trackBox = { left: box.left - group.scrollLeft, top: box.top - group.scrollTop };
    const destination = to.getBoundingClientRect();
    const moving = animations.current.length > 0;
    const start = (moving ? pill.current : from).getBoundingClientRect();
    const trailStart = moving ? trail.current.getBoundingClientRect() : start;
    const position = (box: DOMRect, width = box.width, height = box.height): Keyframe => ({
      transform: `translate(${box.left - trackBox.left + (box.width - width) / 2}px, ${box.top - trackBox.top + (box.height - height) / 2}px)`,
      width: `${width}px`,
      height: `${height}px`,
    });

    stop();
    group.setAttribute("data-goo-moving", "");
    const slide = pill.current.animate([position(start), position(destination)], { ...pillMotion, fill: "both" });
    const follow = trail.current.animate(
      [position(trailStart, trailSize, trailSize), position(destination, trailSize, trailSize)],
      { ...trailMotion, fill: "both" },
    );
    animations.current = [slide, follow];
    follow.onfinish = stop;
  }, [value, kind, stop]);

  useEffect(() => {
    window.addEventListener("resize", stop);
    return () => {
      window.removeEventListener("resize", stop);
      stop();
    };
  }, [stop]);

  return (
    <div ref={track} role={kind === "tab" ? "tablist" : "radiogroup"} aria-label={label} onKeyDown={(event) => handleSelectionKeys(event, kind, activation)} className={cn(
      "group/goo relative isolate motion-safe:data-[goo-moving]:[&>[aria-checked=true]]:bg-transparent motion-safe:data-[goo-moving]:[&>[aria-selected=true]]:bg-transparent motion-safe:data-[goo-moving]:[&>[aria-selected=true]]:shadow-none",
      className,
    )}>
      <div aria-hidden className="pointer-events-none invisible absolute inset-0 -z-10 group-data-[goo-moving]/goo:visible motion-reduce:hidden" style={{ filter: "url(#goo)" }}>
        <span ref={pill} className="absolute top-0 left-0 rounded-full bg-card" />
        <span ref={trail} className="absolute top-0 left-0 rounded-full bg-card" />
      </div>
      {children}
    </div>
  );
}

// ---------- Analysis loader: three merging drops ----------

export function GooLoader({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("relative h-10 w-28", className)} style={{ filter: "url(#goo)" }}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="goo-drop absolute top-1/2 size-5 -translate-y-1/2 rounded-full bg-liquid"
          style={{ animationDelay: `${i * -0.8}s` }}
        />
      ))}
    </div>
  );
}

// ---------- Copy drip: a drop falls from "Salin prompt" into the Flow strip ----------

interface Drip {
  id: number;
  from: DOMRect;
  to: DOMRect;
}

/**
 * Returns `drip(fromEl)`. The target is the element marked `data-drip-target`.
 * Render `{overlay}` once in the page.
 */
export function useCopyDrip(onLand?: () => void) {
  const [drips, setDrips] = useState<Drip[]>([]);
  const seq = useRef(0);

  const drip = useCallback(
    (fromEl: HTMLElement | null) => {
      const target = document.querySelector<HTMLElement>("[data-drip-target]");
      if (!fromEl || !target || prefersReducedMotion()) {
        onLand?.();
        return;
      }
      const id = ++seq.current;
      setDrips((d) => [...d, { id, from: fromEl.getBoundingClientRect(), to: target.getBoundingClientRect() }]);
      setTimeout(() => {
        setDrips((d) => d.filter((x) => x.id !== id));
        onLand?.();
      }, 900);
    },
    [onLand],
  );

  // The first copy interaction mounts the portal after hydration.
  const overlay =
    drips.length === 0
      ? null
      : createPortal(
          <div aria-hidden className="pointer-events-none fixed inset-0 z-50" style={{ filter: "url(#goo)" }}>
            {drips.map((d) => (
              <DripShape key={d.id} drip={d} />
            ))}
          </div>,
          document.body,
        );

  return { drip, overlay };
}

function DripShape({ drip }: { drip: Drip }) {
  const drop = useRef<HTMLSpanElement>(null);
  const neck = useRef<HTMLSpanElement>(null);
  const { from, to } = drip;
  const startX = from.left + from.width / 2 - 10;
  const startY = from.bottom - 16;
  const endX = Math.min(Math.max(startX, to.left + 24), to.right - 44);
  const endY = to.top + to.height / 2 - 10;

  useEffect(() => {
    drop.current?.animate(
      [
        { transform: "translate(0,0) scale(.6)" },
        { transform: "translate(0,18px) scale(1)", offset: 0.25 },
        { transform: `translate(${endX - startX}px,${endY - startY}px) scale(.9)`, offset: 0.85 },
        { transform: `translate(${endX - startX}px,${endY - startY}px) scale(0)` },
      ],
      { duration: 900, easing: "cubic-bezier(.5,0,.4,1)", fill: "forwards" },
    );
    neck.current?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], { duration: 400, fill: "forwards" });
  }, [endX, endY, startX, startY]);

  return (
    <>
      <span
        ref={neck}
        className="absolute rounded-full bg-liquid"
        style={{ left: from.left + from.width / 2 - 24, top: from.bottom - 14, width: 48, height: 14 }}
      />
      <span ref={drop} className="absolute size-5 rounded-full bg-liquid" style={{ left: startX, top: startY }} />
    </>
  );
}
