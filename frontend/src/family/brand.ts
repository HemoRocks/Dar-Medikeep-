/**
 * FAMILY: branding for the family edition.
 *
 * The app name comes from VITE_NAME (see frontend/.env.production). Upstream
 * hard-codes "MediKeep" in many translation strings, so instead of editing
 * every locale file we rewrite the name on the fly with an i18next
 * post-processor. Strings that talk about the MediKeep open-source project
 * itself (sponsoring, release checks) keep the original name.
 */
import i18n from 'i18next';
import { env } from '../config/env';
import { installFamilyI18n } from './i18n';

export const APP_NAME = env.NAME;
export const UPSTREAM_NAME = 'MediKeep';

// Keys whose text is about the upstream project, not this installation.
const KEEP_UPSTREAM_NAME = [
  'sections.supportMediKeep',
  'sponsor.description',
  'releaseCheck',
];

const brandPostProcessor = {
  type: 'postProcessor' as const,
  name: 'familyBrand',
  process(value: unknown, key: string | string[]) {
    if (typeof value !== 'string' || APP_NAME === UPSTREAM_NAME) return value;
    if (!value.includes(UPSTREAM_NAME)) return value;
    const keys = Array.isArray(key) ? key : [key];
    if (keys.some(k => KEEP_UPSTREAM_NAME.some(part => k.includes(part)))) {
      return value;
    }
    return value.split(UPSTREAM_NAME).join(APP_NAME);
  },
};

export function installFamilyBrand() {
  installFamilyI18n();
  i18n.use(brandPostProcessor);
  const current = i18n.options.postProcess;
  const list = Array.isArray(current) ? current : current ? [current] : [];
  if (!list.includes('familyBrand')) {
    i18n.options.postProcess = [...list, 'familyBrand'];
  }

  if (APP_NAME !== UPSTREAM_NAME && typeof document !== 'undefined') {
    document.title = APP_NAME;
  }
}
