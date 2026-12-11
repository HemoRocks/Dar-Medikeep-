/**
 * FAMILY: offline use in the Dar Android app.
 *
 * Wraps window.fetch once, at start-up, so every API client in the app
 * (services/api, apiClient, baseApi, the auth service) gets the same rules
 * without changing upstream code:
 *
 * - Requests to /api/... go to the family server (platform.js): the NAS's
 *   home-network address when it answers, else the Tailscale address. Saved
 *   answers and queued changes use a neutral origin (KEY_ORIGIN), so they
 *   stay valid when the app moves between the two.
 * - GET: the answer is saved. With no connection, or when the server takes
 *   too long, the saved answer is shown instead.
 * - POST / PUT / PATCH / DELETE with a JSON body: with no connection the
 *   change is queued and the page gets an answer as if it had been saved.
 *   A new record gets a temporary negative id until the server gives it one.
 *   Lists shown offline include queued changes.
 * - The queue is sent in order when the server is reachable again: on
 *   reconnect, on app resume, every minute while anything waits, or with
 *   "Sync now" on the Sync page.
 * - Conflicts: an edit or delete remembers the record's updated_at from when
 *   it was made. If the server copy changed since (someone else edited it),
 *   the change waits on the Sync page for "Keep mine" or "Keep theirs".
 *   Edits to the same record made earlier on this phone never conflict.
 * - File uploads, sign-in and imports are never queued: they need the server.
 */
import { Network } from '@capacitor/network';
import { App } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';
import { responses, queue } from './store';
import {
  awayOrigin,
  homeOrigin,
  isNativeApp,
  serverOrigin,
  serverPlace,
  setServerPlace,
} from './platform';

const DarServer = registerPlugin('DarServer');

const SLOW_MS = 8000; // with a saved answer, wait this long for the server
const RETRY_MS = 60 * 1000;
const HOME_MS = 1500; // the NAS on the home network answers fast, or not at all
const KEY_ORIGIN = 'https://dar.server'; // saved answers and queue, whichever address
const ID_MAP_KEY = 'dar.offline.ids';
const LAST_SYNC_KEY = 'dar.offline.lastSync';

const NEVER_QUEUE = [
  '/frontend-logs',
  '/auth/',
  '/family/passkeys',
  '/family/app-link',
  '/family/device-keys',
  '/family/health-import',
  '/family/lab-import',
  '/family/doctor-visit/report', // makes a PDF: needs the server
  '/custom-reports/generate',
  '/upload',
  '/files',
  '/export',
  '/import',
];

let originalFetch = null;
let started = false;
let syncing = null;
let retryTimer = null;
let choosing = null;

const state = {
  network: true, // the phone has a connection
  reachable: true, // the last request reached the server
  syncing: false,
  waiting: 0,
  conflicts: 0,
  failed: 0,
  needsSignIn: false,
  lastSync: Number(localStorage.getItem(LAST_SYNC_KEY) || 0) || null,
  offlineSince: null, // when saved data started being shown
  place: 'away', // 'home': the NAS on the home network; 'away': Tailscale
  localNetwork: 'granted', // Android 17 permission to reach the home network
};
const listeners = new Set();

function emit() {
  const snapshot = getSyncStatus();
  listeners.forEach(fn => {
    try {
      fn(snapshot);
    } catch {
      /* a listener's own problem */
    }
  });
}

export function getSyncStatus() {
  return { ...state, online: state.reachable };
}

export function subscribeSync(fn) {
  listeners.add(fn);
  fn(getSyncStatus());
  return () => listeners.delete(fn);
}

// a good answer after "sign in again": send what waits
function serverAnswered(response) {
  setReachable(true);
  if (state.needsSignIn && response?.ok) {
    state.needsSignIn = false;
    emit();
    scheduleSync(500);
  }
}

function setReachable(value) {
  if (state.reachable === value) return;
  state.reachable = value;
  if (!value && !state.offlineSince) state.offlineSince = Date.now();
  if (value) state.offlineSince = null;
  emit();
  if (value) scheduleSync(0);
}

// ---------- URLs ----------

