import { useEffect, useState } from 'react';

/**
 * Keep time in state because React Compiler forbids reading the clock during render.
 * Return zero initially to skip relative time, then sample on mount and at intervals.
 */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      setNow(Date.now());
      timer = setTimeout(tick, intervalMs);
    };
    const initial = setTimeout(tick, 0);
    return () => {
      clearTimeout(initial);
      if (timer) clearTimeout(timer);
    };
  }, [intervalMs]);
  return now;
}
