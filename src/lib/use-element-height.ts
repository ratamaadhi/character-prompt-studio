import { useCallback, useState } from "react";

/** Live border-box height of an element in px (0 until it mounts). Pass `ref` to the element. */
export function useElementHeight() {
  const [height, setHeight] = useState(0);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const observer = new ResizeObserver(() => setHeight(el.getBoundingClientRect().height));
    observer.observe(el);
    // The observer disconnects with the element; React calls this ref with null on unmount.
    return () => observer.disconnect();
  }, []);
  return [height, ref] as const;
}
