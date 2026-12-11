/**
 * FAMILY (G4): on wide screens and unfolded foldables, record details open
 * in a pane beside the list instead of a dialog over it, so the list stays
 * visible and clickable (Material "list-detail" layout). Phones keep the
 * full dialog.
 */
import { useEffect, useState } from 'react';

// Material "expanded" width class starts at 840dp. A foldable held like a
// book reports two horizontal viewport segments even when narrower.
export const DETAIL_PANE_QUERY =
  '(min-width: 840px), (horizontal-viewport-segments: 2)';

export function detailPaneMatches() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(DETAIL_PANE_QUERY).matches;
}

export function useDetailPane() {
  const [wide, setWide] = useState(detailPaneMatches);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia(DETAIL_PANE_QUERY);
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);
  return wide;
}

/** Modal props that turn a Mantine Modal into a docked, non-blocking pane. */
export const DETAIL_PANE_PROPS = {
  withOverlay: false,
  lockScroll: false,
  trapFocus: false,
  closeOnClickOutside: false,
  centered: false,
  fullScreen: false,
  size: '100%',
  transitionProps: { transition: 'fade', duration: 120 },
  classNames: {
    root: 'dar-pane',
    inner: 'dar-pane-inner',
    content: 'dar-pane-content',
    body: 'dar-pane-body',
  },
};
