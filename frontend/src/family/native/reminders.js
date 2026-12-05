/**
 * FAMILY: medicine reminders as phone notifications (Android app only).
 *
 * Medications keep their reminder times on the server, which today sends
 * them only to Discord, email, ntfy and the like. The app turns the same
 * times into notifications scheduled on the phone, so they ring without
 * internet. They are rebuilt each time the app opens or comes back, after a
 * medicine is saved, and when the settings below change (Dar design:
 * "Medicine reminders on the phone").
 *
 * Settings, per phone: on/off and whose medicines (patient ids; null means
 * everyone this account can see).
 */
import { LocalNotifications } from '@capacitor/local-notifications';
import i18n from 'i18next';
import { isNativeApp } from './platform';
import patientApi from '../../services/api/patientApi';
import { apiService } from '../../services/api';
import { getReminderBlockers } from '../../utils/medicationReminders';

const KEY = 'dar.reminders';
const CHANNEL = 'medicines';
// Our notification ids live in this range so other notifications are left alone
const ID_BASE = 700000;
const ID_SPAN = 99999;

export function reminderSettings() {
  try {
    return {
      on: false,
      people: null,
      ...JSON.parse(localStorage.getItem(KEY) || '{}'),
    };
  } catch {
    return { on: false, people: null };
  }
}

export function saveReminderSettings(next) {
  const merged = { ...reminderSettings(), ...next };
  localStorage.setItem(KEY, JSON.stringify(merged));
  return merged;
}

/** Python weekday (Mon=0 … Sun=6) to the plugin's (Sun=1 … Sat=7). */
export function toPluginWeekday(pythonDay) {
  return ((Number(pythonDay) + 1) % 7) + 1;
}

function parseTime(value) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  return hour < 24 && minute < 60 ? { hour, minute } : null;
}

const t = (key, fallback, values) =>
  i18n.isInitialized
    ? i18n.t(`family:reminders.${key}`, { defaultValue: fallback, ...values })
    : fallback;

/**
 * The notifications for a set of medications, as plain objects (testable
 * without the phone). Each time and weekday becomes one repeating alarm.
 */
export function buildReminders(people, today) {
  const out = [];
  let next = ID_BASE;
  people.forEach(({ patient, medications }) => {
    (medications || []).forEach(med => {
      if (!med?.reminder_enabled) return;
      const blockers = getReminderBlockers(
        { ...med, reminder_days: null },
        today
      );
      if (blockers.length) return; // stopped, ended or not started yet
      const days =
        Array.isArray(med.reminder_days) && med.reminder_days.length
          ? med.reminder_days
          : [null];
      (med.reminder_times || []).forEach(time => {
        const at = parseTime(time);
        if (!at) return;
        const hhmm = `${String(at.hour).padStart(2, '0')}:${String(at.minute).padStart(2, '0')}`;
        const name = [med.medication_name, med.dosage]
          .filter(Boolean)
          .join(' ');
        days.forEach(day => {
          if (next > ID_BASE + ID_SPAN) return;
          out.push({
            id: next++,
            channelId: CHANNEL,
            title: `${patient.first_name || ''} · ${name}`.replace(/^ · /, ''),
            body: `${hhmm} · ${med.reminder_message || t('body', 'Time for this medicine')}`,
            smallIcon: 'ic_stat_dar',
            schedule: {
              on: day === null ? at : { ...at, weekday: toPluginWeekday(day) },
              allowWhileIdle: true,
            },
            extra: {
              patientId: patient.id,
              medicationId: med.id,
              kind: 'dar-medicine',
            },
          });
        });
      });
    });
  });
  return out;
}

async function clearOurs() {
  const { notifications = [] } = await LocalNotifications.getPending();
  const ours = notifications.filter(
    n => n.id >= ID_BASE && n.id <= ID_BASE + ID_SPAN
  );
  if (ours.length) {
    await LocalNotifications.cancel({
      notifications: ours.map(n => ({ id: n.id })),
    });
  }
}

let channelReady = false;
async function ensureChannel() {
  if (channelReady) return;
  await LocalNotifications.createChannel({
    id: CHANNEL,
    name: t('channel', 'Medicine reminders'),
    importance: 5,
    visibility: 1,
    vibration: true,
  });
  channelReady = true;
}

/** Asks Android for permission; true when notifications may show. */
export async function askNotificationPermission() {
  if (!isNativeApp()) return false;
  let { display } = await LocalNotifications.checkPermissions();
  if (display !== 'granted') {
    ({ display } = await LocalNotifications.requestPermissions());
  }
  return display === 'granted';
}

async function exactAllowed() {
  try {
    const { exact_alarm: exact } =
      await LocalNotifications.checkExactNotificationSetting();
    return exact === 'granted';
  } catch {
    return false;
  }
}

/** Everyone whose medicines this phone may remind about. */
export async function reminderPeople() {
  const response = await patientApi.getAccessiblePatients('view');
  return response?.patients || [];
}

let running = null;

/**
 * Rebuilds the phone's reminders from the server (or the offline copy).
 * Returns { count, next } for the Sync page, or null when turned off.
 */
export function syncReminders() {
  if (!isNativeApp()) return Promise.resolve(null);
  if (running) return running;
  running = (async () => {
    const settings = reminderSettings();
    if (!settings.on) {
      await clearOurs();
      return null;
    }
    const { display } = await LocalNotifications.checkPermissions();
    if (display !== 'granted') {
      await clearOurs();
      return { count: 0, blocked: true };
    }
    const everyone = await reminderPeople();
    const chosen = settings.people
      ? everyone.filter(p => settings.people.includes(p.id))
      : everyone;
    const people = [];
    for (const patient of chosen) {
      // eslint-disable-next-line no-await-in-loop -- a few people, one at a time
      const medications = await apiService.getPatientMedications(patient.id);
      people.push({
        patient,
        medications: Array.isArray(medications) ? medications : [],
      });
    }
    const list = buildReminders(people);
    const exact = await exactAllowed();
    await ensureChannel();
    await clearOurs();
    if (list.length) {
      await LocalNotifications.schedule({
        notifications: list.map(n => ({ ...n, isExactNotification: exact })),
      });
    }
    const meds = new Set(list.map(n => n.extra.medicationId));
    const times = new Set(
      list.map(n => `${n.extra.medicationId} ${n.body.slice(0, 5)}`)
    );
    return {
      count: list.length,
      meds: meds.size,
      times: times.size,
      next: nextReminder(list),
    };
  })().finally(() => {
    running = null;
  });
  return running;
}

/** The soonest reminder from now, for "Next: 14:00 · …". */
export function nextReminder(list, now = new Date()) {
  let best = null;
  list.forEach(n => {
    const { hour, minute, weekday } = n.schedule.on;
    for (let add = 0; add < 8; add += 1) {
      const d = new Date(now);
      d.setDate(d.getDate() + add);
      d.setHours(hour, minute, 0, 0);
      if (d <= now) continue;
      if (weekday && d.getDay() + 1 !== weekday) continue;
      if (!best || d < best.at) best = { at: d, title: n.title };
      break;
    }
  });
  return best;
}

/**
 * Opens the medicines of the person a tapped reminder was for.
 * Returns the remove function for the listener.
 */
export function listenForReminderTaps(onTap) {
  if (!isNativeApp()) return () => {};
  const handle = LocalNotifications.addListener(
    'localNotificationActionPerformed',
    action => {
      const extra = action?.notification?.extra;
      if (extra?.kind === 'dar-medicine') onTap(extra);
    }
  );
  return () => {
    Promise.resolve(handle).then(h => h?.remove?.());
  };
}
