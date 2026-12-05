/**
 * FAMILY: phone bottom tab bar, a floating bar (Dar board "Phone nav"):
 * frosted surface, 28px corners, each tab an icon in a pill with its label
 * always shown under it; the active tab's pill is filled.
 *
 * Shows only on phone widths (see dar.css) and only when signed in. "More"
 * opens upstream's existing navigation drawer, so every page stays reachable
 * without changing upstream navigation code. It steps aside while the
 * on-screen keyboard is open.
 */
import { useEffect, useState } from 'react';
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

// The on-screen keyboard shrinks the visual viewport; more than this and we
// treat the keyboard as open.
const KEYBOARD_MIN_HEIGHT = 150;

function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const update = () =>
      setOpen(window.innerHeight - vv.height > KEYBOARD_MIN_HEIGHT);
    vv.addEventListener('resize', update);
    update();
    return () => vv.removeEventListener('resize', update);
  }, []);
  return open;
}

function openMoreMenu() {
  const toggle = document.querySelector('.header-mobile-nav-toggle');
  if (toggle) toggle.click();
}

export default function BottomTabBar() {
  const { t } = useTranslation('family');
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const keyboardOpen = useKeyboardOpen();

  const visible =
    isAuthenticated &&
    !HIDDEN_ON.some(prefix => location.pathname.startsWith(prefix));

  useEffect(() => {
    document.body.classList.toggle('dar-has-tabbar', visible);
    return () => document.body.classList.remove('dar-has-tabbar');
  }, [visible]);

  if (!visible) return null;

  return (
    <nav
      className="dar-tabbar"
      aria-label={t('nav.tabBar')}
      data-keyboard-open={keyboardOpen || undefined}
    >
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
            <span className="dar-tab-pill" aria-hidden="true">
              <Icon size={24} stroke={1.7} />
            </span>
            <span className="dar-tab-label">{t(labelKey)}</span>
          </button>
        );
      })}
      <button type="button" className="dar-tab" onClick={openMoreMenu}>
        <span className="dar-tab-pill" aria-hidden="true">
          <IconDots size={24} stroke={1.7} />
        </span>
        <span className="dar-tab-label">{t('nav.more')}</span>
      </button>
    </nav>
  );
}
