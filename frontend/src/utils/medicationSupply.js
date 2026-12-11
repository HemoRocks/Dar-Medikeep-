/**
 * Estimates how much of a medication is left and when it runs out.
 *
 * Mirrors app/services/medication_supply.py (daily_use, estimate_supply) and
 * the scheduler's refill threshold; keep the two in sync. Daily use is
 * doses_per_day when set, otherwise the reminder times scaled by the share of
 * weekdays they fire on.
 */

export const DEFAULT_REFILL_ALERT_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

const toNumber = value =>
  value === '' || value === null || value === undefined
    ? null
    : Number.isFinite(Number(value))
      ? Number(value)
      : null;

export function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

// Whole days between two YYYY-MM-DD strings, using UTC so DST can't skew it
const daysBetween = (from, to) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS
  );

const addDays = (iso, days) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

export function getDailyUse(medication) {
  const explicit = toNumber(medication?.doses_per_day);
  if (explicit && explicit > 0) return explicit;
  const times = Array.isArray(medication?.reminder_times)
    ? medication.reminder_times.filter(Boolean).length
    : 0;
  if (!times) return null;
  const days =
    Array.isArray(medication?.reminder_days) && medication.reminder_days.length
      ? medication.reminder_days.length
      : 7;
  return (times * days) / 7;
}

/**
 * @returns {null | {remaining: number, daysLeft: number, runsOutOn: string,
 *   threshold: number, low: boolean}} null when there is no count or daily use
 */
export function getSupplyEstimate(medication, today = todayIso()) {
  const onHand = toNumber(medication?.supply_on_hand);
  const countedOn = medication?.supply_counted_on
    ? String(medication.supply_counted_on).slice(0, 10)
    : null;
  const perDay = getDailyUse(medication);
  if (onHand === null || !countedOn || !perDay) return null;

  const elapsed = Math.max(daysBetween(countedOn, today), 0);
  const remaining = Math.max(onHand - perDay * elapsed, 0);
  const daysLeft = Math.floor(remaining / perDay);
  const threshold =
    toNumber(medication?.refill_alert_days) || DEFAULT_REFILL_ALERT_DAYS;
  return {
    remaining: Math.round(remaining * 10) / 10,
    daysLeft,
    runsOutOn: addDays(today, daysLeft),
    threshold,
    low: daysLeft <= threshold,
  };
}
