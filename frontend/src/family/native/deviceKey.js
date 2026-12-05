/**
 * FAMILY: fingerprint sign-in for the Dar Android app (server:
 * app/family/device_keys.py, phone: DarKeyPlugin.kt).
 *
 * Turning it on makes a key in the phone's secure hardware that only signs
 * after a fingerprint, face or screen-lock check; Dar keeps the public half.
 * Signing in signs a one-time challenge from Dar. Nothing goes through a
 * browser or Google.
 *
 * Signing out keeps the key, so the next sign-in can use it. "Turn off"
 * removes it from the phone and from Dar.
 */
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';

const DarKey = registerPlugin('DarKey');
const STORE = 'dar.deviceKey';
const ASKED = 'dar.deviceKey.offered';
const API = '/api/v1/family/device-keys';

function saved() {
  try {
    return JSON.parse(localStorage.getItem(STORE) || 'null');
  } catch {
    return null;
  }
}

async function post(path, body) {
  const response = await fetch(`${API}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    // empty body
  }
  if (!response.ok) {
    const error = new Error(data?.message || `HTTP ${response.status}`);
    error.code = data?.error_code || data?.detail?.error_code || `HTTP_${response.status}`;
    error.status = response.status;
    throw error;
  }
  return data;
}

/** { available, enrolled, on, username } */
export async function fingerprintStatus() {
  if (!isNativeApp()) return { available: false, enrolled: false, on: false };
  try {
    const phone = await DarKey.available();
    const mine = saved();
    return {
      available: phone.available,
      enrolled: phone.enrolled,
      on: Boolean(mine?.keyId && phone.hasKey),
      username: mine?.username,
    };
  } catch {
    return { available: false, enrolled: false, on: false };
  }
}

export async function turnOnFingerprint(username) {
  const { publicKey } = await DarKey.create();
  try {
    const { key_id: keyId } = await post('/register', { public_key: publicKey, name: 'Dar app' });
    localStorage.setItem(STORE, JSON.stringify({ keyId, username }));
  } catch (err) {
    await DarKey.remove().catch(() => {});
    throw err;
  }
}

export async function turnOffFingerprint() {
  const mine = saved();
  localStorage.removeItem(STORE);
  await DarKey.remove().catch(() => {});
  if (mine?.keyId) {
    await fetch(`${API}/${encodeURIComponent(mine.keyId)}`, {
      method: 'DELETE',
      credentials: 'include',
    }).catch(() => {});
  }
}

/**
 * Signs in with the fingerprint; resolves with the login response.
 * Rejects with code CANCELLED when the person closes the prompt.
 */
export async function signInWithFingerprint(texts = {}) {
  const mine = saved();
  if (!mine?.keyId) throw Object.assign(new Error('off'), { code: 'NO_KEY' });
  const { challenge, state } = await post('/challenge', { key_id: mine.keyId });
  const { signature } = await DarKey.sign({ challenge, ...texts });
  try {
    return await post('/login', { key_id: mine.keyId, state, signature });
  } catch (err) {
    // Dar no longer knows this key: forget it here too
    if (err.code === 'DEVICE_KEY_UNKNOWN') {
      localStorage.removeItem(STORE);
      await DarKey.remove().catch(() => {});
    }
    throw err;
  }
}

/** Offer fingerprint sign-in once, after the first sign-in on this phone. */
export async function shouldOfferFingerprint() {
  if (localStorage.getItem(ASKED)) return false;
  const status = await fingerprintStatus();
  return status.available && !status.on;
}

export function markFingerprintOffered() {
  localStorage.setItem(ASKED, '1');
}
