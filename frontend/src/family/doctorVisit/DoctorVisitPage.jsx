/**
 * FAMILY: Doctor visit summary PDF (/reports/doctor-visit). Design: Dar
 * canvas, "Doctor visit PDF".
 *
 * One tap makes a PDF of what a doctor usually asks for: medicines taken now,
 * allergies, ongoing conditions, recent lab results and charts of readings.
 * Reads GET /family/doctor-visit/summary for the counts and posts
 * /family/doctor-visit/report for the PDF. Both use the active member.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  IconActivityHeartbeat,
  IconAlertTriangle,
  IconDownload,
  IconFlask,
  IconPill,
  IconShare,
  IconStethoscope,
} from '@tabler/icons-react';
import { PageHeader } from '../../components';
import { useCurrentPatient } from '../../hooks/useGlobalData';
import { apiService } from '../../services/api';
import logger from '../../services/logger';
import { isNativeApp } from '../native/platform';
import { saveFile, sendFile } from '../native/outgoing';
import './doctorVisit.css';

export const PERIODS = [3, 6, 12];
export const SECTIONS = [
  { key: 'medications', tone: 'sky', Icon: IconPill },
  { key: 'allergies', tone: 'rose', Icon: IconAlertTriangle },
  { key: 'conditions', tone: 'sand', Icon: IconStethoscope },
  { key: 'vitals', tone: 'sage', Icon: IconActivityHeartbeat },
  { key: 'lab_results', tone: 'lil', Icon: IconFlask },
];

const memberName = p => [p?.first_name, p?.last_name].filter(Boolean).join(' ');

export function sectionDetail(t, key, counts) {
  if (!counts) return '';
  if (key === 'vitals') {
    const list = counts.vitals || [];
    if (!list.length) return t('family:doctorVisit.none');
    const names = list.map(v => t(`family:doctorVisit.vital.${v}`)).join(', ');
    return t('family:doctorVisit.vitalsCharts', {
      list: names.charAt(0).toUpperCase() + names.slice(1),
    });
  }
  const count = counts[key] || 0;
  return count ? t(`family:doctorVisit.${key}N`, { count }) : t('family:doctorVisit.none');
}

function hasData(key, counts) {
  if (!counts) return false;
  return key === 'vitals' ? (counts.vitals || []).length > 0 : counts[key] > 0;
}

export default function DoctorVisitPage() {
  const { t } = useTranslation(['family']);
  const { patient } = useCurrentPatient();
  const [months, setMonths] = useState(6);
  const [counts, setCounts] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [picked, setPicked] = useState(() => new Set(SECTIONS.map(s => s.key)));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [file, setFile] = useState(null);

  useEffect(() => {
    if (!patient?.id) return undefined;
    const controller = new AbortController();
    setLoadError(false);
    apiService
      .get(`/family/doctor-visit/summary?months=${months}`, { signal: controller.signal })
      .then(r => setCounts(r.counts))
      .catch(err => {
        if (err?.name === 'AbortError') return;
        logger.error('family_doctor_visit_summary_failed', {
          message: 'Could not load doctor visit counts',
          status: err?.status,
          component: 'DoctorVisitPage',
        });
        setLoadError(true);
      });
    return () => controller.abort();
  }, [patient?.id, months]);

  const toggle = key =>
    setPicked(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const native = isNativeApp();
  const canShare =
    !!file &&
    (native ||
      (typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })));

  const make = async () => {
    setMessage(null);
    setFile(null);
    if (!picked.size) {
      setMessage({ tone: 'alert', text: t('family:doctorVisit.pickOne') });
      return;
    }
    setBusy(true);
    try {
      const blob = await apiService.request(
        'POST',
        '/family/doctor-visit/report',
        { months, include: [...picked], title: t('family:doctorVisit.pdfTitle') },
        { responseType: 'blob' }
      );
      if (!(blob instanceof Blob) || blob.size === 0) {
        setMessage({ tone: 'alert', text: t('family:doctorVisit.empty') });
        return;
      }
      const day = new Date().toISOString().slice(0, 10);
      const who = memberName(patient).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
      const name = `doctor-visit-${who ? `${who}-` : ''}${day}.pdf`;
      if (typeof File === 'function') setFile(new File([blob], name, { type: 'application/pdf' }));
      if (native) {
        // the app's WebView ignores blob downloads: Android saves it into Downloads
        const res = await saveFile(blob, name);
        const key = res?.where === 'app' ? 'savedApp' : 'savedDownloads';
        setMessage({ tone: 'ok', text: t(`family:doctorVisit.${key}`, { file: name }) });
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setMessage({ tone: 'ok', text: t('family:doctorVisit.saved', { file: name }) });
    } catch (err) {
      logger.error('family_doctor_visit_report_failed', {
        message: 'Could not make doctor visit PDF',
        status: err?.status,
        component: 'DoctorVisitPage',
      });
      setMessage({ tone: 'alert', text: t('family:doctorVisit.failed') });
    } finally {
      setBusy(false);
    }
  };

  const share = () => {
    const title = t('family:doctorVisit.pdfTitle');
    const done = native ? sendFile(file, file.name, title) : navigator.share({ files: [file], title });
    // closing the share sheet rejects too; only a real failure is worth a word
    return done.catch(err => {
      if (err?.name === 'AbortError') return;
      if (native) setMessage({ tone: 'alert', text: t('family:doctorVisit.shareFailed') });
    });
  };

  return (
    <div className="dar-dv">
      <PageHeader title={t('family:doctorVisit.short')} icon="🩺" />
      <header>
        <div className="dar-dv-sub">
          {patient ? t('family:doctorVisit.kicker', { name: memberName(patient) }) : t('family:doctorVisit.kickerNone')}
        </div>
        <h1 className="dar-dv-title">{t('family:doctorVisit.title')}</h1>
        <p className="dar-dv-sub">{t('family:doctorVisit.intro')}</p>
      </header>

      <p className="dar-dv-label" id="dar-dv-period">
        {t('family:doctorVisit.period')}
      </p>
      <div className="dar-dv-seg" role="group" aria-labelledby="dar-dv-period">
        {PERIODS.map(m => (
          <button key={m} type="button" aria-pressed={months === m} onClick={() => setMonths(m)}>
            {m === 12 ? t('family:doctorVisit.year') : t('family:doctorVisit.months', { count: m })}
          </button>
        ))}
      </div>

      <p className="dar-dv-label">{t('family:doctorVisit.what')}</p>
      {loadError && (
        <p className="dar-dv-msg" data-tone="alert" role="alert">
          {t('family:doctorVisit.loadFailed')}
        </p>
      )}
      <div className="dar-dv-card">
        {SECTIONS.map(({ key, tone, Icon }) => {
          const empty = counts && !hasData(key, counts);
          return (
            <label key={key} className="dar-dv-row" data-empty={empty || undefined}>
              <span className="dar-dv-icon" data-tone={tone}>
                <Icon size={22} stroke={1.6} aria-hidden="true" />
              </span>
              <span className="dar-dv-grow">
                <span className="dar-dv-strong">{t(`family:doctorVisit.${key}`)}</span>
                <span className="dar-dv-sub">{counts ? sectionDetail(t, key, counts) : '…'}</span>
              </span>
              <input type="checkbox" checked={picked.has(key)} onChange={() => toggle(key)} />
            </label>
          );
        })}
      </div>

      <button type="button" className="dar-dv-btn" onClick={make} disabled={busy || !patient} aria-busy={busy}>
        <IconDownload size={22} stroke={1.6} aria-hidden="true" />
        {busy ? t('family:doctorVisit.making') : t('family:doctorVisit.make')}
      </button>
      {canShare && (
        <button type="button" className="dar-dv-btn" data-variant="secondary" onClick={share}>
          <IconShare size={22} stroke={1.6} aria-hidden="true" />
          {t('family:doctorVisit.share')}
        </button>
      )}
      {message ? (
        <p className="dar-dv-msg" data-tone={message.tone} role="status">
          {message.text}
        </p>
      ) : (
        <p className="dar-dv-sub dar-dv-center">{t('family:doctorVisit.note')}</p>
      )}
    </div>
  );
}
