import { afterEach, describe, expect, it, vi } from 'vitest';

import { scheduleUndoableAction } from './undoable-action';

afterEach(() => vi.useRealTimers());

describe('scheduleUndoableAction', () => {
  it('allows undo until the commit timer fires and calls only the undo handler', () => {
    vi.useFakeTimers();
    const onCommit = vi.fn();
    const onUndo = vi.fn();
    const action = scheduleUndoableAction('conversation', { delayMs: 4_000, onCommit, onUndo });

    vi.advanceTimersByTime(3_999);
    expect(action.undo()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(onUndo).toHaveBeenCalledWith('conversation');
    expect(onCommit).not.toHaveBeenCalled();
    expect(action.undo()).toBe(false);
  });

  it('commits exactly once at the deadline and supports flushing on unmount', () => {
    vi.useFakeTimers();
    const onCommit = vi.fn();
    const onUndo = vi.fn();
    const action = scheduleUndoableAction('conversation', { delayMs: 4_200, onCommit, onUndo });

    action.commitNow();
    vi.advanceTimersByTime(5_000);
    action.commitNow();
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('conversation');
    expect(action.undo()).toBe(false);
    expect(onUndo).not.toHaveBeenCalled();
  });
});
