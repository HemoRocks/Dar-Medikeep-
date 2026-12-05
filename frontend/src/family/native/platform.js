/**
 * FAMILY: the Dar Android app (Capacitor).
 *
 * In the app the pages are bundled inside the APK and served from
 * https://localhost, while the data lives on the family server. Every
 * request to /api/... is sent there (see offline.js), through Capacitor's
 * native HTTP, which keeps the sign-in cookie and needs no CORS.
 */
import { Capacitor } from '@capacitor/core';

const SERVER_KEY = 'dar.server';
const HOME_KEY = 'dar.homeServer';
// away from home: through Tailscale
export const DEFAULT_SERVER =
  import.meta.env.VITE_DAR_SERVER || 'https://ta4012nas.tail97bae3.ts.net';
// at home: straight to the NAS on the home network (Tailscale can stay off)
export const DEFAULT_HOME =
  import.meta.env.VITE_DAR_HOME_SERVER ?? 'http://192.168.1.168:8005';

// 'home' while the home address answers, else 'away' (offline.js decides).
// Kept between starts, so the sign-in is carried from the address used last.
const PLACE_KEY = 'dar.place';
let where = localStorage.getItem(PLACE_KEY) === 'home' ? 'home' : 'away';

export function isNativeApp() {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

const tidy = value => String(value || '').trim().replace(/\/+$/, '');

/** The address the app talks to right now. */
export function serverOrigin() {
  return where === 'home' && homeOrigin() ? homeOrigin() : awayOrigin();
}

export function awayOrigin() {
  return tidy(localStorage.getItem(SERVER_KEY) || DEFAULT_SERVER);
}

/** '' turns home detection off. */
export function homeOrigin() {
  const saved = localStorage.getItem(HOME_KEY);
  return tidy(saved === null ? DEFAULT_HOME : saved);
}

export function serverPlace() {
  return where === 'home' && homeOrigin() ? 'home' : 'away';
}

export function setServerPlace(place) {
  where = place === 'home' ? 'home' : 'away';
  localStorage.setItem(PLACE_KEY, where);
}

export function setServerOrigin(value) {
  const clean = tidy(value);
  if (!clean || clean === DEFAULT_SERVER) localStorage.removeItem(SERVER_KEY);
  else localStorage.setItem(SERVER_KEY, clean);
}

export function setHomeOrigin(value) {
  const clean = tidy(value);
  if (clean === tidy(DEFAULT_HOME)) localStorage.removeItem(HOME_KEY);
  else localStorage.setItem(HOME_KEY, clean);
}
