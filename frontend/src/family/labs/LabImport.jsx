/**
 * FAMILY: add many lab reports at once.
 *
 * Each PDF is read on the server (app/family/lab_import.py); a report with
 * results from several days becomes one entry per day. Every entry is shown
 * for review (date, name, whose it is, which tests) before anything is saved.
 * Apple Health and Samsung Health exports dropped here go to HealthImport.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ActionIcon,
  Anchor,
  Alert,
  Badge,
  Button,
  Checkbox,
  Container,
  Group,
  Loader,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { Dropzone } from '@mantine/dropzone';
import {
  IconAlertTriangle,
  IconCheck,
  IconChartLine,
  IconCopy,
  IconFileText,
  IconTrash,
  IconUpload,
  IconUser,
  IconX,
} from '@tabler/icons-react';

import { PageHeader } from '../../components';
import { useCurrentPatient, usePatientList } from '../../hooks/useGlobalData';
import { useDateFormat } from '../../hooks/useDateFormat';
import logger from '../../services/logger';
import {
  attachLabPdf,
  isOut,
  readLabPdf,
  saveLabReport,
  showRange,
  showValue,
  testName,
} from './labApi';
import HealthImport, { isHealthFile } from './HealthImport';
import { takeSharedFiles } from './sharedFiles';
import './labs.css';

const MAX_MB = 25;
let nextKey = 1;

const memberName = p =>
  [p?.first_name, p?.last_name].filter(Boolean).join(' ') || `#${p?.id}`;

const isPdf = file =>
  file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '');

function ReportCard({ report, members, onChange, saveState }) {
  const { t } = useTranslation(['family', 'common']);
  const kept = report.rows.filter(r => r.keep);
  const out = kept.filter(r => isOut(r.status));
  const locked = saveState === 'saving' || saveState === 'saved';

  const setRow = (index, keep) =>
    onChange({
      rows: report.rows.map((r, i) => (i === index ? { ...r, keep } : r)),
    });

  return (
    <Paper withBorder radius="lg" p="md" className="fh-lab-report">
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Checkbox
            checked={report.include}
            disabled={locked}
            onChange={e => onChange({ include: e.currentTarget.checked })}
            label={
              <Text fw={600} size="md">
                {report.fileName}
              </Text>
            }
          />
          {saveState === 'saved' && (
            <Badge color="green" leftSection={<IconCheck size={12} />}>
              {t('family:labs.saved')}
            </Badge>
          )}
          {saveState === 'saving' && <Loader size="sm" />}
          {saveState === 'failed' && (
            <Badge color="red">{t('family:labs.saveFailed')}</Badge>
          )}
        </Group>

        {report.duplicate_of && (
          <Alert color="yellow" icon={<IconCopy size={16} />} p="xs">
            {t('family:labs.duplicateSaved', {
              name: report.duplicate_of.test_name,
            })}
          </Alert>
        )}
        {report.dupInBatch && (
          <Alert color="yellow" icon={<IconCopy size={16} />} p="xs">
            {t('family:labs.duplicateBatch', { name: report.dupInBatch })}
          </Alert>
        )}
        {report.person === 'mismatch' && (
          <Alert color="orange" icon={<IconUser size={16} />} p="xs">
            {report.suggestedName
              ? t('family:labs.otherPersonNamed', {
                  name: report.suggestedName,
                })
              : t('family:labs.otherPerson')}
          </Alert>
        )}

        <div className="fh-lab-fields">
          <TextInput
            label={t('family:labs.reportName')}
            value={report.title}
            disabled={locked}
            onChange={e => onChange({ title: e.currentTarget.value })}
          />
          <DateInput
            label={t('family:labs.testDate')}
            value={report.date || null}
            valueFormat="DD MMM YYYY"
            disabled={locked}
            maxDate={new Date()}
            onChange={value => onChange({ date: value || '' })}
            error={!report.date ? t('family:labs.needDate') : null}
          />
          <Select
            label={t('family:labs.whose')}
            data={members.map(m => ({
              value: String(m.id),
              label: memberName(m),
            }))}
            value={report.patientId ? String(report.patientId) : null}
            disabled={locked}
            allowDeselect={false}
            onChange={value => onChange({ patientId: Number(value) })}
          />
        </div>

        <Text size="sm" c={out.length ? 'orange.7' : 'dimmed'}>
          {out.length
            ? t('family:labs.countOut', { count: kept.length, out: out.length })
            : t('family:labs.countAllNormal', { count: kept.length })}
        </Text>

        <div className="fh-lab-table">
          <Table verticalSpacing={6} horizontalSpacing="xs" striped={false}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t('family:labs.test')}</Table.Th>
                <Table.Th>{t('family:labs.result')}</Table.Th>
                <Table.Th className="fh-hide-phone">
                  {t('family:labs.normalRange')}
                </Table.Th>
                <Table.Th aria-label={t('family:labs.remove')} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {report.rows.map((row, i) => (
                <Table.Tr
                  key={`${row.test_name}-${i}`}
                  className={[
                    row.keep ? '' : 'fh-lab-removed',
                    isOut(row.status) ? 'fh-lab-out' : '',
                  ].join(' ')}
                >
                  <Table.Td>
                    <Text size="sm" fw={500}>
                      {testName(row)}
                    </Text>
                    {row.canonical_test_name &&
                      row.canonical_test_name !== row.test_name && (
                        <Text size="xs" c="dimmed">
                          {row.test_name}
                        </Text>
                      )}
                  </Table.Td>
                  <Table.Td>
                    <Group gap={6} wrap="nowrap">
                      <Text size="sm" dir="ltr">
                        {showValue(row)}
                      </Text>
                      {isOut(row.status) && (
                        <Badge
                          size="xs"
                          color={row.status === 'low' ? 'blue' : 'orange'}
                        >
                          {t(`family:labs.status.${row.status}`)}
                        </Badge>
                      )}
                    </Group>
                    <Text
                      size="xs"
                      c="dimmed"
                      dir="ltr"
                      className="fh-show-phone"
                    >
                      {showRange(row)}
                    </Text>
                  </Table.Td>
                  <Table.Td className="fh-hide-phone">
                    <Text size="sm" c="dimmed" dir="ltr">
                      {showRange(row)}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <ActionIcon
                      variant="subtle"
                      color={row.keep ? 'gray' : 'blue'}
                      disabled={locked}
                      aria-label={
                        row.keep
                          ? t('family:labs.remove')
                          : t('family:labs.putBack')
                      }
                      onClick={() => setRow(i, !row.keep)}
                    >
                      {row.keep ? <IconX size={16} /> : <IconCheck size={16} />}
                    </ActionIcon>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </div>
      </Stack>
    </Paper>
  );
}

ReportCard.propTypes = {
  report: PropTypes.object.isRequired,
  members: PropTypes.array.isRequired,
  onChange: PropTypes.func.isRequired,
  saveState: PropTypes.string,
};

export default function LabImport({ forVitals = false }) {
  // /vitals/import: the same page, worded for health app exports
  const { t } = useTranslation(['family', 'common']);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { formatDate } = useDateFormat();
  const { patient: currentPatient } = useCurrentPatient();
  const { patientList } = usePatientList();

  const members = useMemo(() => {
    const list = [...patientList];
    if (currentPatient && !list.some(p => p.id === currentPatient.id)) {
      list.unshift(currentPatient);
    }
    return list;
  }, [patientList, currentPatient]);

  const [memberId, setMemberId] = useState(null);
  const [files, setFiles] = useState([]);
  const [reports, setReports] = useState([]);
  const [healthFiles, setHealthFiles] = useState([]);
  const [saveStates, setSaveStates] = useState({});
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    if (!memberId && currentPatient?.id) setMemberId(currentPatient.id);
  }, [currentPatient?.id, memberId]);

  const nameOf = useCallback(
    id => memberName(members.find(m => m.id === id)),
    [members]
  );

  const updateFile = (key, patch) =>
    setFiles(list => list.map(f => (f.key === key ? { ...f, ...patch } : f)));

  const readOne = useCallback(
    async (entry, patientId) => {
      updateFile(entry.key, { state: 'reading' });
      try {
        const data = await readLabPdf(entry.file, patientId);
        const found = (data.reports || []).map((r, i) => ({
          id: `${entry.key}-${i}`,
          fileKey: entry.key,
          fileName:
            data.reports.length > 1
              ? `${entry.file.name} (${i + 1}/${data.reports.length})`
              : entry.file.name,
          title: r.title || entry.file.name.replace(/\.pdf$/i, ''),
          date: r.date || '',
          lab_name: r.lab_name,
          fingerprint: r.fingerprint,
          duplicate_of: r.duplicate_of,
          person: r.person,
          suggested_patient_id: r.suggested_patient_id,
          patientId: r.suggested_patient_id || patientId,
          include: !r.duplicate_of,
          rows: (r.components || []).map(c => ({ ...c, keep: true })),
        }));
        setReports(list => {
          const seen = new Map(list.map(r => [r.fingerprint, r.fileName]));
          const added = found.map(r => {
            const twin = seen.get(r.fingerprint);
            seen.set(r.fingerprint, r.fileName);
            return twin ? { ...r, dupInBatch: twin, include: false } : r;
          });
          return [...list, ...added].sort((a, b) =>
            (a.date || '9999').localeCompare(b.date || '9999')
          );
        });
        updateFile(entry.key, {
          state: found.length ? 'read' : 'empty',
          password: data.password,
          needsOcr: data.needs_ocr && !data.ocr_available,
          count: found.length,
        });
      } catch (error) {
        logger.warn('family_lab_read_failed', {
          message: 'A lab PDF could not be read',
          status: error?.status,
          component: 'LabImport',
        });
        updateFile(entry.key, {
          state: 'failed',
          error:
            error?.errorCode === 'PDF_PASSWORD_REQUIRED' ||
            error?.errorCode === 'PDF_PASSWORD_WRONG'
              ? t('family:labs.lockedSkipped')
              : error?.errorCode === 'FILE_TOO_LARGE'
                ? t('family:labs.tooBig', { mb: 25 })
                : error?.errorCode === 'NOT_A_PDF'
                  ? t('family:labs.notPdf')
                  : error?.status >= 500
                    ? t('family:labs.readFailedServer')
                    : t('family:labs.readFailed'),
        });
      }
    },
    [t]
  );

  const addFiles = useCallback(
    picked => {
      if (!memberId) return;
      const pdfs = [];
      const health = [];
      picked.forEach(file => {
        if (isPdf(file)) pdfs.push(file);
        else if (isHealthFile(file)) health.push(file);
      });
      if (health.length) setHealthFiles(list => [...list, ...health]);
      const entries = pdfs.map(file => ({
        key: nextKey++,
        file,
        state: file.size > MAX_MB * 1024 * 1024 ? 'failed' : 'waiting',
        error:
          file.size > MAX_MB * 1024 * 1024
            ? t('family:labs.tooBig', { mb: MAX_MB })
            : null,
      }));
      setFiles(list => [...list, ...entries]);
      setDone(null);
      entries
        .filter(e => e.state === 'waiting')
        .forEach(entry => {
          // one at a time: picture-only reports take a while to read
          queue.current = queue.current.then(() => readOne(entry, memberId));
        });
    },
    [memberId, readOne, t]
  );

  // Files shared to Dar from another app arrive here.
  useEffect(() => {
    if (!params.get('shared') || !memberId) return;
    takeSharedFiles().then(shared => {
      if (shared.length) addFiles(shared);
    });
    params.delete('shared');
    setParams(params, { replace: true });
  }, [params, memberId, addFiles, setParams]);

  const changeReport = (id, patch) =>
    setReports(list => list.map(r => (r.id === id ? { ...r, ...patch } : r)));

  const removeFile = key => {
    setFiles(list => list.filter(f => f.key !== key));
    setReports(list => list.filter(r => r.fileKey !== key));
  };

  const chosen = reports.filter(
    r =>
      r.include && saveStates[r.id] !== 'saved' && r.rows.some(row => row.keep)
  );
  const reading = files.some(
    f => f.state === 'waiting' || f.state === 'reading'
  );
  const missingDate = chosen.some(r => !r.date);

  const saveAll = async () => {
    setSaving(true);
    let saved = 0;
    let tests = 0;
    const attached = new Map();
    for (const report of chosen) {
      setSaveStates(s => ({ ...s, [report.id]: 'saving' }));
      try {
        const components = report.rows
          .filter(r => r.keep)
          // eslint-disable-next-line no-unused-vars
          .map(({ keep, test_date, ...c }) => c);
        const result = await saveLabReport({
          patient_id: report.patientId,
          test_name: report.title.trim() || report.fileName,
          completed_date: report.date,
          facility: report.lab_name || null,
          notes: t('family:labs.importNote', { file: report.fileName }),
          components,
        });
        const file = files.find(f => f.key === report.fileKey);
        if (file) {
          try {
            await attachLabPdf(result.lab_result_id, file.file, file.password);
            attached.set(report.fileKey, true);
          } catch (error) {
            logger.warn('family_lab_attach_failed', {
              message: 'Saved the results but could not attach the PDF',
              status: error?.status,
              component: 'LabImport',
            });
          }
        }
        saved += 1;
        tests += result.saved;
        setSaveStates(s => ({ ...s, [report.id]: 'saved' }));
      } catch (error) {
        logger.error('family_lab_save_failed', {
          message: 'A lab report could not be saved',
          status: error?.status,
          component: 'LabImport',
        });
        setSaveStates(s => ({ ...s, [report.id]: 'failed' }));
      }
    }
    setSaving(false);
    setDone({ saved, tests });
  };

  const fileStatus = f => {
    if (f.state === 'reading') return <Loader size="xs" />;
    if (f.state === 'waiting')
      return (
        <Text size="xs" c="dimmed">
          {t('family:labs.waiting')}
        </Text>
      );
    if (f.state === 'failed')
      return (
        <Text size="xs" c="red">
          {f.error}
        </Text>
      );
    if (f.state === 'empty')
      return (
        <Text size="xs" c="orange">
          {f.needsOcr ? t('family:labs.needsOcr') : t('family:labs.noResults')}
        </Text>
      );
    return (
      <Text size="xs" c="dimmed">
        {t('family:labs.foundReports', { count: f.count })}
      </Text>
    );
  };

  return (
    <Container size="lg" py="sm" className="fh-labs">
      <PageHeader
        title={t(
          forVitals ? 'family:vitalsImport.title' : 'family:labs.importTitle'
        )}
        icon={forVitals ? '❤️' : '🧪'}
      />
      <Stack gap="md" mt="md">
        <Text c="dimmed">
          {t(
            forVitals ? 'family:vitalsImport.intro' : 'family:labs.importIntro'
          )}
        </Text>

        {!forVitals && (
          <Anchor component={Link} to="/lab-results/import/records" fw={600}>
            {t('family:portalImport.link')}
          </Anchor>
        )}

        <Select
          label={t(
            forVitals ? 'family:vitalsImport.forWhom' : 'family:labs.forWhom'
          )}
          data={members.map(m => ({
            value: String(m.id),
            label: memberName(m),
          }))}
          value={memberId ? String(memberId) : null}
          allowDeselect={false}
          onChange={value => setMemberId(Number(value))}
          maw={360}
        />

        <Dropzone
          onDrop={addFiles}
          multiple
          disabled={!memberId || saving}
          accept={{
            'application/pdf': ['.pdf'],
            'application/zip': ['.zip'],
            'application/x-zip-compressed': ['.zip'],
            'text/xml': ['.xml'],
            'application/xml': ['.xml'],
            'text/csv': ['.csv'],
          }}
          className="fh-lab-drop"
        >
          <Group justify="center" gap="md" wrap="nowrap" mih={110}>
            <Dropzone.Accept>
              <IconUpload size={36} />
            </Dropzone.Accept>
            <Dropzone.Reject>
              <IconX size={36} />
            </Dropzone.Reject>
            <Dropzone.Idle>
              <IconFileText size={36} />
            </Dropzone.Idle>
            <div>
              <Text fw={600}>
                {t(
                  forVitals
                    ? 'family:vitalsImport.dropTitle'
                    : 'family:labs.dropTitle'
                )}
              </Text>
              <Text size="sm" c="dimmed">
                {t(
                  forVitals
                    ? 'family:vitalsImport.dropHint'
                    : 'family:labs.dropHint'
                )}
              </Text>
            </div>
          </Group>
        </Dropzone>

        {files.length > 0 && (
          <Paper withBorder radius="lg" p="sm">
            <Stack gap={6}>
              {files.map(f => (
                <Group
                  key={f.key}
                  justify="space-between"
                  wrap="nowrap"
                  gap="xs"
                >
                  <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
                    <IconFileText size={18} />
                    <Text size="sm" truncate>
                      {f.file.name}
                    </Text>
                  </Group>
                  <Group gap={6} wrap="nowrap">
                    {fileStatus(f)}
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      disabled={saving || f.state === 'reading'}
                      aria-label={t('family:labs.remove')}
                      onClick={() => removeFile(f.key)}
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Group>
                </Group>
              ))}
            </Stack>
          </Paper>
        )}

        {healthFiles.length > 0 && (
          <HealthImport
            files={healthFiles}
            patientId={memberId}
            patientName={nameOf(memberId)}
            onClear={() => setHealthFiles([])}
          />
        )}

        {reports.length > 0 && (
          <>
            <Group justify="space-between">
              <Text fw={600} size="lg">
                {t('family:labs.reviewTitle', { count: reports.length })}
              </Text>
              <Text size="sm" c="dimmed">
                {t('family:labs.reviewHint')}
              </Text>
            </Group>
            {reports.map(report => (
              <ReportCard
                key={report.id}
                report={{
                  ...report,
                  suggestedName: report.suggested_patient_id
                    ? nameOf(report.suggested_patient_id)
                    : null,
                }}
                members={members}
                saveState={saveStates[report.id]}
                onChange={patch => changeReport(report.id, patch)}
              />
            ))}
          </>
        )}

        {done && (
          <Alert
            color={done.saved ? 'green' : 'red'}
            icon={<IconCheck size={18} />}
          >
            {done.saved
              ? t('family:labs.doneSaved', {
                  count: done.saved,
                  tests: done.tests,
                })
              : t('family:labs.doneNone')}
          </Alert>
        )}

        {reports.length > 0 && (
          <Group justify="flex-end" className="fh-lab-actions">
            {done?.saved > 0 && (
              <Button
                variant="default"
                leftSection={<IconChartLine size={16} />}
                onClick={() =>
                  navigate(`/lab-results/insights?patient=${memberId}`)
                }
              >
                {t('family:labs.seeTrends')}
              </Button>
            )}
            {missingDate && (
              <Group gap={4}>
                <IconAlertTriangle size={16} />
                <Text size="sm">{t('family:labs.needDates')}</Text>
              </Group>
            )}
            {(chosen.length > 0 || !done) && (
              <Button
                onClick={saveAll}
                loading={saving}
                disabled={!chosen.length || reading || missingDate}
              >
                {t('family:labs.saveCount', { count: chosen.length })}
              </Button>
            )}
          </Group>
        )}

        {reports.length > 0 && chosen.length > 0 && (
          <Text size="xs" c="dimmed" ta="end">
            {[...new Set(chosen.map(r => r.date).filter(Boolean))]
              .map(d => formatDate(d))
              .join(' · ')}
          </Text>
        )}
      </Stack>
    </Container>
  );
}

LabImport.propTypes = { forVitals: PropTypes.bool };
