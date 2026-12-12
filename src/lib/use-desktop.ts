import { useEffect, useRef, useState } from "react";

export function useDesktop(onChange?: () => void) {
  const [isDesktop, setIsDesktop] = useState(false);
  const callback = useRef(onChange);
  callback.current = onChange;
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => { callback.current?.(); setIsDesktop(mq.matches); };
    setIsDesktop(mq.matches);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return isDesktop;
}
