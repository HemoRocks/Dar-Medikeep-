/**
 * FAMILY: a small IndexedDB store for the Android app's offline data.
 *
 * - responses: the last answer to each GET /api/... (key: the full URL)
 * - queue: changes made offline, sent in order when the server is back
 */
const DB_NAME = 'dar-offline';
const VERSION = 1;
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('responses')) db.createObjectStore('responses');
        if (!db.objectStoreNames.contains('queue')) {
          db.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function run(storeName, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const responses = {
  get: key => run('responses', 'readonly', s => s.get(key)),
  put: (key, value) => run('responses', 'readwrite', s => s.put(value, key)),
  all: () => run('responses', 'readonly', s => s.getAll()),
  keys: () => run('responses', 'readonly', s => s.getAllKeys()),
  remove: key => run('responses', 'readwrite', s => s.delete(key)),
  clear: () => run('responses', 'readwrite', s => s.clear()),
};

export const queue = {
  all: () => run('queue', 'readonly', s => s.getAll()),
  add: item => run('queue', 'readwrite', s => s.add(item)),
  put: item => run('queue', 'readwrite', s => s.put(item)),
  remove: id => run('queue', 'readwrite', s => s.delete(id)),
};
