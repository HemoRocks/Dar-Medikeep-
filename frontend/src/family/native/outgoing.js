/**
 * FAMILY: hand a file the web app made (the doctor visit PDF) to Android.
 *
 * The app's WebView ignores blob downloads, so in the app the file goes to
 * DarSharePlugin.kt: save() puts it in Downloads, send() opens the share
 * sheet. In a browser, nothing here is used.
 */
import { registerPlugin } from '@capacitor/core';

const DarShare = registerPlugin('DarShare');

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function payload(blob, name, title) {
  return { data: await blobToBase64(blob), name, type: blob.type || 'application/pdf', title };
}

/** Saves into Downloads. Resolves { saved, where: 'downloads' | 'app' }. */
export async function saveFile(blob, name) {
  return DarShare.save(await payload(blob, name));
}

/** Opens Android's share sheet for the file. */
export async function sendFile(blob, name, title) {
  return DarShare.send(await payload(blob, name, title));
}
