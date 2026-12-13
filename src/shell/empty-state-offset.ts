/** Gap kept between the header and the top of the home empty state (logo + greeting + pill). */
export const EMPTY_STATE_HEADER_GAP = 12;

/**
 * Vertical shift of the home empty state while the keyboard moves.
 *
 * `composerShift` is the exact `translateY` that `KeyboardStickyView` applies to the composer
 * (negative while the keyboard rises, already including the `opened: insets.bottom` offset).
 * The bottom of the visible area moves up by that amount, so shifting the empty state by half
 * of it keeps the block centred between the header and the lifted composer, frame by frame.
 *
 * `contentTop` is the unshifted distance between the header bottom and the top of the block.
 * It caps the lift so a tall keyboard on a small screen cannot push the block under the header.
 */
export function emptyStateOffset(
  composerShift: number,
  contentTop: number,
  headerGap?: number,
): number {
  'worklet';
  // Set defaults inside the worklet because parameter defaults do not capture constants on the UI thread.
  const gap = headerGap ?? EMPTY_STATE_HEADER_GAP;
  const limit = Math.max(0, contentTop - gap);
  return Math.max(composerShift / 2, -limit);
}
