/**
 * FAMILY: passkey sign-in in the browser (server side: app/family/passkeys.py).
 *
 * The server sends WebAuthn options as JSON (binary values in base64url);
 * the browser needs ArrayBuffers, and sends its answer back as JSON again.
 */
import { apiService } from '../services/api';

const BASE = '/family/passkeys';

const b64urlToBuffer = value => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
};

const bufferToB64url = buffer => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1)
    binary += String.fromCharCode(bytes[i]);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};

export function passkeysSupported() {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.get === 'function'
  );
}

/** True when the browser can offer passkeys in the username field's autofill. */
export async function passkeyAutofillSupported() {
  if (!passkeysSupported()) return false;
  try {
    return Boolean(
      await window.PublicKeyCredential.isConditionalMediationAvailable?.()
    );
  } catch {
    return false;
  }
}

const parse = json => (typeof json === 'string' ? JSON.parse(json) : json);

function creationOptions(json) {
  const o = parse(json);
  return {
    ...o,
    challenge: b64urlToBuffer(o.challenge),
    user: { ...o.user, id: b64urlToBuffer(o.user.id) },
    excludeCredentials: (o.excludeCredentials || []).map(c => ({
      ...c,
      id: b64urlToBuffer(c.id),
    })),
  };
}

function requestOptions(json) {
  const o = parse(json);
  return {
    ...o,
    challenge: b64urlToBuffer(o.challenge),
    allowCredentials: (o.allowCredentials || []).map(c => ({
      ...c,
      id: b64urlToBuffer(c.id),
    })),
  };
}

function registrationJSON(cred) {
  return {
    id: cred.id,
    rawId: bufferToB64url(cred.rawId),
    type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment || undefined,
    clientExtensionResults: cred.getClientExtensionResults?.() || {},
    response: {
      clientDataJSON: bufferToB64url(cred.response.clientDataJSON),
      attestationObject: bufferToB64url(cred.response.attestationObject),
      transports: cred.response.getTransports?.() || [],
    },
  };
}

function authenticationJSON(cred) {
  return {
    id: cred.id,
    rawId: bufferToB64url(cred.rawId),
    type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment || undefined,
    clientExtensionResults: cred.getClientExtensionResults?.() || {},
    response: {
      clientDataJSON: bufferToB64url(cred.response.clientDataJSON),
      authenticatorData: bufferToB64url(cred.response.authenticatorData),
      signature: bufferToB64url(cred.response.signature),
      userHandle: cred.response.userHandle
        ? bufferToB64url(cred.response.userHandle)
        : undefined,
    },
  };
}

export const listPasskeys = () => apiService.get(`${BASE}/`);

export const deletePasskey = id => apiService.delete(`${BASE}/${id}`);

export const renamePasskey = (id, name) =>
  apiService.patch(`${BASE}/${id}`, { name });

/** Make a passkey on this device for the signed-in user. */
export async function addPasskey(name) {
  const { options, state } = await apiService.post(
    `${BASE}/register/options`,
    {}
  );
  const cred = await navigator.credentials.create({
    publicKey: creationOptions(options),
  });
  return apiService.post(`${BASE}/register/verify`, {
    state,
    credential: registrationJSON(cred),
    name: name || undefined,
  });
}

let pendingAutofill = null;

/**
 * Sign in with a passkey. With autofill: true the browser shows saved
 * passkeys in the username field's suggestions instead of a dialog, and the
 * promise only settles if one is picked. Resolves with the login response.
 */
export async function signInWithPasskey({ autofill = false } = {}) {
  pendingAutofill?.abort();
  const controller = new AbortController();
  if (autofill) pendingAutofill = controller;

  const { options, state } = await apiService.post(`${BASE}/login/options`, {});
  const cred = await navigator.credentials.get({
    publicKey: requestOptions(options),
    signal: controller.signal,
    ...(autofill ? { mediation: 'conditional' } : {}),
  });
  if (pendingAutofill === controller) pendingAutofill = null;
  return apiService.post(`${BASE}/login/verify`, {
    state,
    credential: authenticationJSON(cred),
  });
}

/** Stop a waiting autofill request (before a normal password sign-in). */
export function cancelPasskeyAutofill() {
  pendingAutofill?.abort();
  pendingAutofill = null;
}
