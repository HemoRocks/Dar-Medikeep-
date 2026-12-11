/**
 * FAMILY: import health records from a patient portal (idea 10).
 * Design: "Dar: Patterns and portal import" canvas, artboard "Import from a
 * patient portal (phone, EN)".
 *
 * Uses upstream's /health-records/patient/{id}/import/{preview,execute}
 * (FHIR bundles, C-CDA, MyChart zips). The fork adds lab results and vaccines
 * to what it can read (app/family/fhir_mappers.py).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Select } from '@mantine/core';
import { IconAlertTriangle, IconUpload } from '@tabler/icons-react';
import { PageHeader } from '../../components';
import { useCurrentPatient, usePatientList } from '../../hooks/useGlobalData';
import { useDateFormat } from '../../hooks/useDateFormat';
import { apiService } from '../../services/api';
import logger from '../../services/logger';
import './portalImport.css';

const ORDER = ['lab_result', 'immunization', 'condition', 'medication', 'allergy'];
const memberName = p => [p?.first_name, p?.last_name].filter(Boolean).join(' ') || `#${p?.id}`;
const FORMAT_NAMES = { fhir_bundle: 'FHIR', ccda: 'C-CDA' };
const base = id => `/health-records/patient/${id}/import`;

/** New plus changed rows in a section: what an import would write. */
export const toWrite = c => (c?.new || 0) + (c?.changed || 0) - (c?.edited || 0);

export default function PortalImport() {
  const { t } = useTranslation(['family']);
  const navigate = useNavigate();
  const { formatDate } = useDateFormat();
  const { patient: currentPatient } = useCurrentPatient();
  const { patientList } = usePatientList();
  const members = useMemo(() => {
    const list = [...(patientList || [])];
    if (currentPatient && !list.some(p => p.id === currentPatient.id)) list.unshift(currentPatient);
    return list;
  }, [patientList, currentPatient]);
  const [memberId, setMemberId] = useState(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const input = useRef(null);

  useEffect(() => {
    if (!memberId && currentPatient?.id) setMemberId(currentPatient.id);
  }, [currentPatient?.id, memberId]);

  const send = (step, extra = {}) => {
    const form = new FormData();
    form.append('file', file);
    Object.entries(extra).forEach(([k, v]) => form.append(k, v));
    return apiService.post(`${base(memberId)}/${step}`, form);
  };

  useEffect(() => {
    if (!file || !memberId) return;
    setBusy(true);
    setError(null);
    setDone(null);
    setPreview(null);
    send('preview')
      .then(p => {
        setPreview(p);
        setPicked(Object.keys(p.counts).filter(k => toWrite(p.counts[k]) > 0));
      })
      .catch(err => {
        logger.error('family_portal_preview_failed', { message: 'Preview failed', status: err?.status, component: 'PortalImport' });
        setError(err?.message || '');
      })
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, memberId]);

  const sections = preview
    ? Object.keys(preview.counts).sort((a, b) => (ORDER.indexOf(a) + 99) % 99 - (ORDER.indexOf(b) + 99) % 99)
    : [];
  const total = picked.reduce((sum, k) => sum + toWrite(preview?.counts[k]), 0);
  const unsupported = Object.values(preview?.unsupported || {}).reduce((a, b) => a + b, 0);
  const toggle = k => setPicked(p => (p.includes(k) ? p.filter(x => x !== k) : [...p, k]));

  const run = () => {
    setBusy(true);
    send('execute', { sections: picked.join(','), skip_edited: 'true' })
      .then(r => {
        const sum = key => Object.values(r.counts).reduce((a, c) => a + (c[key] || 0), 0);
        setDone({ created: sum('created'), updated: sum('updated') });
        setPreview(null);
        setFile(null);
      })
      .catch(err => setError(err?.message || ''))
      .finally(() => setBusy(false));
  };

  const countText = c =>
    [
      c.new && t('family:portalImport.newN', { n: c.new }),
      c.changed && t('family:portalImport.changed', { n: c.changed }),
      c.duplicate && t('family:portalImport.have', { n: c.duplicate }),
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <div className="dar-pi">
      <PageHeader title={t('family:portalImport.title')} icon="📥" />
      <p className="dar-pi-intro">{t('family:portalImport.intro')}</p>
      <Select
        label={t('family:portalImport.forWhom')}
        data={members.map(m => ({ value: String(m.id), label: memberName(m) }))}
        value={memberId ? String(memberId) : null}
        allowDeselect={false}
        onChange={v => setMemberId(Number(v))}
        maw={360}
      />
      <input
        ref={input}
        type="file"
        hidden
        accept=".json,.xml,.zip,application/json,application/fhir+json,text/xml,application/zip"
        onChange={e => setFile(e.target.files?.[0] || null)}
      />
      <button type="button" className="dar-pi-choose" disabled={busy || !memberId} onClick={() => input.current?.click()}>
        <IconUpload size={24} stroke={1.6} aria-hidden="true" />
        {t('family:portalImport.choose')}
      </button>
      {busy && <p className="dar-pi-intro" role="status">{t('family:portalImport.reading')}</p>}
      {error !== null && (
        <p className="dar-pi-alert" role="alert">
          {t('family:portalImport.failed', { msg: error })}
        </p>
      )}
      {done && (
        <p className="dar-pi-done" role="status">
          {t('family:portalImport.done', done)}
        </p>
      )}
      {preview && (
        <section className="dar-pi-card">
          <div className="dar-pi-file">
            <strong>{file?.name}</strong>
            <span>{FORMAT_NAMES[preview.format_key] || preview.format_key}</span>
          </div>
          {preview.patient?.full_name && (
            <p className="dar-pi-intro">
              {t('family:portalImport.fileFor', { name: preview.patient.full_name })}
              {preview.patient.birth_date &&
                `, ${t('family:portalImport.born', { date: formatDate(new Date(`${preview.patient.birth_date}T12:00:00`)) })}`}
            </p>
          )}
          {sections.length === 0 && <p className="dar-pi-intro">{t('family:portalImport.nothing')}</p>}
          {sections.map(k => (
            <label key={k} className="dar-pi-row">
              <input
                type="checkbox"
                checked={picked.includes(k)}
                disabled={toWrite(preview.counts[k]) === 0}
                onChange={() => toggle(k)}
              />
              <span className="dar-pi-name">{t(`family:portalImport.section.${k}`, { defaultValue: k })}</span>
              <span className="dar-pi-count">{countText(preview.counts[k])}</span>
            </label>
          ))}
        </section>
      )}
      {preview && unsupported > 0 && (
        <p className="dar-pi-warn">
          <IconAlertTriangle size={22} stroke={1.6} aria-hidden="true" />
          <span>{t('family:portalImport.unsupported', { n: unsupported })}</span>
        </p>
      )}
      {preview && (
        <>
          <button type="button" className="dar-pi-primary" disabled={busy || total === 0} onClick={run}>
            {t('family:portalImport.importN', { n: total })}
          </button>
          <button type="button" className="dar-pi-ghost" onClick={() => { setPreview(null); setFile(null); }}>
            {t('family:portalImport.cancel')}
          </button>
        </>
      )}
      {done && (
        <button type="button" className="dar-pi-ghost" onClick={() => navigate('/lab-results')}>
          {t('family:portalImport.openLabs')}
        </button>
      )}
    </div>
  );
}
