/**
 * FAMILY: the Android app's Sync page (/sync). Design: Dar canvas,
 * "Android app · sync and Health Connect".
 *
 * - Connection: online/offline, last sync, "Sync now".
 * - Changes waiting to be sent, with "Keep mine / Keep theirs" for conflicts.
 * - Health Connect: whose readings these are, which kinds, "Import now".
 * - The family server's address.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { Loader, Select, TextInput } from '@mantine/core';
import {
  IconCloudCheck,
  IconCloudOff,
  IconFingerprint,
  IconHeartRateMonitor,
  IconRefresh,
} from '@tabler/icons-react';
import patientApi from '../../services/api/patientApi';
import { PageHeader } from '../../components';
import { useDateFormat } from '../../hooks/useDateFormat';
import {
  allowLocalNetwork,
  queuedChanges,
  resolveChange,
  subscribeSync,
  syncNow,
} from './offline';
import {
  HEALTH_KINDS,
  askHealthPermission,
  healthSettings,
  healthStatus,
  importHealth,
  installHealthConnect,
  openHealthSettings,
  saveHealthSettings,
} from './healthConnect';
import {
  DEFAULT_HOME,
  DEFAULT_SERVER,
  awayOrigin,
  homeOrigin,
  isNativeApp,
  setHomeOrigin,
  setServerOrigin,
} from './platform';
import RemindersCard from './RemindersCard';
import { fingerprintStatus, turnOffFingerprint, turnOnFingerprint } from './deviceKey';
import { useAuth } from '../../contexts/AuthContext';
import { confirmDialog } from '../confirmDialog';
import { notifyError, notifySuccess } from '../../utils/notifyTranslated';
import './sync.css';

function useSyncStatus() {
  const [status, setStatus] = useState(null);
  useEffect(() => subscribeSync(setStatus), []);
  return status;
}

function whatChanged(item, t) {
  let path = '';
  try {
    path = new URL(item.url).pathname;
  } catch {
    /* keep empty */
  }
  const part = path.replace(/\/+$/, '').split('/').filter(p => p && !/^-?\d+$/.test(p)).pop() || '';
  const kind = t(`family:sync.kind.${part}`, { defaultValue: part.replace(/[-_]/g, ' ') });
  const action = t(`family:sync.action.${item.method}`);
  let body = {};
  try {
    body = item.body ? JSON.parse(item.body) : {};
  } catch {
    body = {};
  }
  const name =
    body.medication_name || body.test_name || body.name || body.title || body.reason ||
    (body.systolic_bp || body.diastolic_bp
      ? `${body.systolic_bp ?? '–'}/${body.diastolic_bp ?? '–'}`
      : '') ||
    (body.weight ? `${body.weight}` : '') ||
    (body.blood_glucose ? `${body.blood_glucose}` : '');
  return { title: kind.charAt(0).toUpperCase() + kind.slice(1), detail: [action, name].filter(Boolean).join(' · ') };
}

