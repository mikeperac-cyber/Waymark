/**
 * Where the editor AI menu goes.
 *
 * The panel is portalled and fixed, so it cannot rely on its trigger's parent.
 * It prefers to open below the trigger, flips above when the bottom of the
 * window is too close, and never extends past the viewport: the height budget is
 * the space on the chosen side, and the panel scrolls inside it.
 */

export const MENU_WIDTH = 320;
export const MENU_GAP = 6;
export const MENU_MARGIN = 8;
/** Roughly 34rem: the height the panel wants when there is room. */
export const MENU_MAX_HEIGHT = 544;
/** Below this there is no point opening on that side; flip instead. */
export const MENU_MIN_USEFUL = 96;

export interface MenuTriggerRect {
  top: number;
  bottom: number;
  right: number;
}

export interface MenuPlacement {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function placeMenu(
  rect: MenuTriggerRect,
  viewportWidth: number,
  viewportHeight: number,
): MenuPlacement {
  const width = Math.max(0, Math.min(MENU_WIDTH, viewportWidth - MENU_MARGIN * 2));
  const left = Math.max(
    MENU_MARGIN,
    Math.min(rect.right - width, viewportWidth - width - MENU_MARGIN),
  );
  const visibleHeight = viewportHeight - MENU_MARGIN * 2;
  const triggerVisible = rect.bottom > MENU_MARGIN && rect.top < viewportHeight - MENU_MARGIN;
  // The trigger was scrolled or resized out of view. Anchoring to it would put the
  // panel off-screen, so fill the viewport instead; it is still dismissible.
  if (!triggerVisible) {
    return { top: MENU_MARGIN, left, width, maxHeight: Math.min(MENU_MAX_HEIGHT, visibleHeight) };
  }

  const spaceBelow = viewportHeight - rect.bottom - MENU_GAP - MENU_MARGIN;
  const spaceAbove = rect.top - MENU_GAP - MENU_MARGIN;
  // Prefer below, even when the panel has to scroll, so the trigger stays visible.
  // Flip only when below is genuinely too cramped and above has usable room.
  const openBelow = spaceBelow >= 96 || spaceAbove < 96;
  const available = openBelow ? spaceBelow : spaceAbove;
  if (available < 96) {
    return {
      top: MENU_MARGIN,
      left,
      width,
      maxHeight: Math.max(96, Math.min(MENU_MAX_HEIGHT, visibleHeight)),
    };
  }
  return {
    ...(openBelow
      ? { top: rect.bottom + MENU_GAP }
      : { bottom: viewportHeight - rect.top + MENU_GAP }),
    left,
    width,
    maxHeight: Math.min(MENU_MAX_HEIGHT, available),
  };
}
