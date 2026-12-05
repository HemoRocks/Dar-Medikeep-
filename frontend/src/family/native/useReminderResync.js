/**
 * FAMILY: rebuild the phone's medicine reminders when the medicines list
 * changes (a medicine added, edited, stopped or deleted). Android app only.
 */
import { useEffect, useRef } from 'react';
import { isNativeApp } from './platform';
import { syncReminders } from './reminders';

const fingerprint = list =>
  JSON.stringify(
    (Array.isArray(list) ? list : []).map(m => [
      m.id,
      m.status,
      m.reminder_enabled,
      m.reminder_times,
      m.reminder_days,
      m.reminder_message,
      m.medication_name,
      m.dosage,
      m.effective_period_start,
      m.effective_period_end,
    ])
  );

export default function useReminderResync(medications) {
  const last = useRef(null);
  const key = fingerprint(medications);
  useEffect(() => {
    if (!isNativeApp() || !Array.isArray(medications)) return;
    if (last.current === null) {
      last.current = key; // first load: the app already synced on start
      return;
    }
    if (last.current === key) return;
    last.current = key;
    syncReminders().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on content
  }, [key]);
}
