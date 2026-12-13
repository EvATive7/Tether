import { afterEach, describe, expect, it, vi } from 'vitest';

import { useCellAction } from './use-cell-action';

// Simulate a recycled cell: its refs and the FlashList state setter survive reassignment.
const cell = vi.hoisted(() => ({
  action: { current: null }, timer: { current: null }, set: vi.fn(), cleanup: () => {},
}));
vi.mock('@shopify/flash-list', () => ({ useRecyclingState: () => [null, cell.set] }));
vi.mock('react', () => ({
  useRef: (() => {
    let index = 0;
    return () => index++ % 2 === 0 ? cell.action : cell.timer;
  })(),
  useLayoutEffect: (effect: () => () => void) => { cell.cleanup = effect(); },
}));

describe('recycled cell actions', () => {
  afterEach(() => {
    cell.cleanup();
    cell.set.mockClear();
    vi.useRealTimers();
  });

  it('ignores a stale failure after A -> B -> A and keeps the new submission locked', async () => {
    const fail = vi.fn();
    const old = useCellAction('A').run('submit', async () => { throw new Error('old'); }, fail);
    cell.cleanup();
    useCellAction('B');
    cell.cleanup();
    const current = useCellAction('A');
    let finish!: () => void;
    const pending = current.run('skip', () => new Promise<void>((resolve) => { finish = resolve; }), fail);
    await old;
    expect(fail).not.toHaveBeenCalled();
    expect(cell.set.mock.calls).toEqual([['submit'], ['skip']]);
    const duplicate = vi.fn();
    await current.run('submit', duplicate, fail);
    expect(duplicate).not.toHaveBeenCalled();
    finish();
    await pending;
    expect(cell.set).toHaveBeenLastCalledWith(null);
  });

  it('does not signal copy success when the clipboard returns false', async () => {
    const copied = vi.fn();
    const failed = vi.fn();
    await useCellAction('A').run('copy', async () => false, failed, copied);
    expect(copied).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledOnce();
  });

  it('cancels old copy feedback and timers on reuse', async () => {
    vi.useFakeTimers();
    const copied = vi.fn();
    const old = useCellAction('A').run('copy', async () => true, vi.fn(), copied);
    cell.cleanup();
    await old;
    expect(copied).not.toHaveBeenCalled();
    await useCellAction('B').run('copy', async () => true, vi.fn(), copied);
    expect(copied).toHaveBeenCalledOnce();
    cell.cleanup();
    vi.runAllTimers();
    expect(cell.set.mock.calls).toEqual([['copy']]);
  });
});
