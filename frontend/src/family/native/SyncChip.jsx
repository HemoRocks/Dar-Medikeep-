/**
 * FAMILY: a small sync state chip in the Android app, top corner. Shows only
 * when something needs attention: offline, changes waiting, a conflict.
 * Opens the Sync page.
 */
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconAlertTriangle, IconCloudOff, IconCloudUp } from '@tabler/icons-react';
import { useAuth } from '../../contexts/AuthContext';
import { subscribeSync } from './offline';
import { isNativeApp } from './platform';

export default function SyncChip() {
  const { t } = useTranslation('family');
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [s, setS] = useState(null);
  useEffect(() => (isNativeApp() ? subscribeSync(setS) : undefined), []);

  if (!s || !isAuthenticated || location.pathname === '/sync' || location.pathname === '/login') {
    return null;
  }
  const pending = s.waiting + s.conflicts + s.failed;
  let state = null;
  if (s.conflicts || s.failed) state = 'bad';
  else if (!s.online) state = 'off';
  else if (pending || s.syncing) state = 'wait';
  if (!state) return null;

  const Icon = state === 'bad' ? IconAlertTriangle : state === 'off' ? IconCloudOff : IconCloudUp;
  const label =
    state === 'bad'
      ? t('sync.chipLook', { count: s.conflicts + s.failed })
      : state === 'off'
        ? pending
          ? t('sync.chipOfflineN', { count: pending })
          : t('sync.offline')
        : t('sync.chipSending', { count: pending });
  return (
    <button type="button" className="dar-sync-fab" data-state={state} onClick={() => navigate('/sync')}>
      <Icon size={18} aria-hidden="true" />
      {label}
    </button>
  );
}
