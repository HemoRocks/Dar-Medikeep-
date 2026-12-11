/**
 * FAMILY: start-up work for the Android app, inside the router: shared
 * files open the import page, Health Connect imports when due, the sync
 * chip, medicine reminders on the phone, and one-time offers of fingerprint
 * sign-in and reminders. Renders nothing in the browser.
 */
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from 'i18next';
import { useNavigate } from 'react-router-dom';
import { App } from '@capacitor/app';
import { useAuth } from '../../contexts/AuthContext';
import { isNativeApp } from './platform';
import { listenForShares } from './share';
import { importHealthIfDue } from './healthConnect';
import SyncChip from './SyncChip';
import { confirmDialog } from '../confirmDialog';
import { notifyError, notifyInfo, notifySuccess } from '../../utils/notifyTranslated';
import { useCacheManager } from '../../hooks/useGlobalData';
import patientApi from '../../services/api/patientApi';
import {
  askNotificationPermission,
  listenForReminderTaps,
  reminderPeople,
  saveReminderSettings,
  syncReminders,
} from './reminders';
import { apiService } from '../../services/api';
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
  const { setCurrentPatient, invalidateAll, refreshPatient } =
    useCacheManager();

  useEffect(() => {
    if (!native || !isAuthenticated || !navigator.onLine) return undefined;
    let stopped = false;
    const timer = setTimeout(async () => {
      if (stopped) return;
      if (await shouldOfferFingerprint()) {
        markFingerprintOffered();
        const yes = await confirmDialog(t('fingerprint.offer'), {
          title: t('fingerprint.offerTitle'),
          okLabel: t('fingerprint.turnOn'),
          cancelLabel: t('fingerprint.notNow'),
          danger: false,
        });
        if (yes) {
          try {
            await turnOnFingerprint(user?.username);
            notifySuccess('family:fingerprint.on');
          } catch {
            notifyError('family:fingerprint.setupFailed');
          }
        }
      }
      if (!stopped) await offerReminders();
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
    // while the app stays open: Health Connect is asked what changed
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') importHealthIfDue();
    }, 15 * 60 * 1000);
    // say when readings arrived from the phone without being asked
    const onSynced = event => {
      const { source, saved, removed } = event.detail || {};
      if (source !== 'health') return;
      if (saved) notifyInfo('family:healthSync.newData', { interpolation: { count: saved } });
      if (removed) notifyInfo('family:healthSync.removed', { interpolation: { count: removed } });
    };
    window.addEventListener('dar:synced', onSynced);
    return () => {
      clearInterval(timer);
      window.removeEventListener('dar:synced', onSynced);
      Promise.resolve(handle).then(h => h?.remove?.());
    };
  }, [native, isAuthenticated]);

  // FAMILY: medicine reminders, rebuilt on start and whenever the app comes back
  useEffect(() => {
    if (!native || !isAuthenticated) return undefined;
    syncReminders().catch(() => {});
    const handle = App.addListener('resume', () =>
      syncReminders().catch(() => {})
    );
    return () => {
      Promise.resolve(handle).then(h => h?.remove?.());
    };
  }, [native, isAuthenticated]);

  // A tapped reminder opens that person's medicines
  useEffect(() => {
    if (!native) return undefined;
    return listenForReminderTaps(async ({ patientId }) => {
      try {
        const switched = await patientApi.switchActivePatient(patientId);
        setCurrentPatient(switched);
        invalidateAll();
        refreshPatient();
      } catch {
        // offline: show the medicines of whoever is active
      }
      navigate('/medications');
    });
  }, [native, navigate, setCurrentPatient, invalidateAll, refreshPatient]);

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

/**
 * Once per phone: when any medicine has reminder times and reminders are
 * not set up here yet, offer to ring them on this phone.
 */
async function offerReminders() {
  // the language may have changed since sign-in started: read it now
  const t = key => i18n.t(`family:${key}`);
  try {
    if (localStorage.getItem('dar.reminders')) return; // asked or set before
    const people = await reminderPeople();
    let any = false;
    for (const p of people) {
      // eslint-disable-next-line no-await-in-loop -- a few people
      const meds = await apiService.getPatientMedications(p.id);
      if (
        (meds || []).some(m => m.reminder_enabled && m.reminder_times?.length)
      ) {
        any = true;
        break;
      }
    }
    if (!any) return;
    saveReminderSettings({ on: false }); // remember that we asked
    const yes = await confirmDialog(t('reminders.offer'), {
      title: t('reminders.offerTitle'),
      okLabel: t('reminders.turnOn'),
      cancelLabel: t('fingerprint.notNow'),
      danger: false,
    });
    if (!yes || !(await askNotificationPermission())) return;
    saveReminderSettings({ on: true });
    await syncReminders();
    notifySuccess('family:reminders.on');
  } catch {
    // quiet: the Sync page has the switch
  }
}
