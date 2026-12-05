/**
 * FAMILY: "Tell us about you", asked once after sign-in while the person's
 * own record still holds the placeholders that registration fills in
 * (a birth date 25 years back, sex "OTHER", "Please update your address").
 * Age and sex set the normal ranges for readings and lab results, so a
 * wrong birth date quietly gives wrong ranges.
 *
 * A bottom sheet on phones and a dialog on wide screens (Dar design:
 * "About you"). "Later" asks again after a week.
 */
import { useContext, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Drawer, Modal, TextInput } from '@mantine/core';
import { useAuth } from '../contexts/AuthContext';
import { AppDataContext } from '../contexts/AppDataContext';
import { useCacheManager, usePatientList } from '../hooks/useGlobalData';
import { useViewport } from '../hooks/useViewport';
import patientApi from '../services/api/patientApi';
import { DateInput } from '../components/adapters/DateInput';
import { notifyError } from '../utils/notifyTranslated';

const PLACEHOLDER_DATE = '1990-01-01';
const PLACEHOLDER_ADDRESS = 'Please update your address';
const LATER_DAYS = 7;

/** The date picker may give a Date or a string: send YYYY-MM-DD. */
export function isoDay(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

const laterKey = userId => `dar.aboutYou.later.${userId}`;

/** True while the record still carries registration's placeholders. */
export function needsDetails(patient) {
  if (!patient) return false;
  return (
    patient.gender === 'OTHER' ||
    !patient.gender ||
    !patient.birth_date ||
    patient.birth_date === PLACEHOLDER_DATE ||
    String(patient.address || '').startsWith(PLACEHOLDER_ADDRESS)
  );
}

function askedRecently(userId) {
  try {
    const at = Number(localStorage.getItem(laterKey(userId)));
    return at && Date.now() - at < LATER_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

function AboutYouForm({ patient, onDone, onLater }) {
  const { t } = useTranslation('family');
  const [first, setFirst] = useState(patient.first_name || '');
  const [last, setLast] = useState(patient.last_name || '');
  // Registration's guess is not a birth date: start empty
  const [birth, setBirth] = useState(null);
  const [sex, setSex] = useState(
    patient.gender === 'F' || patient.gender === 'M' ? patient.gender : null
  );
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  const ready = first.trim() && birth && sex;

  const save = async e => {
    e.preventDefault();
    setTried(true);
    if (!ready) return;
    setBusy(true);
    try {
      const data = {
        first_name: first.trim(),
        last_name: last.trim() || patient.last_name,
        birth_date: isoDay(birth),
        gender: sex,
      };
      if (String(patient.address || '').startsWith(PLACEHOLDER_ADDRESS)) {
        data.address = '';
      }
      await patientApi.updatePatient(patient.id, data);
      onDone();
    } catch {
      notifyError('family:aboutYou.failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="dar-about" onSubmit={save} noValidate>
      <p className="dar-about-sub">{t('aboutYou.sub')}</p>
      <div className="dar-about-names">
        <TextInput
          label={t('aboutYou.first')}
          value={first}
          onChange={e => setFirst(e.currentTarget.value)}
          error={tried && !first.trim() ? t('aboutYou.needed') : null}
          autoComplete="given-name"
        />
        <TextInput
          label={t('aboutYou.last')}
          value={last}
          onChange={e => setLast(e.currentTarget.value)}
          autoComplete="family-name"
        />
      </div>
      <DateInput
        label={t('aboutYou.birth')}
        value={birth}
        onChange={setBirth}
        maxDate={new Date()}
        error={tried && !birth ? t('aboutYou.needed') : null}
        popoverProps={{ withinPortal: true, zIndex: 3000 }}
      />
      <div className="dar-about-field">
        <span className="dar-about-label" id="dar-about-sex">
          {t('aboutYou.sex')}
        </span>
        <div
          className="dar-about-seg"
          role="radiogroup"
          aria-labelledby="dar-about-sex"
        >
          {[
            ['F', t('aboutYou.female')],
            ['M', t('aboutYou.male')],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={sex === value}
              className={sex === value ? 'is-on' : ''}
              onClick={() => setSex(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {tried && !sex && (
          <span className="dar-about-error">{t('aboutYou.needed')}</span>
        )}
      </div>
      <button type="submit" className="dar-about-save" disabled={busy}>
        {t('aboutYou.save')}
      </button>
      <button type="button" className="dar-about-later" onClick={onLater}>
        {t('aboutYou.later')}
      </button>
    </form>
  );
}

function Prompt() {
  const { t } = useTranslation('family');
  const { user } = useAuth();
  const { isMobile } = useViewport();
  const { patientList } = usePatientList();
  const { refreshPatient, refreshPatientList } = useCacheManager();
  const [open, setOpen] = useState(false);

  const self = useMemo(
    () =>
      patientList.find(
        p => p.is_self_record && (!user?.id || p.owner_user_id === user.id)
      ),
    [patientList, user?.id]
  );

  useEffect(() => {
    if (!user?.id || !self) return;
    if (needsDetails(self) && !askedRecently(user.id)) setOpen(true);
  }, [self, user?.id]);

  if (!self) return null;

  const later = () => {
    try {
      localStorage.setItem(laterKey(user.id), String(Date.now()));
    } catch {
      // private mode: it simply asks again next time
    }
    setOpen(false);
  };

  const done = () => {
    setOpen(false);
    refreshPatientList();
    refreshPatient();
  };

  const form = <AboutYouForm patient={self} onDone={done} onLater={later} />;

  return isMobile ? (
    <Drawer
      opened={open}
      onClose={later}
      position="bottom"
      size="auto"
      title={t('aboutYou.title')}
      classNames={{ content: 'dar-whose-sheet' }}
    >
      {form}
    </Drawer>
  ) : (
    <Modal opened={open} onClose={later} title={t('aboutYou.title')} centered>
      {form}
    </Modal>
  );
}

/** Renders nothing outside the app's data provider (for example in tests). */
export default function AboutYouPrompt() {
  return useContext(AppDataContext) ? <Prompt /> : null;
}
