/**
 * FAMILY: Apple Health / Samsung Health export, dropped on the import page.
 * Shows what the export holds and saves the chosen kinds to Vitals
 * (app/family/health_import_api.py).
 */
import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Button,
  Checkbox,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { IconCheck, IconHeartbeat } from '@tabler/icons-react';

import { apiService } from '../../services/api';
import { useDateFormat } from '../../hooks/useDateFormat';
import logger from '../../services/logger';

const KINDS = [
  'blood_pressure',
  'blood_glucose',
  'weight',
  'height',
  'bmi',
  'heart_rate',
  'oxygen_saturation',
  'respiratory_rate',
  'temperature',
];

export const isHealthFile = file =>
  /\.(zip|xml|csv)$/i.test(file?.name || '') ||
  ['application/zip', 'application/x-zip-compressed', 'text/xml', 'application/xml', 'text/csv'].includes(
    file?.type
  );

export default function HealthImport({ files, patientId, patientName, onClear }) {
  const { t } = useTranslation(['family']);
  const navigate = useNavigate();
  const { formatDate } = useDateFormat();
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const [reading, setReading] = useState(false);
  const [kinds, setKinds] = useState([]);
  const [since, setSince] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);

  useEffect(() => {
    if (!files.length || !patientId) return;
    const form = new FormData();
    files.forEach(f => form.append('files', f));
    form.append('patient_id', String(patientId));
    setReading(true);
    setError(null);
    setSaved(null);
    apiService
      .post('/family/health-import/read', form)
      .then(data => {
        setFound(data);
        setKinds(KINDS.filter(k => data.counts?.[k]));
      })
      .catch(err => {
        logger.warn('family_health_read_failed', {
          message: 'Health export could not be read',
          status: err?.status,
          component: 'HealthImport',
        });
        setError(
          err?.errorCode === 'HEALTH_NOT_EXPORT'
            ? t('family:health.notExport')
            : t('family:health.readFailed')
        );
      })
      .finally(() => setReading(false));
  }, [files, patientId, t]);

  const save = async () => {
    setSaving(true);
    try {
      const result = await apiService.post('/family/health-import/save', {
        token: found.token,
        patient_id: patientId,
        since: since || null,
        kinds,
      });
      setSaved(result);
    } catch (err) {
      setError(
        err?.errorCode === 'HEALTH_EXPIRED'
          ? t('family:health.expired')
          : t('family:health.saveFailed')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Paper withBorder radius="lg" p="md">
      <Stack gap="sm">
        <Group gap="xs">
          <IconHeartbeat size={20} />
          <Text fw={600}>
            {found?.source_name
              ? t('family:health.titleFrom', { source: found.source_name })
              : t('family:health.title')}
          </Text>
        </Group>

        {reading && (
          <Group gap="xs">
            <Loader size="sm" />
            <Text size="sm">{t('family:health.reading')}</Text>
          </Group>
        )}
        {error && <Alert color="red">{error}</Alert>}

        {found && !saved && (
          <>
            <Text size="sm">
              {t('family:health.summary', {
                count: found.total,
                first: formatDate(found.first),
                last: formatDate(found.last),
                name: patientName,
              })}
            </Text>
            {found.duplicate_count > 0 && (
              <Text size="sm" c="dimmed">
                {t('family:health.already', { count: found.duplicate_count })}
              </Text>
            )}
            <Stack gap={6}>
              {KINDS.filter(k => found.counts?.[k]).map(k => (
                <Checkbox
                  key={k}
                  checked={kinds.includes(k)}
                  onChange={e =>
                    setKinds(list =>
                      e.currentTarget.checked ? [...list, k] : list.filter(x => x !== k)
                    )
                  }
                  label={t('family:health.kindCount', {
                    kind: t(`family:health.kind.${k}`),
                    count: found.counts[k],
                  })}
                />
              ))}
            </Stack>
            <DateInput
              label={t('family:health.since')}
              description={t('family:health.sinceHint')}
              value={since}
              onChange={setSince}
              clearable
              valueFormat="DD MMM YYYY"
              maw={280}
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={onClear} disabled={saving}>
                {t('family:health.cancel')}
              </Button>
              <Button onClick={save} loading={saving} disabled={!kinds.length || !found.new_count}>
                {t('family:health.save')}
              </Button>
            </Group>
          </>
        )}

        {saved && (
          <Alert color="green" icon={<IconCheck size={18} />}>
            <Stack gap="xs">
              <Text size="sm">{t('family:health.saved', { count: saved.saved })}</Text>
              <Group>
                <Button size="xs" variant="light" onClick={() => navigate('/vitals')}>
                  {t('family:health.openVitals')}
                </Button>
              </Group>
            </Stack>
          </Alert>
        )}
      </Stack>
    </Paper>
  );
}

HealthImport.propTypes = {
  files: PropTypes.array.isRequired,
  patientId: PropTypes.number,
  patientName: PropTypes.string,
  onClear: PropTypes.func.isRequired,
};
