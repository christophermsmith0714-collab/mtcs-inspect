import { startTransition, useEffect, useState } from "react";

// Give the first screen a paint before mounting long lists below it.
// User input can interrupt that work or request the entire list immediately.
export function useDeferredRows(defer: boolean) {
  const [ready, setReady] = useState(!defer);
  useEffect(() => {
    if (ready) return;
    const frame = requestAnimationFrame(() => startTransition(() => setReady(true)));
    return () => cancelAnimationFrame(frame);
  }, [ready]);
  return [ready, () => setReady(true)] as const;
}