export default function SyncPage() {
  const { t } = useTranslation(['family']);
  const { formatDateTime, formatDate: formatDay } = useDateFormat();
  const formatDate = value => (value ? formatDay(new Date(value)) : '');
  const status = useSyncStatus();
  const [items, setItems] = useState([]);
  const [health, setHealth] = useState(healthSettings());
  const [hc, setHc] = useState({ status: 'checking', granted: [] });
  const [members, setMembers] = useState([]);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState(null);
  const [server, setServer] = useState(awayOrigin());
  const [home, setHome] = useState(homeOrigin());
  const { user } = useAuth();
  const [finger, setFinger] = useState(null);
  const [fingerBusy, setFingerBusy] = useState(false);
  useEffect(() => {
    fingerprintStatus().then(setFinger);
  }, []);
  const toggleFingerprint = async () => {
    setFingerBusy(true);
    try {
      if (finger.on) {
        const yes = await confirmDialog(t('family:fingerprint.offConfirm'), {
          okLabel: t('family:fingerprint.turnOff'),
        });
        if (!yes) return;
        await turnOffFingerprint();
        notifySuccess('family:fingerprint.off');
      } else {
        await turnOnFingerprint(user?.username);
        notifySuccess('family:fingerprint.on');
      }
    } catch {
      notifyError('family:fingerprint.setupFailed');
    } finally {
      setFinger(await fingerprintStatus());
      setFingerBusy(false);
    }
  };
  const tidy = value => value.trim().replace(/\/+$/, '');
  const serverChanged = tidy(server) !== awayOrigin() || tidy(home) !== homeOrigin();

  const reload = useCallback(async () => setItems(await queuedChanges()), []);
  useEffect(() => {
    reload();
  }, [reload, status?.waiting, status?.conflicts, status?.failed, status?.syncing]);

  const refreshHc = useCallback(async () => setHc(await healthStatus()), []);
  useEffect(() => {
    refreshHc();
    const onHealth = () => setHealth(healthSettings());
    window.addEventListener('dar:health', onHealth);
    return () => window.removeEventListener('dar:health', onHealth);
  }, [refreshHc]);

  // everyone whose readings this phone may add; asked again when back online,
  // since offline there may be no saved list yet
  const online0 = status?.online;
  useEffect(() => {
    let stopped = false;
    const keep = list => !stopped && list?.length && setMembers(list);
    patientApi
      .getAccessiblePatients('edit')
      .then(res => keep(res?.patients))
      .catch(() =>
        patientApi
          .getAccessiblePatients('view')
          .then(res => keep(res?.patients))
          .catch(() => {})
      );
    return () => {
      stopped = true;
    };
  }, [online0]);

  if (!isNativeApp()) return <Navigate to="/dashboard" replace />;
  if (!status) return null;

  const online = status.online;
  const when = ms => (ms ? formatDateTime(new Date(ms)) : t('family:sync.never'));
  const waitingCount = items.filter(i => i.state !== 'discarded').length;
  const memberName = id => {
    const m = members.find(p => p.id === id);
    if (!m) return '';
    return [m.first_name, m.last_name].filter(Boolean).join(' ') || m.full_name || `#${m.id}`;
  };

  const doImport = async (full = false) => {
    setImporting(true);
    setImportMsg(null);
    try {
      const out = await importHealth({ full });
      setImportMsg(t('family:sync.hc.imported', { count: out.saved }));
    } catch (e) {
      setImportMsg(
        e?.message === 'no_person'
          ? t('family:sync.hc.pickPerson')
          : /^server_(404|405)$/.test(e?.message || '')
            ? t('family:sync.hc.serverOld')
            : /^server_(401|403)$/.test(e?.message || '')
              ? t('family:sync.hc.notAllowed')
              : /^server_/.test(e?.message || '')
                ? t('family:sync.hc.serverError', { code: e.message.slice(7) })
                : t('family:sync.hc.failed')
      );
    } finally {
      setImporting(false);
      setHealth(healthSettings());
    }
  };

  const connect = async () => {
    try {
      const out = await askHealthPermission(health.kinds);
      setHc(out);
      if (out?.granted?.length) {
        setHealth(saveHealthSettings({ enabled: true }));
        if (health.patientId) doImport();
      }
    } catch {
      refreshHc();
    }
  };

  const toggleKind = kind => {
    const kinds = health.kinds.includes(kind)
      ? health.kinds.filter(k => k !== kind)
      : [...health.kinds, kind];
    setHealth(saveHealthSettings({ kinds }));
  };

  const granted = new Set(hc.granted || []);
  const needsGrant = health.kinds.some(k => !granted.has(k));

  return (
    <div className="dar-sync">
      {/* the app's usual header: its menu is what "More" opens */}
      <PageHeader title={t('family:sync.title')} icon="🔄" />
      <header className="dar-sync-head">
        <div>
          <div className="dar-sync-kicker">{t('family:sync.kicker')}</div>
        </div>
        <span className="dar-sync-tag" data-state={online ? 'ok' : 'off'}>
          {online ? <IconCloudCheck size={18} aria-hidden="true" /> : <IconCloudOff size={18} aria-hidden="true" />}
          {online ? t('family:sync.online') : t('family:sync.offline')}
        </span>
      </header>

      <section className="dar-sync-card">
        <div className="dar-sync-row">
          <div className="dar-sync-badge" data-state={online ? 'ok' : 'off'}>
            {online ? <IconCloudCheck size={24} aria-hidden="true" /> : <IconCloudOff size={24} aria-hidden="true" />}
          </div>
          <div className="dar-sync-grow">
            <div className="dar-sync-strong">
              {status.needsSignIn
                ? t('family:sync.signIn')
                : !online
                  ? t('family:sync.offlineHead')
                  : status.conflicts + status.failed
                    ? t('family:sync.chipLook', { count: status.conflicts + status.failed })
                    : waitingCount
                    ? t('family:sync.waitingHead', { count: waitingCount })
                    : t('family:sync.upToDate')}
            </div>
            <div className="dar-sync-sub">
              {online
                ? `${t('family:sync.lastSync', { when: when(status.lastSync) })} · ${
                    status.place === 'home' ? t('family:sync.placeHome') : t('family:sync.placeAway')
                  }`
                : t('family:sync.offlineSub', { when: when(status.offlineSince || status.lastSync) })}
            </div>
          </div>
        </div>
        <button type="button" className="dar-sync-btn" onClick={() => syncNow()} disabled={status.syncing}>
          {status.syncing ? <Loader size="xs" color="currentColor" /> : <IconRefresh size={22} aria-hidden="true" />}
          {online ? t('family:sync.syncNow') : t('family:sync.tryAgain')}
        </button>
      </section>

      <h2 className="dar-sync-label">
        {waitingCount ? t('family:sync.waiting', { count: waitingCount }) : t('family:sync.nothingWaiting')}
      </h2>
      {items.map(item => {
        const { title, detail } = whatChanged(item, t);
        const conflict = item.state === 'conflict';
        const failed = item.state === 'failed';
        return (
          <section key={item.id} className="dar-sync-card dar-sync-item">
            <div className="dar-sync-row">
              <div className="dar-sync-grow">
                <div className="dar-sync-strong">{title}</div>
                <div className="dar-sync-sub">
                  {detail} · {formatDateTime(new Date(item.createdAt))}
                </div>
              </div>
              <span className="dar-sync-tag" data-state={conflict || failed ? 'bad' : 'wait'}>
                {conflict
                  ? t('family:sync.needsLook')
                  : failed
                    ? t('family:sync.failed')
                    : t('family:sync.waitingTag')}
              </span>
            </div>
            {conflict && (
              <>
                <p className="dar-sync-note">
                  {item.reason === 'gone' ? t('family:sync.goneD') : t('family:sync.conflictD')}
                </p>
                <div className="dar-sync-pair">
                  <button type="button" className="dar-sync-btn" onClick={() => resolveChange(item.id, 'mine')}>
                    {t('family:sync.mine')}
                  </button>
                  <button type="button" className="dar-sync-btn2" onClick={() => resolveChange(item.id, 'theirs')}>
                    {t('family:sync.theirs')}
                  </button>
                </div>
              </>
            )}
            {failed && (
              <>
                <p className="dar-sync-note">{item.error}</p>
                <div className="dar-sync-pair">
                  <button type="button" className="dar-sync-btn" onClick={() => resolveChange(item.id, 'retry')}>
                    {t('family:sync.retry')}
                  </button>
                  <button type="button" className="dar-sync-btn2" onClick={() => resolveChange(item.id, 'discard')}>
                    {t('family:sync.discard')}
                  </button>
                </div>
              </>
            )}
          </section>
        );
      })}

      <RemindersCard /> {/* FAMILY: medicine reminders on this phone */}

      <h2 className="dar-sync-label">Health Connect</h2>
      <section className="dar-sync-card">
        <div className="dar-sync-row">
          <div className="dar-sync-icon">
            <IconHeartRateMonitor size={24} aria-hidden="true" />
          </div>
          <div className="dar-sync-grow">
            <div className="dar-sync-strong">
              {health.patientId && memberName(health.patientId)
                ? t('family:sync.hc.goesTo', { name: memberName(health.patientId) })
                : t('family:sync.hc.title')}
            </div>
            <div className="dar-sync-sub">
              {hc.status === 'available'
                ? health.lastRun
                  ? t('family:sync.hc.last', { when: when(health.lastRun), count: health.lastSaved || 0 })
                  : t('family:sync.hc.intro')
                : hc.status === 'checking'
                  ? ''
                  : t('family:sync.hc.missing')}
            </div>
          </div>
        </div>

        {hc.status === 'available' && (
          <>
            <Select
              allowDeselect={false}
              checkIconPosition="right"
              label={t('family:sync.hc.person')}
              placeholder={t('family:sync.hc.pickPerson')}
              data={members.map(m => ({ value: String(m.id), label: memberName(m.id) }))}
              value={health.patientId ? String(health.patientId) : null}
              onChange={v => setHealth(saveHealthSettings({ patientId: v ? Number(v) : null }))}
            />
            <div className="dar-sync-chips" role="group" aria-label={t('family:sync.hc.kinds')}>
              {HEALTH_KINDS.map(kind => (
                <button
                  key={kind}
                  type="button"
                  className="dar-sync-chip"
                  aria-pressed={health.kinds.includes(kind)}
                  onClick={() => toggleKind(kind)}
                >
                  {t(`family:sync.hcKind.${kind}`)}
                </button>
              ))}
            </div>
            {needsGrant || !health.enabled ? (
              <button type="button" className="dar-sync-btn" onClick={connect}>
                {t('family:sync.hc.allow')}
              </button>
            ) : (
              <button
                type="button"
                className="dar-sync-btn2"
                onClick={doImport}
                disabled={importing || !online || !health.patientId}
              >
                {importing && <Loader size="xs" color="currentColor" />}
                {t('family:sync.hc.now')}
              </button>
            )}
            {importMsg && <p className="dar-sync-note">{importMsg}</p>}
            {health.enabled && !needsGrant && hc.history === false && (
              <p className="dar-sync-note">{t('family:sync.hc.noHistory')}</p>
            )}
            {health.lastResult && (
              <div className="dar-sync-result">
                <p className="dar-sync-note">
                  {health.lastResult.read
                    ? t('family:sync.hc.resultRead', {
                        count: health.lastResult.read,
                        from: formatDate(health.lastResult.first),
                        to: formatDate(health.lastResult.last),
                      })
                    : t('family:sync.hc.resultNone')}{' '}
                  {t('family:sync.hc.resultSaved', {
                    saved: health.lastResult.saved,
                    skipped: health.lastResult.skipped,
                  })}
                </p>
                {Object.keys(health.lastResult.byType || {}).length > 0 && (
                  <ul className="dar-sync-counts">
                    {Object.entries(health.lastResult.byType).map(([kind, count]) => (
                      <li key={kind}>
                        <span>{t(`family:sync.hcKind.${kind}`)}</span>
                        <strong>{count}</strong>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {health.enabled && (
              <div className="dar-sync-links">
                <button type="button" className="dar-sync-link" onClick={() => openHealthSettings()}>
                  {t('family:sync.hc.settings')}
                </button>
                <button
                  type="button"
                  className="dar-sync-link"
                  onClick={() => doImport(true)}
                  disabled={importing || !online || !health.patientId}
                >
                  {t('family:sync.hc.again')}
                </button>
                <button
                  type="button"
                  className="dar-sync-link"
                  onClick={() => setHealth(saveHealthSettings({ enabled: false }))}
                >
                  {t('family:sync.hc.stop')}
                </button>
              </div>
            )}
          </>
        )}
        {(hc.status === 'not_installed' || hc.status === 'update_needed') && (
          <button type="button" className="dar-sync-btn2" onClick={() => installHealthConnect()}>
            {hc.status === 'update_needed' ? t('family:sync.hc.update') : t('family:sync.hc.install')}
          </button>
        )}
      </section>

      {finger && (finger.available || finger.on || !finger.enrolled) && (
        <>
          <h2 className="dar-sync-label">{t('family:fingerprint.label')}</h2>
          <section className="dar-sync-card">
            <div className="dar-sync-note-row">
              <IconFingerprint size={22} stroke={1.6} aria-hidden="true" />
              <p className="dar-sync-note">
                {finger.on
                  ? t('family:fingerprint.isOn')
                  : finger.available
                    ? t('family:fingerprint.isOff')
                    : t('family:fingerprint.noneEnrolled')}
              </p>
              {(finger.available || finger.on) && (
                <button
                  type="button"
                  className="dar-sync-btn2"
                  disabled={fingerBusy || (!finger.on && !navigator.onLine)}
                  onClick={toggleFingerprint}
                >
                  {finger.on ? t('family:fingerprint.turnOff') : t('family:fingerprint.turnOn')}
                </button>
              )}
            </div>
          </section>
        </>
      )}

      <h2 className="dar-sync-label">{t('family:sync.serverLabel')}</h2>
      <section className="dar-sync-card">
        {homeOrigin() && status.localNetwork !== 'granted' && (
          <div className="dar-sync-note-row">
            <p className="dar-sync-note">{t('family:sync.localNetwork')}</p>
            <button type="button" className="dar-sync-btn2" onClick={() => allowLocalNetwork()}>
              {t('family:sync.allowLocalNetwork')}
            </button>
          </div>
        )}
        <TextInput
          label={t('family:sync.homeServer')}
          description={t('family:sync.homeServerHint')}
          value={home}
          onChange={e => setHome(e.currentTarget.value)}
          placeholder={DEFAULT_HOME}
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
        />
        <TextInput
          label={t('family:sync.server')}
          description={t('family:sync.serverHint')}
          value={server}
          onChange={e => setServer(e.currentTarget.value)}
          placeholder={DEFAULT_SERVER}
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
        />
        {serverChanged && (
          <button
            type="button"
            className="dar-sync-btn2"
            onClick={() => {
              setServerOrigin(server);
              setHomeOrigin(home);
              window.location.reload();
            }}
          >
            {t('family:sync.saveServer')}
          </button>
        )}
      </section>
    </div>
  );
}
