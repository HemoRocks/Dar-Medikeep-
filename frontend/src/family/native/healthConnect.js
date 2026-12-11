/**
 * FAMILY: Health Connect readings into Dar (Android app only).
 *
 * Samsung Health, blood pressure cuffs and glucose meters write into Health
 * Connect. DarHealthPlugin.kt reads it; this sends the readings to
 * /family/health-import/connect for the family member this phone belongs
 * to. The server drops readings it already has, so sending twice is safe.
 *
 * It runs by itself when the app opens or comes back, and every 15 minutes
 * while it is open, once the person has said yes on the Sync page. Each run
 * asks Health Connect what changed (per-kind changes tokens) and reads only
 * that; deletions on the phone are sent too.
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
// asking Health Connect for changes is cheap, so check often
const EVERY_MS = 15 * 60 * 1000;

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

const DAY_MS = 24 * 3600 * 1000;

function startOfLocalDay(iso) {
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/**
 * Decides what to read for each kind. `changes` is what DarHealth.changes()
 * returned, or null when this phone's app is too old to have it.
 *  - a kind never imported for this person, or a full re-read: everything
 *  - Health Connect listed changes: from the start of the earliest changed
 *    day (daily totals and averages are rebuilt for the whole day)
 *  - no changes: nothing to read
 *  - no token yet or an expired one: a day before this kind was last read
 * Returns {groups: {sinceIso: [kinds]}, deleted: [record ids]}.
 */
export function planReads({ kinds, seen, full, lastUntil, kindRead = {}, changes }) {
  const everything = new Date(EVERYTHING).toISOString();
  const groups = {};
  const deleted = [];
  const fallback = kind => {
    const last = kindRead[kind] || lastUntil;
    return last ? new Date(new Date(last).getTime() - DAY_MS).toISOString() : everything;
  };
  for (const kind of kinds) {
    let since;
    if (full || !lastUntil || !seen.includes(kind)) {
      since = everything;
    } else if (!changes) {
      since = fallback(kind);
    } else {
      const c = changes.kinds?.[kind];
      if (!c) continue; // not allowed in Health Connect
      if (c.deleted?.length) deleted.push(...c.deleted);
      if (c.status === 'ok') {
        if (!c.since) continue;
        since = startOfLocalDay(c.since);
      } else {
        since = fallback(kind);
      }
    }
    (groups[since] = groups[since] || []).push(kind);
  }
  return { groups, deleted };
}

async function upload(patientId, records, deleted) {
  let saved = 0;
  let skipped = 0;
  let removed = 0;
  for (let start = 0; start === 0 || start < records.length; start += 5000) {
    const chunk = records.slice(start, start + 5000);
    const gone = start === 0 ? deleted : [];
    if (!chunk.length && !gone.length) break;
    // eslint-disable-next-line no-await-in-loop -- one chunk at a time
    const response = await fetch('/api/v1/family/health-import/connect', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ patient_id: patientId, records: chunk, deleted: gone }),
    });
    if (!response.ok) throw new Error(`server_${response.status}`);
    // eslint-disable-next-line no-await-in-loop
    const out = await response.json();
    saved += out.saved || 0;
    skipped += out.skipped || 0;
    removed += out.deleted || 0;
  }
  return { saved, skipped, removed };
}

const tokenKind = key => key.split(':')[0];

/**
 * Reads what changed and sends it. Returns {saved, skipped, read, ...} or
 * throws. `full` reads the whole first period again (the server skips
 * repeats by record id).
 *
 * Each group of kinds is uploaded, then its tokens and read times are kept
 * at once, so a sync cut off half way goes on from where it stopped.
 */
export function importHealth({ full = false } = {}) {
  if (running) return running;
  running = (async () => {
    const settings = healthSettings();
    const pid = settings.patientId;
    if (!pid) throw new Error('no_person');
    const lastUntil = settings.until?.[pid];
    const seen = settings.seenKinds?.[pid] || (lastUntil ? DEFAULT_KINDS.slice(0, 4) : []);
    const oldTokens = settings.tokens?.[pid] || {};
    let changes = null;
    try {
      changes = await DarHealth.changes({ kinds: settings.kinds, tokens: full ? {} : oldTokens });
    } catch {
      changes = null; // an older app: read by time as before
    }
    const { groups, deleted } = planReads({
      kinds: settings.kinds,
      seen,
      full,
      lastUntil,
      kindRead: settings.kindRead?.[pid],
      changes,
    });

    let state = healthSettings();
    const keep = (doneKinds, until) => {
      state = healthSettings();
      const done = new Set(doneKinds);
      const tokens = { ...(state.tokens?.[pid] || {}) };
      for (const [key, value] of Object.entries(changes?.tokens || {})) {
        if (done.has(tokenKind(key))) tokens[key] = value;
      }
      const kindRead = { ...(state.kindRead?.[pid] || {}) };
      if (until) doneKinds.forEach(k => { kindRead[k] = until; });
      saveHealthSettings({
        tokens: { ...(state.tokens || {}), [pid]: tokens },
        kindRead: { ...(state.kindRead || {}), [pid]: kindRead },
      });
    };

    const byType = {};
    const skippedKinds = new Set();
    let read = 0;
    let saved = 0;
    let skipped = 0;
    let removed = 0;
    let first = null;
    let last = null;
    let until = null;
    let pendingDeleted = deleted;
    const readKinds = new Set(Object.values(groups).flat());

    // kinds with nothing new: only deletions to send, then keep their tokens
    if (pendingDeleted.length && !readKinds.size) {
      const out = await upload(pid, [], pendingDeleted);
      removed += out.removed;
      pendingDeleted = [];
    }
    if (!pendingDeleted.length) keep(settings.kinds.filter(k => !readKinds.has(k)));

    for (const [since, kinds] of Object.entries(groups)) {
      // eslint-disable-next-line no-await-in-loop -- Health Connect reads one at a time
      const result = await DarHealth.read({ since, kinds });
      const records = result?.records || [];
      (result?.skipped || []).forEach(k => skippedKinds.add(k));
      for (const r of records) {
        byType[r.type] = (byType[r.type] || 0) + 1;
        if (!first || r.time < first) first = r.time;
        if (!last || r.time > last) last = r.time;
      }
      // eslint-disable-next-line no-await-in-loop
      const out = await upload(pid, records, pendingDeleted);
      if (pendingDeleted.length) {
        pendingDeleted = [];
        keep(settings.kinds.filter(k => !readKinds.has(k)));
      }
      read += records.length;
      saved += out.saved;
      skipped += out.skipped;
      removed += out.removed;
      until = result?.until || new Date().toISOString();
      keep(kinds.filter(k => !skippedKinds.has(k)), until);
    }

    state = healthSettings();
    const seenKinds = {
      ...(state.seenKinds || {}),
      [pid]: [...new Set([...seen, ...[...readKinds].filter(k => !skippedKinds.has(k))])],
    };
    const summary = {
      read,
      saved,
      skipped,
      removed,
      byType,
      first,
      last,
      incremental: Boolean(changes),
      full: !lastUntil || full,
    };
    saveHealthSettings({
      until: { ...(state.until || {}), [pid]: until || new Date().toISOString() },
      seenKinds,
      lastRun: Date.now(),
      lastSaved: saved,
      lastError: null,
      lastResult: summary,
    });
    if (saved || removed) {
      window.dispatchEvent(new CustomEvent('dar:synced', { detail: { saved, removed, source: 'health' } }));
    }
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
