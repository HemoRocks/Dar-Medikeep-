/**
 * FAMILY: the "Medicine reminders" card on the Sync page (Android app).
 * On/off for this phone, whose medicines, and the next reminder.
 * The work is in reminders.js.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch } from '@mantine/core';
import { IconBell, IconClock } from '@tabler/icons-react';
import { LocalNotifications } from '@capacitor/local-notifications';
import { notifyError } from '../../utils/notifyTranslated';
import {
  askNotificationPermission,
  reminderPeople,
  reminderSettings,
  saveReminderSettings,
  syncReminders,
} from './reminders';

const hhmm = d =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export default function RemindersCard() {
  const { t } = useTranslation('family');
  const [settings, setSettings] = useState(reminderSettings);
  const [people, setPeople] = useState([]);
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      setState(await syncReminders());
    } catch {
      notifyError('family:reminders.failed');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    reminderPeople()
      .then(setPeople)
      .catch(() => setPeople([]));
    refresh();
  }, [refresh]);

  const toggle = async on => {
    if (on && !(await askNotificationPermission())) {
      setState({ count: 0, blocked: true });
      return;
    }
    setSettings(saveReminderSettings({ on }));
    refresh();
  };

  const chosen = id => !settings.people || settings.people.includes(id);

  const togglePerson = id => {
    const all = people.map(p => p.id);
    const current = settings.people || all;
    const next = current.includes(id)
      ? current.filter(x => x !== id)
      : [...current, id];
    setSettings(
      saveReminderSettings({ people: next.length === all.length ? null : next })
    );
    refresh();
  };

  const sub = !settings.on
    ? t('reminders.offSub')
    : state?.blocked
      ? t('reminders.blocked')
      : state
        ? t('reminders.count', {
            meds: state.meds || 0,
            times: state.times || 0,
          })
        : '';

  return (
    <>
      <h2 className="dar-sync-label">{t('reminders.label')}</h2>
      <section className="dar-sync-card">
        <div className="dar-sync-row">
          <div className="dar-sync-icon dar-reminders-icon">
            <IconBell size={24} stroke={1.6} aria-hidden="true" />
          </div>
          <div className="dar-sync-grow">
            <div className="dar-sync-strong">{t('reminders.title')}</div>
            <div className="dar-sync-sub">{sub}</div>
          </div>
          <Switch
            size="lg"
            checked={settings.on}
            onChange={e => toggle(e.currentTarget.checked)}
            disabled={busy}
            aria-label={t('reminders.title')}
          />
        </div>

        {settings.on && state?.blocked && (
          <button
            type="button"
            className="dar-sync-btn2"
            onClick={async () => {
              if (await askNotificationPermission()) refresh();
              else LocalNotifications.requestPermissions().catch(() => {});
            }}
          >
            {t('reminders.allow')}
          </button>
        )}

        {settings.on && !state?.blocked && (
          <>
            {people.length > 1 && (
              <>
                <p className="dar-sync-note">{t('reminders.for')}</p>
                <div
                  className="dar-sync-chips"
                  role="group"
                  aria-label={t('reminders.for')}
                >
                  {people.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      className="dar-sync-chip"
                      aria-pressed={chosen(p.id)}
                      onClick={() => togglePerson(p.id)}
                    >
                      {p.first_name}
                    </button>
                  ))}
                </div>
              </>
            )}
            {state?.next && (
              <div className="dar-reminders-next">
                <IconClock size={20} stroke={1.6} aria-hidden="true" />
                <span>
                  {t('reminders.next', {
                    time: hhmm(state.next.at),
                    what: state.next.title,
                  })}
                </span>
              </div>
            )}
            {state && !state.count && (
              <p className="dar-sync-note">{t('reminders.none')}</p>
            )}
            <p className="dar-sync-note">{t('reminders.note')}</p>
          </>
        )}
      </section>
    </>
  );
}
