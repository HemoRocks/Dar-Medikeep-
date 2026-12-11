/**
 * FAMILY: desktop left sidebar (Dar design board "Dashboard"), replacing
 * upstream's top bar of dropdown menus on laptop and desktop widths.
 *
 * 272px, full height: the Dar wordmark, the four everyday places (same as
 * the phone tab bar), then every other page grouped as in upstream's
 * navigation config, each group folding open, and account controls at the
 * foot. The active page has the accent-soft fill. Upstream's navigation
 * config stays the single list of pages, so new upstream pages still show.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  IconActivity,
  IconAdjustments,
  IconAlertTriangle,
  IconBuildingHospital,
  IconCalendar,
  IconCalendarEvent,
  IconChevronDown,
  IconClipboardHeart,
  IconDatabase,
  IconDeviceDesktopAnalytics,
  IconDownload,
  IconDroplet,
  IconFileText,
  IconFirstAidKit,
  IconFlask,
  IconHeartbeat,
  IconHome,
  IconLogout,
  IconMedicalCross,
  IconMoodSick,
  IconPhone,
  IconPill,
  IconPoint,
  IconRefresh,
  IconReportMedical,
  IconScan,
  IconSettings,
  IconShieldCheck,
  IconStethoscope,
  IconTags,
  IconUser,
  IconUsers,
  IconVaccine,
  IconBandage,
  IconBuildingStore,
  IconArchive,
} from '@tabler/icons-react';
import { getNavigationSections } from '../config/navigation.config';
import { ENTITY_TYPES } from '../utils/entityRelationships';
import { buildEntityUrl } from '../utils/entityNavigation';
import LanguageSwitcher from '../components/shared/LanguageSwitcher';
import ThemeToggle from '../components/ui/ThemeToggle';
import AppName from './AppName';
import { SidebarSwitcher } from './WhoseRecords';

const ICONS = {
  'patient-info': IconUser,
  medications: IconPill,
  'lab-results': IconFlask,
  conditions: IconClipboardHeart,
  allergies: IconAlertTriangle,
  vitals: IconHeartbeat,
  symptoms: IconMoodSick,
  injuries: IconBandage,
  treatments: IconFirstAidKit,
  procedures: IconMedicalCross,
  'imaging-studies': IconScan,
  immunizations: IconVaccine,
  'blood-donations': IconDroplet,
  calendar: IconCalendar,
  activity: IconActivity,
  visits: IconCalendarEvent,
  'family-history': IconUsers,
  practitioners: IconStethoscope,
  pharmacies: IconBuildingStore,
  insurance: IconShieldCheck,
  'medical-equipment': IconDeviceDesktopAnalytics,
  'emergency-contacts': IconPhone,
  'tag-management': IconTags,
  'doctor-visit': IconReportMedical,
  'custom-reports': IconFileText,
  export: IconDownload,
  settings: IconSettings,
  sync: IconRefresh,
  'admin-dashboard': IconAdjustments,
  'data-models': IconDatabase,
  backup: IconArchive,
  'system-health': IconBuildingHospital,
};

const PINNED = [
  {
    id: 'home',
    path: '/dashboard',
    icon: IconHome,
    labelKey: 'family:nav.home',
  },
  {
    id: 'medications',
    path: buildEntityUrl(ENTITY_TYPES.MEDICATION),
    icon: IconPill,
    labelKey: 'family:nav.medicines',
  },
  {
    id: 'calendar',
    path: '/calendar',
    icon: IconCalendar,
    labelKey: 'family:nav.calendar',
  },
  {
    id: 'practitioners',
    path: buildEntityUrl(ENTITY_TYPES.PRACTITIONER),
    icon: IconStethoscope,
    labelKey: 'family:nav.doctors',
  },
];

export function isActivePath(path, pathname) {
  if (path === '/dashboard')
    return pathname === '/dashboard' || pathname === '/';
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** Upstream sections minus the pinned pages and the settings item (foot). */
export function sidebarSections(isAdmin) {
  const pinned = new Set(PINNED.map(p => p.id));
  return Object.entries(getNavigationSections('desktop', isAdmin))
    .map(([key, section]) => ({
      key,
      section,
      items: section.items.filter(
        i => !pinned.has(i.id) && i.id !== 'settings'
      ),
    }))
    .filter(g => g.items.length > 0);
}