// an app URL in its neutral form (KEY_ORIGIN + path), or null if not for the server
function toServer(input) {
  const url = String(input);
  for (const origin of [KEY_ORIGIN, serverOrigin(), homeOrigin(), awayOrigin()]) {
    if (origin && url.startsWith(`${origin}/`)) return KEY_ORIGIN + url.slice(origin.length);
  }
  if (url.startsWith('/api/') || url === '/health' || url.startsWith('/health?')) {
    return KEY_ORIGIN + url;
  }
  const here = window.location.origin;
  if (url.startsWith(`${here}/api/`) || url.startsWith(`${here}/health`)) {
    return KEY_ORIGIN + url.slice(here.length);
  }
  return null;
}

// where a neutral URL is sent right now
function real(url) {
  const text = String(url);
  if (text.startsWith(KEY_ORIGIN)) return serverOrigin() + text.slice(KEY_ORIGIN.length);
  if (text.startsWith('/')) return serverOrigin() + text;
  return text;
}

function net(url, init) {
  return originalFetch(real(url), init);
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, fail) => setTimeout(() => fail(new Error('timeout')), ms)),
  ]);
}

function parse(url) {
  const u = new URL(url);
  const path = u.pathname.replace(/\/+$/, '');
  const parts = path.split('/');
  const last = parts[parts.length - 1];
  const isItem = /^-?\d+$/.test(last);
  return {
    path,
    collection: isItem ? parts.slice(0, -1).join('/') : path,
    id: isItem ? Number(last) : null,
    patientId: u.searchParams.get('patient_id'),
  };
}

const isTemp = id => typeof id === 'number' && id < 0;
const hasTempId = url => /\/-\d+(?=[/?]|$)/.test(new URL(url).pathname);

function idMap() {
  try {
    return JSON.parse(localStorage.getItem(ID_MAP_KEY) || '{}');
  } catch {
    return {};
  }
}

function rememberId(temp, real) {
  const map = idMap();
  map[temp] = real;
  localStorage.setItem(ID_MAP_KEY, JSON.stringify(map));
}

function swapTempIds(text) {
  if (!text) return text;
  const map = idMap();
  let out = text;
  Object.entries(map).forEach(([temp, real]) => {
    out = out.split(`/${temp}/`).join(`/${real}/`);
    out = out.replace(new RegExp(`/${temp}(?=[?]|$)`), `/${real}`);
    out = out.replace(new RegExp(`(":\\s*)${temp}(?=[,}\\]])`, 'g'), `$1${real}`);
  });
  return out;
}

function shouldNeverQueue(url) {
  const { pathname } = new URL(url);
  return NEVER_QUEUE.some(part => pathname.includes(part));
}

// ---------- Responses ----------

function jsonResponse(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extra },
  });
}

function listOf(data) {
  if (Array.isArray(data)) return { list: data, wrap: x => x };
  for (const key of ['items', 'data', 'results']) {
    if (data && Array.isArray(data[key])) {
      return { list: data[key], wrap: x => ({ ...data, [key]: x }) };
    }
  }
  return null;
}

/** Shows queued changes in an answer: new rows, edits, deletions. */
function overlay(url, data, pending) {
  if (!pending.length || data == null) return data;
  const target = parse(url);
  const found = listOf(data);
  if (found) {
    let list = [...found.list];
    for (const item of pending) {
      const p = parse(item.url);
      const samePerson =
        !target.patientId || !p.patientId || target.patientId === p.patientId;
      if (item.method === 'POST' && p.path === target.path && samePerson && item.preview) {
        list.unshift(item.preview);
      } else if (p.collection === target.path && p.id != null) {
        if (item.method === 'DELETE') list = list.filter(row => row?.id !== p.id);
        else if (item.preview) {
          list = list.map(row => (row?.id === p.id ? { ...row, ...item.preview } : row));
        }
      }
    }
    return found.wrap(list);
  }
  if (typeof data === 'object' && target.id != null) {
    let out = data;
    for (const item of pending) {
      const p = parse(item.url);
      if (p.path === target.path && item.method !== 'DELETE' && item.preview) {
        out = { ...out, ...item.preview };
      }
    }
    return out;
  }
  return data;
}

async function pendingItems() {
  const all = await queue.all();
  return all.filter(item => item.state !== 'discarded');
}

