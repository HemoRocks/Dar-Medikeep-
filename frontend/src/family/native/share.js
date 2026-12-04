/**
 * FAMILY: "Share to Dar" in the Android app.
 *
 * The native side (DarSharePlugin.kt) copies shared files into the app's
 * cache. They are put into the same browser cache the web share target uses
 * (labs/sharedFiles.js), and the same import page opens, so both routes end
 * on one screen.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';

const DarShare = registerPlugin('DarShare');
const SHARE_CACHE = 'dar-shared-files';

async function takeShared(navigate) {
  let result;
  try {
    result = await DarShare.take();
  } catch {
    return;
  }
  const files = result?.files || [];
  if (!result?.shared) return;
  // a file Android would not let Dar read still opens the import page, to pick it there
  const cache = await caches.open(SHARE_CACHE);
  for (const key of await cache.keys()) await cache.delete(key);
  let n = 0;
  for (const file of files) {
    try {
      const blob = await (await fetch(Capacitor.convertFileSrc(file.path))).blob();
      n += 1;
      await cache.put(
        `/shared-file/${n}`,
        new Response(blob, {
          headers: {
            'Content-Type': file.type || blob.type || 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name || `file-${n}`),
          },
        })
      );
    } catch {
      /* skip a file that can't be read */
    }
  }
  navigate('/lab-results/import?shared=1');
}

/** Call once with react-router's navigate. */
export function listenForShares(navigate) {
  if (!isNativeApp()) return () => {};
  takeShared(navigate);
  const handle = DarShare.addListener('shared', () => takeShared(navigate));
  return () => {
    Promise.resolve(handle).then(h => h?.remove?.());
  };
}
