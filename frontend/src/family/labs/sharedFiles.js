/**
 * FAMILY: files another app shared to Dar.
 *
 * The service worker (public/service-worker.js, takeShare) keeps them in a
 * cache and opens /lab-results/import?shared=1; this hands them over once and
 * clears the cache.
 */
const SHARE_CACHE = 'dar-shared-files';

export async function takeSharedFiles() {
  if (typeof caches === 'undefined') return [];
  try {
    const cache = await caches.open(SHARE_CACHE);
    const keys = await cache.keys();
    const files = [];
    for (const key of keys) {
      const response = await cache.match(key);
      if (!response) continue;
      const blob = await response.blob();
      const name = decodeURIComponent(
        response.headers.get('X-File-Name') || 'shared-file'
      );
      files.push(new File([blob], name, { type: blob.type }));
      await cache.delete(key);
    }
    return files;
  } catch {
    return [];
  }
}
