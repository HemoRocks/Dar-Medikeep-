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
export const DEFAULT_SERVER =
  import.meta.env.VITE_DAR_SERVER || 'https://ta4012nas.tail97bae3.ts.net';

export function isNativeApp() {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function serverOrigin() {
  return (localStorage.getItem(SERVER_KEY) || DEFAULT_SERVER).replace(/\/+$/, '');
}

export function setServerOrigin(value) {
  const clean = String(value || '').trim().replace(/\/+$/, '');
  if (!clean || clean === DEFAULT_SERVER) localStorage.removeItem(SERVER_KEY);
  else localStorage.setItem(SERVER_KEY, clean);
}
