/**
 * FAMILY: the "whose records" strip under the header of every records page.
 *
 * Records pages always show the active family member, which is easy to miss
 * after switching on the dashboard or opening someone's appointment. The
 * strip names that person and switches to another in one tap: a menu on
 * wide screens, a bottom sheet on phones (Dar design: "Whose records").
 * On the person's own records it stays plain; for anyone else it takes
 * their tint. It hides when there is nobody to switch to.
 */
import { useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Drawer, Menu } from '@mantine/core';
import {
  IconArrowsExchange,
  IconCheck,
  IconChevronDown,
} from '@tabler/icons-react';
import {
  useCacheManager,
  useCurrentPatient,
  usePatientList,
} from '../hooks/useGlobalData';
import { useViewport } from '../hooks/useViewport';
import { AppDataContext } from '../contexts/AppDataContext';
import patientApi from '../services/api/patientApi';
import { notifyError } from '../utils/notifyTranslated';

// Pages that show one person's records (not shared lists such as doctors)
const RECORD_PAGES = [
  '/medications',
  '/lab-results',
  '/immunizations',
  '/insurance',
  '/procedures',
  '/allergies',
  '/conditions',
  '/treatments',
  '/visits',
  '/vitals',
  '/injuries',
  '/blood-donations',
  '/imaging-studies',
  '/emergency-contacts',
  '/family-history',
  '/symptoms',
  '/medical-equipment',
  '/activity',
];

export function isRecordsPage(pathname = '') {
  return RECORD_PAGES.some(p => pathname === p || pathname.startsWith(`${p}/`));
}

/** One of four member tints, steady for each person. */
export function memberTint(patient) {
  const n = Number(patient?.id) || 0;
  return `var(--dar-member-${(n % 4) + 1})`;
}

const initialOf = p => (p?.first_name || p?.last_name || '?').trim().charAt(0);

const camel = s =>
  String(s || '').replace(/_([a-z])/g, (_, c) => c.toUpperCase());

function useRelation() {
  const { t } = useTranslation(['family', 'common']);
  return p => {
    if (p?.is_self_record) return t('family:whose.you');
    if (!p?.relationship_to_self) return '';
    const key = camel(p.relationship_to_self);
    return t(`common:patients.form.relationship.options.${key}`, {
      defaultValue: key,
    });
  };
}

function Person({ patient, relation, active }) {
  return (
    <>
      <span
        className="dar-whose-avatar"
        style={{ background: memberTint(patient) }}
        aria-hidden="true"
      >
        {initialOf(patient)}
      </span>
      <span className="dar-whose-text">
        <span className="dar-whose-name">{patient.first_name}</span>
        {relation && <span className="dar-whose-sub">{relation}</span>}
      </span>
      {active && (
        <IconCheck
          size={22}
          stroke={2}
          className="dar-whose-check"
          aria-hidden="true"
        />
      )}
    </>
  );
}

