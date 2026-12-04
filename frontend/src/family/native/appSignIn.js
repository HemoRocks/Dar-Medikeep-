/**
 * FAMILY: passkey sign-in for the Dar Android app (server: app/family/app_link.py).
 *
 * Passkeys belong to Dar's https Tailscale address, which the app's own pages
 * (served from https://localhost) can't use. So the app opens Dar in the
 * phone's browser; after signing in there, the browser sends a one-time code
 * back to app.dar.family://signed-in, and the app trades it for its session.
 * The verifier stays in the app; the browser only ever sees its hash.
 */
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { awayOrigin } from './platform';

const VERIFIER_KEY = 'dar.appSignIn.verifier';
const LINK = 'app.dar.family://signed-in';

const b64url = bytes =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export async function startBrowserSignIn() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  );
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  const next = `/app-sign-in?c=${challenge}`;
  await Browser.open({ url: `${awayOrigin()}/login?next=${encodeURIComponent(next)}` });
}

async function redeem(url) {
  if (!url || !url.startsWith(LINK)) return null;
  const code = new URL(url.replace(LINK, 'https://x/')).searchParams.get('code');
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  Browser.close().catch(() => {});
  if (!code || !verifier) throw new Error('APP_LINK_FAILED');
  sessionStorage.removeItem(VERIFIER_KEY);
  const response = await fetch('/api/v1/family/app-link/redeem', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ code, verifier }),
  });
  if (!response.ok) throw new Error('APP_LINK_FAILED');
  return response.json();
}

/**
 * Calls onSignedIn(loginResponse) when the browser hands a sign-in back,
 * onError() when that fails. Returns a function that stops listening.
 */
export function listenForBrowserSignIn(onSignedIn, onError) {
  let stopped = false;
  const handle = url =>
    redeem(url)
      .then(data => data && !stopped && onSignedIn(data))
      .catch(() => !stopped && onError());
  const listener = App.addListener('appUrlOpen', event => handle(event.url));
  App.getLaunchUrl()
    .then(launch => launch?.url && handle(launch.url))
    .catch(() => {});
  return () => {
    stopped = true;
    listener.then(l => l.remove()).catch(() => {});
  };
}
