import { describe, expect, it } from 'vitest';

import { EMPTY_STATE_HEADER_GAP, emptyStateOffset } from './empty-state-offset';

describe('emptyStateOffset', () => {
  it('stays at rest while the keyboard is closed', () => {
    expect(emptyStateOffset(0, 300)).toBe(0);
  });

  it('moves up by half of the composer shift, which matches the KeyboardStickyView progress', () => {
    // Keyboard fully open: composer is lifted by keyboardHeight - insets.bottom.
    expect(emptyStateOffset(-302, 300)).toBe(-151);
    // Halfway through the keyboard animation the block is lifted halfway too.
    expect(emptyStateOffset(-60.4, 300)).toBeCloseTo(-30.2);
  });

  it('ignores the safe-area offset that the sticky view adds when the keyboard opens', () => {
    // Same keyboard height, but insets.bottom is part of composerShift already, so a device
    // with a 34pt bottom inset lifts the block by (336 - 34) / 2 instead of 336 / 2.
    expect(emptyStateOffset(-(336 - 34), 300)).toBe(-151);
  });

  it('caps the lift so the block never slides under the header', () => {
    const contentTop = 60;
    const limit = contentTop - EMPTY_STATE_HEADER_GAP;
    expect(emptyStateOffset(-302, contentTop)).toBe(-limit);
    expect(emptyStateOffset(-302, contentTop) + contentTop).toBe(EMPTY_STATE_HEADER_GAP);
  });

  it('does not move at all when the block already sits at the header gap', () => {
    expect(emptyStateOffset(-302, EMPTY_STATE_HEADER_GAP)).toBeCloseTo(0);
    expect(emptyStateOffset(-302, 0)).toBeCloseTo(0);
    expect(emptyStateOffset(-302, -10)).toBeCloseTo(0);
  });
});
