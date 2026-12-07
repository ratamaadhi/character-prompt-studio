// The goo skin's signature move: an SVG blur + alpha-threshold filter applied to small
// liquid shapes only. It is never applied to an element that contains text; text sits
// on a separate layer above the filtered shapes.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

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

// ---------- Tab pill that melts between menu items ----------

export interface GooTabItem {
  key: string;
  label: ReactNode;
  render: (props: { className: string; children: ReactNode }) => ReactNode;
}

export function GooTabs({ items, activeKey }: { items: GooTabItem[]; activeKey: string | undefined }) {
  const wrap = useRef<HTMLDivElement>(null);
  const refs = useRef(new Map<string, HTMLElement>());
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);
  const [trail, setTrail] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const el = activeKey ? refs.current.get(activeKey) : undefined;
      const parent = wrap.current;
      if (!el || !parent) return setBox(null);
      const a = el.getBoundingClientRect();
      const p = parent.getBoundingClientRect();
      setBox({ left: a.left - p.left, width: a.width });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [activeKey]);

  // The trailing drop follows the pill a beat later; under the goo filter the two
  // read as one body of liquid stretching across and snapping back.
  useEffect(() => {
    // No active tab (e.g. on Pengaturan): drop the trailing blob with the pill, or it
    // lingers on its own as a stray dot.
    if (!box || prefersReducedMotion()) return setTrail(box);
    const t = setTimeout(() => setTrail(box), 140);
    return () => clearTimeout(t);
  }, [box]);

  return (
    <div ref={wrap} className="relative flex items-center">
      <div aria-hidden className="pointer-events-none absolute inset-y-0 -inset-x-4" style={{ filter: "url(#goo)" }}>
        {box && (
          <span
            className="absolute top-1/2 h-9 -translate-y-1/2 rounded-full bg-sodium transition-[left,width] duration-300 ease-[cubic-bezier(.6,0,.2,1)]"
            style={{ left: box.left + 16, width: box.width }}
          />
        )}
        {trail && (
          <span
            className="absolute top-1/2 h-6 -translate-y-1/2 rounded-full bg-sodium transition-[left,width] duration-500 ease-[cubic-bezier(.5,0,.2,1)]"
            style={{ left: trail.left + 16 + trail.width / 2 - 12, width: 24 }}
          />
        )}
      </div>
      {items.map((item) => (
        <span key={item.key} ref={(el) => void (el ? refs.current.set(item.key, el) : refs.current.delete(item.key))} className="relative">
          {item.render({
            className: cn(
              "relative z-10 inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              item.key === activeKey ? "text-on-sodium" : "text-muted-foreground hover:text-foreground",
            ),
            children: item.label,
          })}
        </span>
      ))}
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