async function savedAnswer(url) {
  const saved = await responses.get(url);
  if (saved) return saved;
  // a new record made offline has no saved answer: show what was queued
  const { id } = parse(url);
  if (isTemp(id)) {
    const create = (await queue.all()).find(item => item.tempId === id);
    if (create) return { body: JSON.stringify(create.preview), savedAt: create.createdAt };
  }
  return null;
}

async function answerFromSaved(url) {
  const saved = await savedAnswer(url);
  if (!saved) return null;
  let data;
  try {
    data = JSON.parse(saved.body);
  } catch {
    return null;
  }
  data = overlay(url, data, await pendingItems());
  return jsonResponse(data, 200, { 'X-Dar-Saved-At': String(saved.savedAt) });
}

async function save(url, response) {
  try {
    const type = response.headers.get('content-type') || '';
    if (response.status !== 200 || !type.includes('json')) return;
    const body = await response.clone().text();
    await responses.put(url, { body, savedAt: Date.now() });
  } catch {
    /* saving is best effort */
  }
}

async function withOverlay(url, response) {
  const pending = await pendingItems();
  if (!pending.length) return response;
  const type = response.headers.get('content-type') || '';
  if (response.status !== 200 || !type.includes('json')) return response;
  try {
    const data = overlay(url, await response.clone().json(), pending);
    return jsonResponse(data, 200);
  } catch {
    return response;
  }
}

// ---------- GET ----------

async function handleGet(url, init) {
  const aborted = () => init?.signal?.aborted;
  const network = net(url, init).then(async response => {
    serverAnswered(response);
    await save(url, response);
    return response;
  });
  if (!state.reachable) {
    // known offline: answer at once from saved data; the request above still
    // runs and brings the app back online if it gets through
    network.catch(() => {});
    const saved = await answerFromSaved(url);
    if (saved) return saved;
  }
  const saved = await savedAnswer(url);
  try {
    let response;
    if (saved) {
      const slow = new Promise(resolve => setTimeout(() => resolve('slow'), SLOW_MS));
      response = await Promise.race([network, slow]);
      if (response === 'slow') {
        network.catch(() => setReachable(false));
        return (await answerFromSaved(url)) || network;
      }
    } else {
      response = await network;
    }
    return withOverlay(url, response);
  } catch (error) {
    if (aborted()) throw error;
    setReachable(false);
    const fallback = await answerFromSaved(url);
    if (fallback) return fallback;
    throw error;
  }
}

// ---------- Changes ----------

async function baseVersion(url) {
  // the record's updated_at as this phone last saw it
  const { collection, id } = parse(url);
  const saved = await responses.get(url.split('?')[0]) || (await responses.get(url));
  try {
    if (saved) return JSON.parse(saved.body)?.updated_at || null;
  } catch {
    /* fall through to lists */
  }
  const keys = await responses.keys();
  for (const key of keys) {
    if (parse(key).path !== collection) continue;
    try {
      const found = listOf(JSON.parse((await responses.get(key)).body));
      const row = found?.list.find(r => r?.id === id);
      if (row) return row.updated_at || null;
    } catch {
      /* next */
    }
  }
  return null;
}

function bodyObject(text) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

