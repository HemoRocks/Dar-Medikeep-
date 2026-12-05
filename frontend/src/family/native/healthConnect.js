/**
 * FAMILY: Health Connect readings into Dar (Android app only).
 *
 * Samsung Health, blood pressure cuffs and glucose meters write into Health
 * Connect. DarHealthPlugin.kt reads it; this sends the readings to
 * /family/health-import/connect for the family member this phone belongs
 * to. The server drops readings it already has, so sending twice is safe.
 *
 * It runs by itself when the app opens or comes back, at most once an hour,
 * once the person has said yes on the Sync page.
 */
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';

const DarHealth = registerPlugin('DarHealth');

export const HEALTH_KINDS = [
  'weight',
  'blood_pressure',
  'blood_glucose',
  'heart_rate',
  'oxygen_saturation',
  'temperature',
  'respiratory_rate',
  'height',
  // FAMILY: kept in family_health_metrics, shown on /activity
  'sleep',
  'steps',
  'distance',
  'active_calories',
  'exercise',
  'resting_heart_rate',
  'hrv',
  'body_fat',
  'vo2_max',
  'hydration',
  'nutrition',
];

// chosen for people who set up Health Connect before these existed: the
// Sync page then asks once to allow them
const ADDED_IN_V2 = ['sleep', 'steps', 'distance', 'active_calories', 'exercise', 'resting_heart_rate', 'hrv', 'body_fat', 'vo2_max'];
const DEFAULT_KINDS = ['weight', 'blood_pressure', 'blood_glucose', 'heart_rate', ...ADDED_IN_V2];

const KEY = 'dar.health';
// the first import asks for everything; Health Connect gives all of it when
// "past data" is allowed, otherwise only 30 days before Dar was first allowed
const EVERYTHING = '2000-01-01T00:00:00Z';
const EVERY_MS = 60 * 60 * 1000;

export function healthSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    saved = {};
  }
  const settings = { kinds: DEFAULT_KINDS, ...saved };
  if (saved.kinds && !saved.kindsV2) {
    settings.kinds = [...new Set([...saved.kinds, ...ADDED_IN_V2])];
    settings.kindsV2 = true;
    localStorage.setItem(KEY, JSON.stringify(settings));
  }
  return settings;
}

export function saveHealthSettings(change) {
  const next = { ...healthSettings(), ...change };
  localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent('dar:health'));
  return next;
}

export async function healthStatus() {
  if (!isNativeApp()) return { status: 'not_app', granted: [] };
  try {
    return await DarHealth.status();
  } catch {
    return { status: 'not_installed', granted: [] };
  }
}

export async function askHealthPermission(kinds) {
  return DarHealth.askPermission({ kinds });
}

export const openHealthSettings = () => DarHealth.openSettings();
export const installHealthConnect = () => DarHealth.install();

let running = null;

/**
 * Reads new readings and sends them. Returns {saved, skipped, read} or
 * throws. `full` reads the whole first period again (the server skips
 * repeats).
 */
export function importHealth({ full = false } = {}) {
  if (running) return running;
  running = (async () => {
    const settings = healthSettings();
    if (!settings.patientId) throw new Error('no_person');
    const lastUntil = settings.until?.[settings.patientId];
    const since =
      !full && lastUntil
        ? new Date(new Date(lastUntil).getTime() - 24 * 3600 * 1000) // a day back, for late syncs
        : new Date(EVERYTHING);
    // a kind never imported for this person gets its whole history
    const seen = settings.seenKinds?.[settings.patientId] || (lastUntil ? DEFAULT_KINDS.slice(0, 4) : []);
    const fresh = since.toISOString() === new Date(EVERYTHING).toISOString()
      ? []
      : settings.kinds.filter(k => !seen.includes(k));
    const known = settings.kinds.filter(k => !fresh.includes(k));
    const result = known.length
      ? await DarHealth.read({ since: since.toISOString(), kinds: known })
      : { records: [], until: new Date().toISOString() };
    if (fresh.length) {
      const more = await DarHealth.read({ since: EVERYTHING, kinds: fresh });
      result.records = [...(result.records || []), ...(more?.records || [])];
      result.skipped = [...(result.skipped || []), ...(more?.skipped || [])];
    }
    const records = result?.records || [];
    let saved = 0;
    let skipped = 0;
    const byType = {};
    let first = null;
    let last = null;
    for (const r of records) {
      byType[r.type] = (byType[r.type] || 0) + 1;
      if (!first || r.time < first) first = r.time;
      if (!last || r.time > last) last = r.time;
    }
    for (let start = 0; start < Math.max(records.length, 1); start += 5000) {
      const chunk = records.slice(start, start + 5000);
      if (!chunk.length) break;
      const response = await fetch('/api/v1/family/health-import/connect', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ patient_id: settings.patientId, records: chunk }),
      });
      if (!response.ok) throw new Error(`server_${response.status}`);
      const out = await response.json();
      saved += out.saved || 0;
      skipped += out.skipped || 0;
    }
    const until = { ...(settings.until || {}), [settings.patientId]: result?.until || new Date().toISOString() };
    // only kinds Health Connect let us read count as imported
    const skippedKinds = new Set(result?.skipped || []);
    const seenKinds = {
      ...(settings.seenKinds || {}),
      [settings.patientId]: [...new Set([...seen, ...settings.kinds.filter(k => !skippedKinds.has(k))])],
    };
    const summary = {
      read: records.length,
      saved,
      skipped,
      byType,
      first,
      last,
      since: since.toISOString(),
      full: !lastUntil || full,
    };
    saveHealthSettings({ until, seenKinds, lastRun: Date.now(), lastSaved: saved, lastError: null, lastResult: summary });
    if (saved) window.dispatchEvent(new CustomEvent('dar:synced'));
    return summary;
  })();
  running.catch(error => {
    saveHealthSettings({ lastError: String(error?.message || error), lastTry: Date.now() });
  }).finally(() => {
    running = null;
  });
  return running;
}

/** Called on app open and resume: imports when it is on and due. */
export async function importHealthIfDue() {
  const settings = healthSettings();
  if (!settings.enabled || !settings.patientId) return;
  if (settings.lastRun && Date.now() - settings.lastRun < EVERY_MS) return;
  if (settings.lastTry && Date.now() - settings.lastTry < 10 * 60 * 1000) return;
  const { status, granted } = await healthStatus();
  if (status !== 'available' || !granted?.length) return;
  try {
    await importHealth();
  } catch {
    /* shown on the Sync page */
  }
}
