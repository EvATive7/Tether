import { useEffect, useState } from 'react';

/**
 * 「现在」当成状态用：渲染期不能读时钟（React Compiler 会拒绝不纯的调用），
 * 所以挂载后立刻取一次，再按间隔推进。首帧返回 0，调用方自己跳过相对时间。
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