function Strip() {
  const { t } = useTranslation('family');
  const relationOf = useRelation();
  const { isMobile } = useViewport();
  const { patient } = useCurrentPatient();
  const { patientList } = usePatientList();
  const { setCurrentPatient, invalidateAll, refreshPatient } =
    useCacheManager();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!patient || patientList.length < 2) return null;

  const others = !patient.is_self_record;
  const relation = relationOf(patient);
  const name = [patient.first_name, relation].filter(Boolean).join(' · ');

  const choose = async person => {
    setOpen(false);
    if (!person || person.id === patient.id) return;
    setBusy(true);
    try {
      const switched = await patientApi.switchActivePatient(person.id);
      setCurrentPatient(switched);
      invalidateAll();
      refreshPatient();
    } catch {
      notifyError('family:whose.failed');
    } finally {
      setBusy(false);
    }
  };

  const strip = (
    <button
      type="button"
      className={`dar-whose ${others ? 'is-other' : ''}`}
      style={others ? { background: memberTint(patient) } : undefined}
      aria-label={t('whose.aria', { name: patient.first_name })}
      aria-haspopup={isMobile ? 'dialog' : 'menu'}
      aria-expanded={open}
      disabled={busy}
      onClick={isMobile ? () => setOpen(true) : undefined}
    >
      <span
        className="dar-whose-avatar"
        style={others ? undefined : { background: memberTint(patient) }}
        aria-hidden="true"
      >
        {initialOf(patient)}
      </span>
      <span className="dar-whose-text">
        <span className="dar-whose-sub">{t('whose.showing')}</span>
        <span className="dar-whose-name">{name}</span>
      </span>
      <span className="dar-whose-switch" aria-hidden="true">
        <IconArrowsExchange size={20} stroke={1.8} />
        {t('whose.switch')}
      </span>
    </button>
  );

  const items = patientList.map(p => ({ p, relation: relationOf(p) }));

  if (isMobile) {
    return (
      <div className="dar-whose-wrap">
        {strip}
        <Drawer
          opened={open}
          onClose={() => setOpen(false)}
          position="bottom"
          size="auto"
          title={t('whose.title')}
          classNames={{ content: 'dar-whose-sheet' }}
        >
          <div className="dar-whose-list">
            {items.map(({ p, relation: r }) => (
              <button
                key={p.id}
                type="button"
                className={`dar-whose-item ${p.id === patient.id ? 'is-on' : ''}`}
                style={{ background: memberTint(p) }}
                aria-current={p.id === patient.id ? 'true' : undefined}
                onClick={() => choose(p)}
              >
                <Person patient={p} relation={r} active={p.id === patient.id} />
              </button>
            ))}
          </div>
        </Drawer>
      </div>
    );
  }

  return (
    <div className="dar-whose-wrap">
      <Menu
        opened={open}
        onChange={setOpen}
        position="bottom-end"
        width={340}
        offset={8}
        withinPortal
      >
        <Menu.Target>{strip}</Menu.Target>
        <Menu.Dropdown className="dar-whose-menu">
          {items.map(({ p, relation: r }) => (
            <Menu.Item
              key={p.id}
              className={p.id === patient.id ? 'is-on' : ''}
              onClick={() => choose(p)}
            >
              <span className="dar-whose-row">
                <Person patient={p} relation={r} active={p.id === patient.id} />
              </span>
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}

/**
 * Desktop sidebar switcher (board "Dashboard"): the person's tint, a round
 * glass initial, "Viewing" + name, and a menu of the family to switch to.
 */
function SidebarPicker() {
  const { t } = useTranslation('family');
  const relationOf = useRelation();
  const { patient } = useCurrentPatient();
  const { patientList } = usePatientList();
  const { setCurrentPatient, invalidateAll, refreshPatient } =
    useCacheManager();
  const [busy, setBusy] = useState(false);

  if (!patient) return null;

  const choose = async person => {
    if (!person || person.id === patient.id) return;
    setBusy(true);
    try {
      const switched = await patientApi.switchActivePatient(person.id);
      setCurrentPatient(switched);
      invalidateAll();
      refreshPatient();
    } catch {
      notifyError('family:whose.failed');
    } finally {
      setBusy(false);
    }
  };

  const canSwitch = patientList.length > 1;
  const face = (
    <>
      <span className="dar-side-who-initial" aria-hidden="true">
        {initialOf(patient)}
      </span>
      <span className="dar-side-who-text">
        <span className="dar-side-who-sub">{t('whose.viewing')}</span>
        <span className="dar-side-who-name">{patient.first_name}</span>
      </span>
      {canSwitch && (
        <IconChevronDown size={20} stroke={1.6} aria-hidden="true" />
      )}
    </>
  );

  if (!canSwitch) {
    return (
      <div className="dar-side-who" style={{ background: memberTint(patient) }}>
        {face}
      </div>
    );
  }

  return (
    <Menu position="bottom-start" width={300} offset={8} withinPortal>
      <Menu.Target>
        <button
          type="button"
          className="dar-side-who"
          style={{ background: memberTint(patient) }}
          aria-label={t('whose.aria', { name: patient.first_name })}
          disabled={busy}
        >
          {face}
        </button>
      </Menu.Target>
      <Menu.Dropdown className="dar-whose-menu">
        {patientList.map(p => (
          <Menu.Item
            key={p.id}
            className={p.id === patient.id ? 'is-on' : ''}
            onClick={() => choose(p)}
          >
            <span className="dar-whose-row">
              <Person
                patient={p}
                relation={relationOf(p)}
                active={p.id === patient.id}
              />
            </span>
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

export function SidebarSwitcher() {
  return useContext(AppDataContext) ? <SidebarPicker /> : null;
}

/** Renders nothing outside the app's data provider (for example in tests). */
export default function WhoseRecords() {
  return useContext(AppDataContext) ? <Strip /> : null;
}
