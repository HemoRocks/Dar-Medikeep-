/**
 * FAMILY: the app name in the current language ("Dar" / "دار").
 */
import { useTranslation } from 'react-i18next';
import { appNameFor } from './brand';

export default function AppName() {
  const { i18n } = useTranslation();
  return appNameFor(i18n.language);
}