function NavItem({ to, Icon, label, active, onGo }) {
  return (
    <a
      href={to}
      className={`dar-side-item${active ? ' is-active' : ''}`}
      aria-current={active ? 'page' : undefined}
      onClick={e => {
        e.preventDefault();
        onGo(to);
      }}
    >
      <Icon size={22} stroke={1.6} aria-hidden="true" />
      <span>{label}</span>
    </a>
  );
}

export default function DarSidebar({ isAdmin, onLogout }) {
  const { t } = useTranslation(['navigation', 'shared', 'family']);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const groups = useMemo(() => sidebarSections(isAdmin), [isAdmin]);

  const activeGroup = groups.find(g =>
    g.items.some(i => isActivePath(i.path, pathname))
  )?.key;
  const [open, setOpen] = useState(
    () => new Set(activeGroup ? [activeGroup] : [])
  );

  useEffect(() => {
    if (activeGroup) setOpen(prev => new Set(prev).add(activeGroup));
  }, [activeGroup]);

  // The page content makes room for the sidebar while it is shown.
  useEffect(() => {
    document.documentElement.classList.add('dar-has-sidebar');
    return () => document.documentElement.classList.remove('dar-has-sidebar');
  }, []);

  const toggle = key =>
    setOpen(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <aside
      className="dar-sidebar"
      aria-label={t('family:nav.tabBar', 'Main sections')}
    >
      <a
        href="/dashboard"
        className="dar-side-brand"
        onClick={e => {
          e.preventDefault();
          navigate('/dashboard');
        }}
      >
        <span className="dar-side-mark" aria-hidden="true" />
        <span className="dar-side-word">
          <AppName />
        </span>
      </a>

      <SidebarSwitcher />

      <nav className="dar-side-nav">
        {PINNED.map(p => (
          <NavItem
            key={p.id}
            to={p.path}
            Icon={p.icon}
            label={t(p.labelKey)}
            active={isActivePath(p.path, pathname)}
            onGo={navigate}
          />
        ))}

        {groups.map(({ key, section, items }) => {
          const isOpen = open.has(key);
          const id = `dar-side-group-${key}`;
          return (
            <div key={key} className="dar-side-group">
              <button
                type="button"
                className="dar-side-group-head"
                aria-expanded={isOpen}
                aria-controls={id}
                onClick={() => toggle(key)}
              >
                <span>
                  {t(section.titleKey, section.title || section.titleKey)}
                </span>
                <IconChevronDown size={18} stroke={1.6} aria-hidden="true" />
              </button>
              {isOpen && (
                <div id={id} className="dar-side-group-items">
                  {items.map(item => (
                    <NavItem
                      key={item.id}
                      to={item.path}
                      Icon={ICONS[item.id] || IconPoint}
                      label={t(item.nameKey, item.name || item.nameKey)}
                      active={isActivePath(item.path, pathname)}
                      onGo={navigate}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="dar-side-foot">
        <NavItem
          to="/settings"
          Icon={IconSettings}
          label={t('shared:labels.settings', 'Settings')}
          active={isActivePath('/settings', pathname)}
          onGo={navigate}
        />
        <div className="dar-side-row">
          <LanguageSwitcher size="xs" />
          <ThemeToggle />
        </div>
        <button type="button" className="dar-side-item" onClick={onLogout}>
          <IconLogout size={22} stroke={1.6} aria-hidden="true" />
          <span>{t('menu.logout', 'Logout')}</span>
        </button>
      </div>
    </aside>
  );
}