async function enqueue(method, url, init) {
  const body = typeof init?.body === 'string' ? init.body : '';
  const data = bodyObject(body);
  const now = new Date().toISOString();
  const { id } = parse(url);

  // changes to a record that is itself still waiting to be created
  if (isTemp(id)) {
    const all = await queue.all();
    const create = all.find(item => item.tempId === id);
    if (create) {
      if (method === 'DELETE') {
        await queue.remove(create.id);
        for (const item of all) {
          if (item.id !== create.id && item.url.includes(`/${id}`)) await queue.remove(item.id);
        }
        await refreshCounts();
        return jsonResponse({ detail: 'Removed before it was sent' }, 200);
      }
      const merged = { ...bodyObject(create.body), ...data };
      create.body = JSON.stringify(merged);
      create.preview = { ...create.preview, ...data, updated_at: now };
      await queue.put(create);
      await refreshCounts();
      return jsonResponse(create.preview, 200, { 'X-Dar-Queued': '1' });
    }
  }

  const item = {
    method,
    url,
    body,
    contentType: (init?.headers && (init.headers['Content-Type'] || init.headers['content-type'])) || 'application/json',
    createdAt: Date.now(),
    state: 'waiting',
  };
  if (method === 'POST') {
    item.tempId = -(Date.now() % 1e9) - Math.floor(Math.random() * 1000);
    item.preview = { ...data, id: item.tempId, created_at: now, updated_at: now, _dar_pending: true };
  } else {
    item.base = await baseVersion(url);
    if (method !== 'DELETE') {
      const saved = await savedAnswer(url.split('?')[0]);
      let current = {};
      try {
        current = saved ? JSON.parse(saved.body) : {};
      } catch {
        current = {};
      }
      item.preview = { ...current, ...data, id, updated_at: now, _dar_pending: true };
    }
  }
  await queue.add(item);
  await refreshCounts();
  scheduleSync(RETRY_MS);
  if (method === 'DELETE') return jsonResponse({ detail: 'Queued' }, 200, { 'X-Dar-Queued': '1' });
  return jsonResponse(item.preview, method === 'POST' ? 201 : 200, { 'X-Dar-Queued': '1' });
}

