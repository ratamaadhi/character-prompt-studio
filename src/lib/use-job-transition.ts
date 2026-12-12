import { useEffect, useRef } from "react";

export function useJobTransition(jobId: string | undefined, seededFrom: string | undefined, reset: () => void) {
  const previous = useRef(jobId);
  const resetRef = useRef(reset);
  resetRef.current = reset;
  useEffect(() => {
    const prev = previous.current;
    previous.current = jobId;
    if (!prev && jobId && seededFrom !== jobId) resetRef.current();
  }, [jobId, seededFrom]);
}
