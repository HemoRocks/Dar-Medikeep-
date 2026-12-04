/**
 * FAMILY: phone bottom tab bar (Dar spec: "phone bottom tab bar, surface,
 * top hairline, active tab accent").
 *
 * Shows only on phone widths (see dar.css) and only when signed in. "More"
 * opens upstream's existing navigation drawer, so every page stays reachable
 * without changing upstream navigation code.
 */
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  IconCalendar,
  IconDots,
  IconHome,
  IconPill,
  IconStethoscope,
} from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import { ENTITY_TYPES } from '../utils/entityRelationships';
import { buildEntityUrl } from '../utils/entityNavigation';

const TABS = [
  { id: 'home', path: '/dashboard', icon: IconHome, labelKey: 'nav.home' },
  {
    id: 'medicines',
    path: buildEntityUrl(ENTITY_TYPES.MEDICATION),
    icon: IconPill,
    labelKey: 'nav.medicines',
  },
  {
    id: 'calendar',
    path: '/calendar',
    icon: IconCalendar,
    labelKey: 'nav.calendar',
  },
  {
    id: 'doctors',
    path: buildEntityUrl(ENTITY_TYPES.PRACTITIONER),
    icon: IconStethoscope,
    labelKey: 'nav.doctors',
  },
];

const HIDDEN_ON = ['/login', '/user-creation', '/change-password', '/auth/'];

function openMoreMenu() {
  const toggle = document.querySelector('.header-mobile-nav-toggle');
  if (toggle) toggle.click();
}

export default function BottomTabBar() {
  const { t } = useTranslation('family');
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const visible =
    isAuthenticated &&
    !HIDDEN_ON.some(prefix => location.pathname.startsWith(prefix));

  useEffect(() => {
    document.body.classList.toggle('dar-has-tabbar', visible);
    return () => document.body.classList.remove('dar-has-tabbar');
  }, [visible]);

  if (!visible) return null;

  return (
    <nav className="dar-tabbar" aria-label={t('nav.tabBar')}>
      {TABS.map(({ id, path, icon: Icon, labelKey }) => {
        const active =
          location.pathname === path ||
          location.pathname.startsWith(`${path}/`);
        return (
          <button
            key={id}
            type="button"
            className="dar-tab"
            data-active={active || undefined}
            aria-current={active ? 'page' : undefined}
            onClick={() => navigate(path)}
          >
            <Icon size={26} stroke={1.6} aria-hidden="true" />
            <span>{t(labelKey)}</span>
          </button>
        );
      })}
      <button type="button" className="dar-tab" onClick={openMoreMenu}>
        <IconDots size={26} stroke={1.6} aria-hidden="true" />
        <span>{t('nav.more')}</span>
      </button>
    </nav>
  );
}
