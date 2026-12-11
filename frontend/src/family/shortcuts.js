/**
 * FAMILY (G4): keyboard shortcuts for mouse-and-keyboard use.
 *   /        focus search          n   new record on this page
 *   g d/m/c/l/v  go to dashboard, medicines, calendar, labs, visits
 *   ?        list the shortcuts    Esc closes the pane or dialog (Mantine)
 */
export const GO_TARGETS = {
  d: '/dashboard',
  m: '/medications',
  c: '/calendar',
  l: '/lab-results',
  v: '/visits',
  s: '/settings',
};

export const SEQUENCE_TIMEOUT_MS = 1500;

/** True when the key press belongs to a text field or other editor. */
export function isTypingTarget(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return ![
      'button',
      'checkbox',
      'radio',
      'submit',
      'reset',
      'range',
    ].includes(type);
  }
  return el.getAttribute?.('role') === 'textbox';
}

/**
 * Work out what a key press means.
 * @returns {{action: string, path?: string, pendingG: boolean}}
 */
export function resolveShortcut(event, pendingG) {
  const none = { action: 'none', pendingG: false };
  if (event.defaultPrevented || event.isComposing) return none;
  if (event.ctrlKey || event.metaKey || event.altKey) return none;
  if (isTypingTarget(event.target)) return none;
  const key = event.key;
  if (pendingG) {
    const path = GO_TARGETS[key?.toLowerCase()];
    return path ? { action: 'go', path, pendingG: false } : none;
  }
  if (key === 'g' || key === 'G') return { action: 'pending', pendingG: true };
  if (key === '/') return { action: 'search', pendingG: false };
  if (key === '?') return { action: 'help', pendingG: false };
  if (key === 'n' || key === 'N') return { action: 'new', pendingG: false };
  return none;
}

/** A blocking dialog (not the side pane) is open: leave keys to it. */
export function blockingDialogOpen(doc = document) {
  return !!doc.querySelector(
    '.mantine-Modal-root:not(.dar-pane) .mantine-Modal-content, .mantine-Drawer-content'
  );
}
