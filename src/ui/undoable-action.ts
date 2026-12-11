export type UndoableAction = {
  undo: () => boolean;
  commitNow: () => void;
};

type UndoableActionOptions<T> = {
  delayMs: number;
  onCommit: (value: T) => void | Promise<void>;
  onUndo: (value: T) => void;
};

export function scheduleUndoableAction<T>(value: T, options: UndoableActionOptions<T>): UndoableAction {
  let state: 'pending' | 'committed' | 'undone' = 'pending';
  let timer: ReturnType<typeof setTimeout>;
  const commitNow = () => {
    if (state !== 'pending') return;
    state = 'committed';
    clearTimeout(timer);
    try {
      void Promise.resolve(options.onCommit(value)).catch(() => undefined);
    } catch {
      // The caller owns user-facing error recovery; never leak timer callback failures.
    }
  };
  timer = setTimeout(commitNow, options.delayMs);
  return {
    undo: () => {
      if (state !== 'pending') return false;
      state = 'undone';
      clearTimeout(timer);
      options.onUndo(value);
      return true;
    },
    commitNow,
  };
}
