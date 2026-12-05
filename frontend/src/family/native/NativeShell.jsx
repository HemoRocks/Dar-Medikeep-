/**
 * FAMILY: start-up work for the Android app, inside the router: shared
 * files open the import page, Health Connect imports when due, the sync
 * chip, and a one-time offer of fingerprint sign-in. Renders nothing in the browser.
 */
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { App } from '@capacitor/app';
import { useAuth } from '../../contexts/AuthContext';
import { isNativeApp } from './platform';
import { listenForShares } from './share';
import { importHealthIfDue } from './healthConnect';
import SyncChip from './SyncChip';
import { confirmDialog } from '../confirmDialog';
import { notifyError, notifySuccess } from '../../utils/notifyTranslated';
import {
  markFingerprintOffered,
  shouldOfferFingerprint,
  turnOnFingerprint,
} from './deviceKey';

export default function NativeShell() {
  const navigate = useNavigate();
  const { t } = useTranslation('family');
  const { isAuthenticated, user } = useAuth();
  const native = isNativeApp();

  useEffect(() => {
    if (!native || !isAuthenticated || !navigator.onLine) return undefined;
    let stopped = false;
    const timer = setTimeout(async () => {
      if (stopped || !(await shouldOfferFingerprint())) return;
      markFingerprintOffered();
      const yes = await confirmDialog(t('fingerprint.offer'), {
        title: t('fingerprint.offerTitle'),
        okLabel: t('fingerprint.turnOn'),
        cancelLabel: t('fingerprint.notNow'),
        danger: false,
      });
      if (!yes) return;
      try {
        await turnOnFingerprint(user?.username);
        notifySuccess('family:fingerprint.on');
      } catch {
        notifyError('family:fingerprint.setupFailed');
      }
    }, 1500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per sign-in
  }, [native, isAuthenticated]);

  useEffect(() => {
    if (!native || !isAuthenticated) return undefined;
    return listenForShares(navigate);
  }, [native, isAuthenticated, navigate]);

  useEffect(() => {
    if (!native || !isAuthenticated) return undefined;
    importHealthIfDue();
    const handle = App.addListener('resume', () => importHealthIfDue());
    return () => {
      Promise.resolve(handle).then(h => h?.remove?.());
    };
  }, [native, isAuthenticated]);

  useEffect(() => {
    if (!native) return undefined;
    // Android back button: go back in the app, leave it from the first page
    const handle = App.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) window.history.back();
      else App.exitApp();
    });
    return () => {
      Promise.resolve(handle).then(h => h?.remove?.());
    };
  }, [native]);

  return native ? <SyncChip /> : null;
}
