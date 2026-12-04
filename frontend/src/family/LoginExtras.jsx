/**
 * FAMILY: additions to the sign-in page (pages/auth/Login.jsx).
 *
 * - KeepSignedInBox: "Keep me signed in", on by default (family/keepSignedIn.js).
 * - PasskeySignIn: "Sign in with a passkey", and the passkey suggestion in
 *   the username field's autofill where the browser supports it.
 * - savePassword(): asks Chrome-based browsers to offer saving the password,
 *   since a sign-in that never reloads the page is easy for them to miss.
 */
import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { IconFingerprint } from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import { notifyError } from '../utils/notifyTranslated';
import { keepSignedIn, setKeepSignedIn } from './keepSignedIn';
import {
  cancelPasskeyAutofill,
  passkeyAutofillSupported,
  passkeysSupported,
  signInWithPasskey,
} from './passkeys';

export function savePassword(username, password) {
  try {
    if (!window.PasswordCredential || !navigator.credentials?.store) return;
    const credential = new window.PasswordCredential({
      id: username,
      password,
      name: username,
    });
    navigator.credentials.store(credential).catch(() => {});
  } catch {
    // not supported: the browser's own detection still applies
  }
}

export function KeepSignedInBox() {
  const { t } = useTranslation('family');
  const [on, setOn] = useState(keepSignedIn);
  return (
    <label className="dar-keep-signed-in">
      <input
        type="checkbox"
        checked={on}
        onChange={e => {
          setOn(e.target.checked);
          setKeepSignedIn(e.target.checked);
        }}
      />
      <span>{t('signIn.keepSignedIn')}</span>
    </label>
  );
}

const quietErrors = new Set(['NotAllowedError', 'AbortError']);

export function PasskeySignIn({ onSignedIn, formVisible }) {
  const { t } = useTranslation('family');
  const { completePasskeyLogin } = useAuth();
  const [busy, setBusy] = useState(false);
  const supported = passkeysSupported();

  const finish = async response => {
    const result = completePasskeyLogin(response);
    if (result.success) await onSignedIn(result);
    else notifyError('family:signIn.passkeyFailed');
  };

  const report = err => {
    if (quietErrors.has(err?.name)) return;
    const code = err?.errorCode || err?.response?.data?.error_code;
    notifyError(
      code === 'PASSKEY_UNKNOWN'
        ? 'family:signIn.passkeyUnknown'
        : code === 'PASSKEY_NOT_AVAILABLE'
          ? 'family:signIn.passkeyNeedsHttps'
          : 'family:signIn.passkeyFailed'
    );
  };

  // Offer saved passkeys in the username field's suggestions.
  useEffect(() => {
    if (!formVisible) return undefined;
    let stopped = false;
    passkeyAutofillSupported().then(ok => {
      if (!ok || stopped) return;
      signInWithPasskey({ autofill: true })
        .then(response => !stopped && finish(response))
        .catch(err => !stopped && report(err));
    });
    return () => {
      stopped = true;
      cancelPasskeyAutofill();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start once per form
  }, [formVisible]);

  if (!supported) return null;

  const click = async () => {
    setBusy(true);
    try {
      cancelPasskeyAutofill();
      await finish(await signInWithPasskey());
    } catch (err) {
      report(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className="dar-passkey-btn"
      onClick={click}
      disabled={busy}
    >
      <IconFingerprint size={20} stroke={1.6} aria-hidden="true" />
      {busy ? t('signIn.passkeyWaiting') : t('signIn.passkey')}
    </button>
  );
}

PasskeySignIn.propTypes = {
  onSignedIn: PropTypes.func.isRequired,
  formVisible: PropTypes.bool,
};
