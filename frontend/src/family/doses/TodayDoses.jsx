/**
 * FAMILY: "Today" card on the Medications page. Lists today's reminder
 * slots for the selected person with Taken / Skip, and opens the
 * missed-dose alert settings (Dar design: "today's doses and missed-dose
 * alerts"). API: app/family/doses.py.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Checkbox } from '@mantine/core';
import {
  IconAlertCircle,
  IconBell,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconMinus,
} from '@tabler/icons-react';
import { apiService } from '../../services/api';
import { notifyError, notifySuccess } from '../../utils/notifyTranslated';
import './doses.css';

const ICONS = {
  taken: IconCheck,
  skipped: IconMinus,
  missed: IconAlertCircle,
  due: IconClock,
  later: null,
};

export function graceLabel(t, minutes) {
  return minutes < 60
    ? t('doses.minutes', { count: minutes })
    : t('doses.hours', { count: minutes / 60 });
}

export function AlertSettings({ patientId, name, opened, onClose, onSaved }) {
  const { t } = useTranslation('family');
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState([]);
  const [grace, setGrace] = useState(60);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!opened) return;
    apiService
      .get(`/family/doses/${patientId}/alerts`)
      .then(d => {
        setData(d);
        setPicked(d.people.filter(p => p.enabled).map(p => p.user_id));
        setGrace(d.grace_minutes);
      })
      .catch(() => notifyError('family:doses.failed'));
  }, [opened, patientId]);

  const save = async () => {
    setBusy(true);
    try {
      const d = await apiService.put(`/family/doses/${patientId}/alerts`, {
        user_ids: picked,
        grace_minutes: grace,
      });
      notifySuccess('family:doses.saved');
      onSaved?.(d);
      onClose();
    } catch {
      notifyError('family:doses.failed');
    } finally {
      setBusy(false);
    }
  };

  const toggle = id =>
    setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('doses.alertsTitle')}
      classNames={{ title: 'dar-doses-modal-title' }}
    >
      <div className="dar-doses-settings">
        <p className="dar-doses-muted">{t('doses.alertsIntro', { name })}</p>
        <div className="dar-doses-people">
          {(data?.people || []).map(p => (
            <Checkbox
              key={p.user_id}
              size="md"
              className="dar-doses-person"
              checked={picked.includes(p.user_id)}
              onChange={() => toggle(p.user_id)}
              label={p.is_me ? `${p.name} (${t('doses.you')})` : p.name}
              description={
                p.relation === 'owner'
                  ? t('doses.owner')
                  : t('doses.shared', { name })
              }
            />
          ))}
        </div>
        <label className="dar-doses-field">
          <span>{t('doses.after')}</span>
          <select
            value={grace}
            onChange={e => setGrace(Number(e.target.value))}
          >
            {(data?.grace_choices || [30, 60, 120, 240]).map(m => (
              <option key={m} value={m}>
                {graceLabel(t, m)}
              </option>
            ))}
          </select>
        </label>
        <div className="dar-doses-note">
          <IconBell size={24} stroke={1.6} aria-hidden="true" />
          <span>{t('doses.channelNote')}</span>
        </div>
        <button
          type="button"
          className="dar-doses-btn dar-doses-btn-wide"
          onClick={save}
          disabled={busy || !data}
        >
          {t('doses.save')}
        </button>
      </div>
    </Modal>
  );
}

const scheduleKey = meds =>
  JSON.stringify(
    (Array.isArray(meds) ? meds : []).map(m => [
      m.id,
      m.status,
      m.reminder_enabled,
      m.reminder_times,
      m.reminder_days,
    ])
  );

export default function TodayDoses({ patient, canEdit, medications }) {
  const { t } = useTranslation('family');
  const [today, setToday] = useState(null);
  const [alerts, setAlerts] = useState(null);
  const [open, setOpen] = useState(false);
  const patientId = patient?.id;
  const name = patient?.first_name || '';
  const refreshKey = scheduleKey(medications);

  const load = useCallback(() => {
    if (!patientId) return;
    // a failed load just hides the card; it must never break the page
    const get = path => Promise.resolve().then(() => apiService.get(path));
    get(`/family/doses/${patientId}/today`)
      .then(setToday)
      .catch(() => setToday(null));
    get(`/family/doses/${patientId}/alerts`)
      .then(setAlerts)
      .catch(() => setAlerts(null));
  }, [patientId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (!today?.doses?.length) return null;

  const mark = async (dose, status) => {
    const base = `/family/doses/${patientId}/log`;
    try {
      if (status) {
        await apiService.post(base, {
          medication_id: dose.medication_id,
          date: today.date,
          time: dose.time,
          status,
        });
      } else {
        const q = new URLSearchParams({
          medication_id: dose.medication_id,
          date: today.date,
          time: dose.time,
        });
        await apiService.delete(`${base}?${q}`);
      }
      load();
    } catch {
      notifyError('family:doses.markFailed');
    }
  };

  const missed = today.doses.filter(d => d.status === 'missed');
  const on = (alerts?.people || []).filter(p => p.enabled);

  return (
    <section className="dar-doses" aria-labelledby="dar-doses-title">
      <div>
        <div className="dar-doses-muted">{t('doses.whose', { name })}</div>
        <h2 id="dar-doses-title" className="dar-doses-title">
          {t('doses.title')}
        </h2>
      </div>
      {missed.length > 0 && (
        <div className="dar-doses-alert" role="status">
          <IconAlertCircle size={24} stroke={1.6} aria-hidden="true" />
          <strong>
            {t('doses.missedLine', {
              name,
              time: missed[0].time,
              med: missed[0].medication_name,
            })}
          </strong>
        </div>
      )}
      <ul className="dar-doses-list">
        {today.doses.map(d => {
          const Icon = ICONS[d.status];
          const open = d.status === 'due' || d.status === 'missed';
          const done = d.status === 'taken' || d.status === 'skipped';
          return (
            <li key={`${d.medication_id}-${d.time}`} className="dar-doses-row">
              <div className="dar-doses-main">
                <span
                  className={`dar-doses-time${d.status === 'due' ? ' is-due' : ''}`}
                  dir="ltr"
                >
                  {d.time}
                </span>
                <div className="dar-doses-what">
                  <span className="dar-doses-name">{d.medication_name}</span>
                  {d.dosage && (
                    <span className="dar-doses-muted">
                      <bdi className="dar-ltr">{d.dosage}</bdi>
                    </span>
                  )}
                </div>
              </div>
              <div className="dar-doses-actions">
                <span className={`dar-doses-tag is-${d.status}`}>
                  {Icon && <Icon size={18} stroke={1.8} aria-hidden="true" />}
                  {t(`doses.${d.status}`)}
                </span>
                {canEdit && open && (
                  <div className="dar-doses-buttons">
                    <button
                      type="button"
                      className="dar-doses-btn2"
                      onClick={() => mark(d, 'skipped')}
                    >
                      {t('doses.markSkip')}
                    </button>
                    <button
                      type="button"
                      className="dar-doses-btn"
                      onClick={() => mark(d, 'taken')}
                    >
                      {t('doses.markTaken')}
                    </button>
                  </div>
                )}
                {canEdit && done && (
                  <button
                    type="button"
                    className="dar-doses-link"
                    onClick={() => mark(d, null)}
                  >
                    {t('doses.undo')}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {canEdit && (
        <button
          type="button"
          className="dar-doses-alerts-row"
          onClick={() => setOpen(true)}
        >
          <span>
            {t('doses.alertsRow')}:{' '}
            {on.length ? on.map(p => p.name).join(', ') : t('doses.alertsOff')}
          </span>
          <IconChevronRight
            size={20}
            stroke={1.8}
            aria-hidden="true"
            className="dar-doses-chevron"
          />
        </button>
      )}
      <AlertSettings
        patientId={patientId}
        name={name}
        opened={open}
        onClose={() => setOpen(false)}
        onSaved={setAlerts}
      />
    </section>
  );
}
