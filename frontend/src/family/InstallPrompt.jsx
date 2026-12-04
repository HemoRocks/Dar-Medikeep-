/**
 * FAMILY: on phones, offer to save Dar to the home screen.
 *
 * - Android / Chrome on HTTPS: the browser's own install dialog, through
 *   the beforeinstallprompt event.
 * - iPhone / iPad Safari: no install API exists, so show the two taps
 *   (Share, then "Add to Home Screen").
 * - Android over plain http (the NAS address on the home network): Chrome
 *   will not offer a real install, but "Add to Home screen" from its menu
 *   still makes an icon, so say where that is.
 *
 * Hidden once the app is opened from the home screen, and for 30 days after
 * "Not now".
 */
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconDots, IconShare2, IconX } from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import { isNativeApp } from './native/platform';

const DISMISS_KEY = 'dar-install-dismissed-at';
const DISMISS_DAYS = 30;

function isStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isPhone() {
  return window.matchMedia?.('(max-width: 768px)').matches;
}

function platform() {
  const ua = window.navigator.userAgent || '';
  const iOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  if (iOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

function recentlyDismissed() {
  const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
  return at && Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
}

// The event can fire before React mounts, so catch it early.
let deferredPrompt = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredPrompt = event;
    window.dispatchEvent(new Event('dar-install-ready'));
  });
}

export default function InstallPrompt() {
  const { t } = useTranslation('family');
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  const [canInstall, setCanInstall] = useState(Boolean(deferredPrompt));
  const [hidden, setHidden] = useState(
    () => isNativeApp() || isStandalone() || recentlyDismissed()
  );

  useEffect(() => {
    const ready = () => setCanInstall(true);
    const installed = () => setHidden(true);
    window.addEventListener('dar-install-ready', ready);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('dar-install-ready', ready);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  const os = platform();
  const onDashboard = location.pathname === '/dashboard';
  if (hidden || !isAuthenticated || !onDashboard || !isPhone()) return null;
  if (!canInstall && os === 'other') return null;

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setHidden(true);
  };

  const install = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    setCanInstall(false);
    if (outcome === 'accepted') setHidden(true);
  };

  let how = null;
  if (!canInstall && os === 'ios') {
    how = (
      <p className="dar-install-how">
        {t('install.iosBefore')}{' '}
        <IconShare2 size={20} stroke={1.6} aria-label={t('install.share')} />{' '}
        {t('install.iosAfter')}
      </p>
    );
  } else if (!canInstall) {
    how = (
      <p className="dar-install-how">
        {t('install.androidBefore')}{' '}
        <IconDots size={20} stroke={1.6} aria-label={t('install.menu')} />{' '}
        {t('install.androidAfter')}
      </p>
    );
  }

  return (
    <aside className="dar-install" aria-labelledby="dar-install-title">
      <img src="/dar/app-icon.svg" alt="" width={48} height={48} />
      <div className="dar-install-body">
        <p id="dar-install-title" className="dar-install-title">
          {t('install.title')}
        </p>
        {how || <p className="dar-install-how">{t('install.why')}</p>}
        <div className="dar-install-actions">
          {canInstall && (
            <button
              type="button"
              className="dar-install-primary"
              onClick={install}
            >
              {t('install.add')}
            </button>
          )}
          <button type="button" className="dar-install-later" onClick={dismiss}>
            {t('install.notNow')}
          </button>
        </div>
      </div>
      <button
        type="button"
        className="dar-install-close"
        onClick={dismiss}
        aria-label={t('install.close')}
      >
        <IconX size={20} stroke={1.6} />
      </button>
    </aside>
  );
}
