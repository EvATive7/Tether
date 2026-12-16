export const EXIT_CONFIRMATION_WINDOW_MS = 2_000;

export type ExitConfirmationState = number | null;

export function shouldDeferExitBackPress(drawerOpen: boolean, hasVisibleSheet: boolean): boolean {
  return drawerOpen || hasVisibleSheet;
}

export function handleExitBackPress(
  lastPressAt: ExitConfirmationState,
  now: number,
): { lastPressAt: ExitConfirmationState; showToast: boolean; allowExit: boolean } {
  if (lastPressAt !== null && now - lastPressAt <= EXIT_CONFIRMATION_WINDOW_MS) {
    return { lastPressAt: null, showToast: false, allowExit: true };
  }
  return { lastPressAt: now, showToast: true, allowExit: false };
}
