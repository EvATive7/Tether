import { useRecyclingState } from '@shopify/flash-list';
import { useLayoutEffect, useRef } from 'react';

/** A new ticket also distinguishes A -> B -> A reuse while an old A request is in flight. */
export function useCellAction(id: string, conversationId?: string) {
  const [active, setActive] = useRecyclingState<string | null>(null, [conversationId, id]);
  const current = useRef<symbol | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLayoutEffect(() => () => {
    current.current = null;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, [conversationId, id]);

  const run = async (key: string, task: () => Promise<unknown>, failed: () => void, copied?: () => void) => {
    if (current.current && !copied) return;
    const ticket = Symbol();
    current.current = ticket;
    if (!copied) setActive(key);
    try {
      const result = await task();
      if (copied && result === false) throw new Error('copy_failed');
    } catch {
      if (current.current !== ticket) return;
      current.current = null;
      setActive(null);
      failed();
      return;
    }
    if (current.current !== ticket) return;
    current.current = null;
    if (copied) {
      copied();
      setActive(key);
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => setActive(null), 1400);
    } else setActive(null);
  };
  return { active, run };
}