async function handleChange(method, url, init) {
  const body = init?.body;
  const queueable = (body == null || typeof body === 'string') && !shouldNeverQueue(url);
  if (!queueable) return net(url, init);
  if (hasTempId(url) || (typeof body === 'string' && /":\s*-\d{4,}[,}\]]/.test(body))) {
    return enqueue(method, url, init);
  }
  try {
    const response = await net(url, init);
    serverAnswered(response);
    return response;
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    setReachable(false);
    return enqueue(method, url, init);
  }
}

// ---------- Sending the queue ----------

async function refreshCounts() {
  const all = await queue.all();
  state.waiting = all.filter(i => i.state === 'waiting').length;
  state.conflicts = all.filter(i => i.state === 'conflict').length;
  state.failed = all.filter(i => i.state === 'failed').length;
  emit();
  return all;
}

async function readServerCopy(url) {
  const response = await net(url, {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (response.status === 404) return { gone: true };
  if (!response.ok) return { unknown: true };
  try {
    return { data: await response.json() };
  } catch {
    return { unknown: true };
  }
}

async function detail(response) {
  try {
    const data = await response.json();
    const d = data?.detail;
    if (typeof d === 'string') return d;
    if (d?.message) return d.message;
    if (Array.isArray(d) && d[0]?.msg) return d[0].msg;
    return data?.message || `Error ${response.status}`;
  } catch {
    return `Error ${response.status}`;
  }
}

/** Sends one item. Returns 'sent' | 'held' | 'stop'. */
async function send(item) {
  const url = swapTempIds(item.url);
  if (hasTempId(url)) return 'held'; // its record has not been created yet
  const body = swapTempIds(item.body);

  if (item.method !== 'POST' && !item.force) {
    const server = await readServerCopy(url);
    if (server.gone) {
      if (item.method === 'DELETE') {
        await queue.remove(item.id);
        return 'sent';
      }
      await queue.put({ ...item, state: 'conflict', reason: 'gone' });
      return 'held';
    }
    const theirs = server.data?.updated_at;
    if (item.base && theirs && theirs !== item.base) {
      await queue.put({ ...item, state: 'conflict', reason: 'changed', theirs: server.data });
      return 'held';
    }
  }

  const response = await net(url, {
    method: item.method,
    credentials: 'include',
    headers: { 'Content-Type': item.contentType || 'application/json', Accept: 'application/json' },
    body: item.method === 'DELETE' ? undefined : body || undefined,
  });
  if (response.status === 401) {
    state.needsSignIn = true;
    return 'stop';
  }
  if (response.status >= 500) return 'stop'; // try again later
  if (!response.ok) {
    await queue.put({ ...item, state: 'failed', error: await detail(response) });
    return 'held';
  }
  if (item.method === 'POST' && item.tempId) {
    try {
      const created = await response.json();
      if (created?.id != null) rememberId(item.tempId, created.id);
    } catch {
      /* no body */
    }
  }
  await queue.remove(item.id);
  return 'sent';
}

async function refreshSaved(collections) {
  const keys = await responses.keys();
  await Promise.all(
    keys
      .filter(key => {
        const p = parse(key);
        return collections.has(p.path) || collections.has(p.collection);
      })
      .map(async key => {
        try {
          const response = await net(key, {
            credentials: 'include',
            headers: { Accept: 'application/json' },
          });
          await save(key, response);
        } catch {
          /* next time */
        }
      })
  );
}

export function syncNow() {
  if (syncing) return syncing;
  syncing = (async () => {
    state.syncing = true;
    emit();
    const touched = new Set();
    let stopped = false;
    try {
      // nothing may be waiting: ask the server itself whether it is there,
      // so a sync never reports success while the server is away
      if (!(await probeServer())) stopped = true;
      const all = stopped ? [] : (await queue.all()).sort((a, b) => a.id - b.id);
      for (const item of all) {
        if (item.state !== 'waiting') continue;
        let result;
        try {
          result = await send(item);
        } catch {
          setReachable(false);
          stopped = true;
          break;
        }
        if (result === 'stop') {
          stopped = true;
          break;
        }
        if (result === 'sent') {
          setReachable(true);
          touched.add(parse(item.url).collection);
          touched.add(parse(item.url).path);
        }
      }
      if (!stopped) {
        state.needsSignIn = false;
        state.lastSync = Date.now();
        localStorage.setItem(LAST_SYNC_KEY, String(state.lastSync));
      }
      if (touched.size) {
        await refreshSaved(touched);
        window.dispatchEvent(new CustomEvent('dar:synced'));
      }
    } finally {
      state.syncing = false;
      syncing = null;
      const all = await refreshCounts();
      if (all.some(i => i.state === 'waiting')) scheduleSync(RETRY_MS);
    }
  })();
  return syncing;
}

async function probeServer() {
  await chooseServer();
  try {
    const ping = await withTimeout(net(`${KEY_ORIGIN}/health`, { method: 'GET' }), SLOW_MS);
    setReachable(ping.ok);
  } catch {
    setReachable(false);
  }
  return state.reachable;
}

/**
 * At home the NAS answers on its home-network address, so Tailscale can stay
 * off. Ask it first; anywhere else use the Tailscale address. Both are the
 * same server: on a switch the sign-in cookie is carried to the new address.
 */
export function chooseServer() {
  if (choosing) return choosing;
  choosing = (async () => {
    const before = serverOrigin();
    let home = homeOrigin();
    let place = 'away';
    if (home && !(await localNetworkAllowed())) home = '';
    if (home) {
      try {
        const ping = await withTimeout(originalFetch(`${home}/health`, { method: 'GET' }), HOME_MS);
        if (ping.ok) place = 'home';
      } catch {
        /* not at home */
      }
    }
    setServerPlace(place);
    const after = serverOrigin();
    if (after !== before) {
      try {
        await DarServer.copyCookies({ from: before, to: after });
      } catch {
        /* then sign in once on this address */
      }
    }
    if (state.place !== serverPlace()) {
      state.place = serverPlace();
      emit();
    }
  })().finally(() => {
    choosing = null;
  });
  return choosing;
}

const ASKED_KEY = 'dar.localNetworkAsked';

// Android 17 asks once whether Dar may use the home network
async function localNetworkAllowed() {
  let answer = 'granted';
  try {
    answer = (await DarServer.localNetwork()).state;
    if (answer === 'prompt' && !localStorage.getItem(ASKED_KEY)) {
      localStorage.setItem(ASKED_KEY, '1');
      answer = (await DarServer.allowLocalNetwork()).state;
    }
  } catch {
    /* older app shell: no such permission */
  }
  if (state.localNetwork !== answer) {
    state.localNetwork = answer;
    emit();
  }
  return answer === 'granted';
}

/** The Sync page's "Allow" button. */
export async function allowLocalNetwork() {
  try {
    const { state: answer } = await DarServer.allowLocalNetwork();
    state.localNetwork = answer;
  } catch {
    /* ignore */
  }
  emit();
  if (state.localNetwork === 'denied') {
    // Android won't ask again: Dar's settings, Permissions, Nearby devices
    await DarServer.openAppSettings().catch(() => {});
    return state.localNetwork;
  }
  await chooseServer();
  if (!state.reachable) await probeServer();
  return state.localNetwork;
}

function scheduleSync(delay) {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => syncNow(), delay);
}

// ---------- The Sync page ----------

export async function queuedChanges() {
  return (await queue.all()).sort((a, b) => a.id - b.id);
}

/** Keep mine: send it anyway. Keep theirs: drop it. Retry: try again. */
export async function resolveChange(id, choice) {
  const item = (await queue.all()).find(i => i.id === id);
  if (!item) return;
  if (choice === 'theirs' || choice === 'discard') {
    await queue.remove(id);
  } else if (choice === 'mine') {
    if (item.reason === 'gone' && item.method !== 'DELETE') {
      // deleted on the server: add it back as a new record
      const { collection, patientId } = parse(item.url);
      const back = `${KEY_ORIGIN}${collection}/${patientId ? `?patient_id=${patientId}` : ''}`;
      const data = bodyObject(item.body);
      delete data.id;
      await queue.put({ ...item, method: 'POST', url: back, body: JSON.stringify(data), state: 'waiting', force: true });
    } else {
      await queue.put({ ...item, state: 'waiting', force: true });
    }
  } else if (choice === 'retry') {
    await queue.put({ ...item, state: 'waiting', error: null });
  }
  await refreshCounts();
  if (choice !== 'theirs' && choice !== 'discard') syncNow();
}

/** Sign-out: forget saved answers (changes still waiting are kept). */
export async function forgetSaved() {
  await responses.clear();
}

// ---------- Start ----------

export async function installOffline() {
  if (started || !isNativeApp() || typeof window.fetch !== 'function') return;
  started = true;
  originalFetch = window.fetch.bind(window);

  window.fetch = async (input, init = {}) => {
    const rawUrl = typeof input === 'string' || input instanceof URL ? String(input) : input?.url;
    const url = rawUrl ? toServer(rawUrl) : null;
    if (!url) return originalFetch(input, init);
    if (choosing) await choosing; // home or away is being worked out
    if (typeof input !== 'string' && !(input instanceof URL)) {
      return originalFetch(new Request(real(url), input), init);
    }
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'GET') return handleGet(url, init);
    if (new URL(url).pathname.includes('/auth/logout')) {
      forgetSaved();
      const answer = await handleChange(method, url, init);
      // the sign-in was carried to both addresses: end it on both
      await DarServer.clearCookies({
        urls: [homeOrigin(), awayOrigin()].filter(Boolean),
      }).catch(() => {});
      return answer;
    }
    return handleChange(method, url, init);
  };

  // XMLHttpRequest is used for uploads with progress: send those to the server too
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function patchedOpen(method, url, ...rest) {
    const target = toServer(url);
    return open.call(this, method, target ? real(target) : url, ...rest);
  };

  // saved by an older version under the server's own address
  for (const key of await responses.keys()) {
    const neutral = toServer(key);
    if (neutral && neutral !== key) {
      await responses.put(neutral, await responses.get(key));
      await responses.remove(key);
    }
  }
  for (const item of await queue.all()) {
    const neutral = toServer(item.url);
    if (neutral && neutral !== item.url) await queue.put({ ...item, url: neutral });
  }
  chooseServer();

  try {
    const status = await Network.getStatus();
    state.network = status.connected;
    if (!status.connected) probeServer();
    Network.addListener('networkStatusChange', s => {
      const changed = state.network !== s.connected;
      state.network = s.connected;
      if (!changed) return;
      emit();
      // a new network may be home or not; "no internet" can still reach the
      // NAS on the home network, so ask rather than assume
      chooseServer().then(() => (s.connected ? scheduleSync(500) : probeServer()));
    });
  } catch {
    /* assume online */
  }
  App.addListener('resume', () => chooseServer().then(() => scheduleSync(500)));
  // drop anything queued by an older version that should never have been
  for (const item of await queue.all()) {
    if (shouldNeverQueue(item.url)) await queue.remove(item.id);
  }
  await refreshCounts();
  scheduleSync(2000);
}
