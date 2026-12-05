import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {} }));
vi.mock('../../../services/api/patientApi', () => ({ default: {} }));
vi.mock('../../../services/api', () => ({ apiService: {} }));

import { buildReminders, nextReminder, toPluginWeekday } from '../reminders';

const mona = { id: 7, first_name: 'Mona' };
const med = over => ({
  id: 1,
  medication_name: 'Amlodipine',
  dosage: '5 mg',
  status: 'active',
  reminder_enabled: true,
  reminder_times: ['08:00', '21:30'],
  reminder_days: null,
  ...over,
});

describe('medicine reminders on the phone', () => {
  it('maps Python weekdays to the plugin', () => {
    expect(toPluginWeekday(0)).toBe(2); // Monday
    expect(toPluginWeekday(6)).toBe(1); // Sunday
    expect(toPluginWeekday(5)).toBe(7); // Saturday
  });

  it('makes one daily alarm per time', () => {
    const list = buildReminders([{ patient: mona, medications: [med()] }], '2026-12-05');
    expect(list).toHaveLength(2);
    expect(list[0].title).toBe('Mona · Amlodipine 5 mg');
    expect(list[0].body).toBe('08:00 · Time for this medicine');
    expect(list[0].schedule.on).toEqual({ hour: 8, minute: 0 });
    expect(list[1].extra).toEqual({ patientId: 7, medicationId: 1, kind: 'dar-medicine' });
  });

  it('makes one alarm per chosen weekday and uses the reminder note', () => {
    const list = buildReminders(
      [{ patient: mona, medications: [med({ reminder_times: ['14:00'], reminder_days: [0, 2], reminder_message: 'With food' })] }],
      '2026-12-05'
    );
    expect(list.map(n => n.schedule.on.weekday)).toEqual([2, 4]);
    expect(list[0].body).toBe('14:00 · With food');
  });

  it('skips stopped, ended and switched-off medicines', () => {
    const list = buildReminders(
      [
        {
          patient: mona,
          medications: [
            med({ status: 'stopped' }),
            med({ effective_period_end: '2026-11-01' }),
            med({ reminder_enabled: false }),
          ],
        },
      ],
      '2026-12-05'
    );
    expect(list).toHaveLength(0);
  });

  it('finds the next reminder', () => {
    const list = buildReminders([{ patient: mona, medications: [med()] }], '2026-12-05');
    const next = nextReminder(list, new Date(2026, 11, 5, 12, 0));
    expect(next.at.getHours()).toBe(21);
    expect(next.at.getMinutes()).toBe(30);
  });
});
