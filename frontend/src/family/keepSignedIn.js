/**
 * FAMILY: "Keep me signed in" (the box on the sign-in page, on by default).
 *
 * On: the inactivity sign-out is skipped; the server keeps the session for
 * weeks and renews it while Dar is used (app/family/session_renewal.py).
 * Off: upstream's inactivity sign-out applies, and it also counts the time
 * the app was closed, so reopening it after the timeout asks to sign in.
 */
const KEY = 'dar-keep-signed-in';
const LAST_ACTIVE = 'dar-last-active';

export function keepSignedIn() {
  try {
    return localStorage.getItem(KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setKeepSignedIn(on) {
  try {
    localStorage.setItem(KEY, on ? 'true' : 'false');
  } catch {
    // private mode: default applies
  }
}

export function rememberActivity(at = Date.now()) {
  try {
    localStorage.setItem(LAST_ACTIVE, String(at));
  } catch {
    // ignore
  }
}

/** True when "keep me signed in" is off and the app sat unused too long. */
export function idleSinceLastVisit(timeoutMinutes) {
  if (keepSignedIn()) return false;
  try {
    const at = Number(localStorage.getItem(LAST_ACTIVE) || 0);
    return at > 0 && Date.now() - at > (timeoutMinutes || 120) * 60 * 1000;
  } catch {
    return false;
  }
}
