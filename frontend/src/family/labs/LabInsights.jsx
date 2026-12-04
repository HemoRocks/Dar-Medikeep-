/**
 * FAMILY: what the lab results say, worked out by the app.
 *
 * Reads /family/lab-import/insights/{patient}: every test across every saved
 * report, in one unit, with its trend. This page turns that into plain
 * sentences, a list of results outside the normal range, and a small chart per
 * test.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  Button,
  Container,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import {
  IconArrowDownRight,
  IconArrowRight,
  IconArrowUpRight,
  IconFileUpload,
  IconSearch,
} from '@tabler/icons-react';
import {
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { PageHeader } from '../../components';
import { useCacheManager, useCurrentPatient, usePatientList } from '../../hooks/useGlobalData';
import { useDateFormat } from '../../hooks/useDateFormat';
import patientApi from '../../services/api/patientApi';
import logger from '../../services/logger';
import { getLabInsights, isOut } from './labApi';
import './labs.css';

const memberName = p =>
  [p?.first_name, p?.last_name].filter(Boolean).join(' ') || `#${p?.id}`;

const shown = point => {
  if (!point) return '';
  if (point.value !== null && point.value !== undefined) return String(point.value);
  const text = String(point.text || '');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const listOf = (names, max = 6) =>
  names.length > max
    ? `${names.slice(0, max).join(', ')} +${names.length - max}`
    : names.join(', ');

function TrendCard({ trend, formatDate, onOpen }) {
  const { t } = useTranslation(['family']);
  const latest = trend.latest;
  const numeric = trend.points.filter(p => typeof p.value === 'number');
  const out = isOut(latest.status);
  const Arrow =
    trend.direction === 'up'
      ? IconArrowUpRight
      : trend.direction === 'down'
        ? IconArrowDownRight
        : IconArrowRight;
  const band =
    latest.ref_min !== null && latest.ref_min !== undefined
      ? [latest.ref_min, latest.ref_max ?? latest.ref_min]
      : latest.ref_max !== null && latest.ref_max !== undefined
        ? [0, latest.ref_max]
        : null;
  const values = numeric.map(p => p.value).concat(band || []);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low || Math.abs(high) || 1) * 0.15;

  return (
    <Paper
      withBorder
      radius="lg"
      p="md"
      className={`fh-trend ${out ? 'fh-trend-out' : ''}`}
      onClick={() => onOpen(latest.lab_result_id)}
      role="button"
      tabIndex={0}
      onKeyDown={e => e.key === 'Enter' && onOpen(latest.lab_result_id)}
    >
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
        <div style={{ minWidth: 0 }}>
          <Text fw={600} truncate>
            {trend.name}
          </Text>
          <Text size="xs" c="dimmed">
            {formatDate(latest.date)}
            {trend.count > 1 ? ` · ${t('family:labs.results', { count: trend.count })}` : ''}
          </Text>
        </div>
        <div style={{ textAlign: 'end' }}>
          <Text fw={700} size="lg" dir="ltr">
            {shown(latest)}
            {trend.unit && typeof latest.value === 'number' && (
              <Text span size="xs" c="dimmed" fw={400}>
                {' '}
                {trend.unit}
              </Text>
            )}
          </Text>
          {latest.status && (
            <Badge
              size="sm"
              color={out ? (latest.status === 'low' ? 'blue' : 'orange') : 'green'}
              variant="light"
            >
              {t(`family:labs.status.${latest.status}`)}
            </Badge>
          )}
        </div>
      </Group>

      {trend.direction && (
        <Group gap={4} mt={6}>
          <Arrow size={16} />
          <Text size="xs" c="dimmed">
            {trend.direction === 'steady'
              ? t('family:labs.steady', { date: formatDate(trend.previous.date) })
              : t('family:labs.changed', {
                  pct: Math.abs(trend.change_pct ?? 0),
                  dir: t(`family:labs.dir.${trend.direction}`),
                  date: formatDate(trend.previous.date),
                })}
          </Text>
        </Group>
      )}
      {trend.note && trend.note !== 'in_range' && trend.note !== 'out_of_range' && (
        <Text size="xs" mt={4} c={trend.note === 'back_in_range' ? 'green.7' : 'orange.7'}>
          {t(`family:labs.note.${trend.note}`)}
        </Text>
      )}

      {numeric.length >= 2 && (
        <div className="fh-trend-chart" dir="ltr">
          <ResponsiveContainer width="100%" height={110}>
            <LineChart data={numeric} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              {band && (
                <ReferenceArea
                  y1={band[0]}
                  y2={band[1]}
                  fill="var(--mantine-color-green-5)"
                  fillOpacity={0.12}
                  stroke="none"
                />
              )}
              <XAxis
                dataKey="date"
                tickFormatter={d => formatDate(d)}
                tick={{ fontSize: 10 }}
                minTickGap={24}
              />
              <YAxis
                domain={[low - pad, high + pad]}
                width={36}
                tick={{ fontSize: 10 }}
                tickFormatter={v => Number(v.toPrecision(3))}
              />
              <Tooltip
                labelFormatter={d => formatDate(d)}
                formatter={v => [`${v} ${trend.unit || ''}`, trend.name]}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke="var(--dar-accent, #0a6cff)"
                strokeWidth={2}
                dot={{ r: 3 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </Paper>
  );
}

TrendCard.propTypes = {
  trend: PropTypes.object.isRequired,
  formatDate: PropTypes.func.isRequired,
  onOpen: PropTypes.func.isRequired,
};

export default function LabInsights() {
  const { t } = useTranslation(['family', 'common']);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { formatDate } = useDateFormat();
  const { patient: currentPatient } = useCurrentPatient();
  const { patientList } = usePatientList();
  const { setCurrentPatient, invalidateAll, refreshPatient } = useCacheManager();

  const members = useMemo(() => {
    const list = [...patientList];
    if (currentPatient && !list.some(p => p.id === currentPatient.id)) {
      list.unshift(currentPatient);
    }
    return list;
  }, [patientList, currentPatient]);

  const [memberId, setMemberId] = useState(Number(params.get('patient')) || null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('attention');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!memberId && currentPatient?.id) setMemberId(currentPatient.id);
  }, [currentPatient?.id, memberId]);

  useEffect(() => {
    if (!memberId) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    getLabInsights(memberId, controller.signal)
      .then(result => setData(result))
      .catch(err => {
        if (err?.name === 'AbortError') return;
        logger.error('family_lab_insights_failed', {
          message: 'Could not load lab insights',
          status: err?.status,
          component: 'LabInsights',
        });
        setError(t('family:labs.insightsFailed'));
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [memberId, t]);

  // The lab results page shows the active family member's records.
  const openResult = useCallback(
    async labResultId => {
      if (!labResultId) return;
      if (currentPatient?.id !== memberId) {
        const switched = await patientApi.switchActivePatient(memberId);
        setCurrentPatient(switched);
        invalidateAll();
        refreshPatient();
      }
      navigate(`/lab-results?view=${labResultId}`);
    },
    [currentPatient?.id, memberId, navigate, setCurrentPatient, invalidateAll, refreshPatient]
  );

  const trends = data?.trends || [];
  const overview = data?.overview;
  const nameFor = useMemo(() => new Map(trends.map(tr => [tr.key, tr.name])), [trends]);
  const names = keys => (keys || []).map(k => nameFor.get(k) || k);

  const attention = tr =>
    isOut(tr.latest.status) || tr.note === 'back_in_range' || tr.times_out_of_range >= 2;

  const visible = trends.filter(tr => {
    if (search && !tr.name.toLowerCase().includes(search.toLowerCase())) return false;
    if (filter === 'attention') return attention(tr);
    if (filter === 'over_time') return tr.count >= 2;
    return true;
  });

  const sentences = [];
  if (overview && overview.test_count) {
    sentences.push(
      t('family:labs.sumTests', {
        count: overview.test_count,
        reports: data.reports.length,
        first: formatDate(overview.first_date),
        last: formatDate(overview.last_date),
      })
    );
    const outNow = names(overview.out_of_range_now);
    sentences.push(
      outNow.length
        ? t('family:labs.sumOutNow', { count: outNow.length, list: listOf(outNow) })
        : t('family:labs.sumAllNormal')
    );
    const newly = names(overview.newly_out_of_range);
    if (newly.length) sentences.push(t('family:labs.sumNewly', { list: listOf(newly) }));
    const still = names(overview.still_out_of_range);
    if (still.length) sentences.push(t('family:labs.sumStill', { list: listOf(still) }));
    const back = names(overview.back_in_range);
    if (back.length) sentences.push(t('family:labs.sumBack', { list: listOf(back) }));
    const tracked = overview.tracked_over_time?.length || 0;
    if (tracked) sentences.push(t('family:labs.sumTracked', { count: tracked }));
  }

  const reportLine = r => {
    const out = (r.summary?.out_of_range || []).map(
      o => `${o.name} (${t(`family:labs.status.${o.status}`)})`
    );
    return out.length
      ? t('family:labs.reportOut', {
          count: r.summary.test_count,
          out: out.length,
          list: listOf(out, 4),
        })
      : t('family:labs.reportNormal', { count: r.summary?.test_count || 0 });
  };

  return (
    <Container size="lg" py="sm" className="fh-labs">
      <PageHeader title={t('family:labs.insightsTitle')} icon="📈" />
      <Stack gap="md" mt="md">
        <Group justify="space-between" align="flex-end">
          <Select
            label={t('family:labs.forWhom')}
            data={members.map(m => ({ value: String(m.id), label: memberName(m) }))}
            value={memberId ? String(memberId) : null}
            allowDeselect={false}
            onChange={value => setMemberId(Number(value))}
            maw={360}
          />
          <Button
            variant="default"
            leftSection={<IconFileUpload size={16} />}
            onClick={() => navigate('/lab-results/import')}
          >
            {t('family:labs.importMore')}
          </Button>
        </Group>

        {loading && <Loader />}
        {error && <Alert color="red">{error}</Alert>}

        {!loading && data && !trends.length && (
          <Paper withBorder radius="lg" p="lg">
            <Text>{t('family:labs.noData')}</Text>
          </Paper>
        )}

        {!loading && trends.length > 0 && (
          <>
            <Paper withBorder radius="lg" p="md" className="fh-lab-summary">
              <Text fw={600} mb={6}>
                {t('family:labs.summaryTitle')}
              </Text>
              <Stack gap={4}>
                {sentences.map(s => (
                  <Text key={s} size="sm">
                    {s}
                  </Text>
                ))}
              </Stack>
              <Text size="xs" c="dimmed" mt="sm">
                {t('family:labs.notAdvice')}
              </Text>
            </Paper>

            <Group justify="space-between" gap="sm">
              <SegmentedControl
                value={filter}
                onChange={setFilter}
                data={[
                  { value: 'attention', label: t('family:labs.filterAttention') },
                  { value: 'over_time', label: t('family:labs.filterOverTime') },
                  { value: 'all', label: t('family:labs.filterAll') },
                ]}
              />
              <TextInput
                leftSection={<IconSearch size={16} />}
                placeholder={t('family:labs.searchTests')}
                value={search}
                onChange={e => setSearch(e.currentTarget.value)}
                w={{ base: '100%', sm: 240 }}
              />
            </Group>

            {visible.length ? (
              <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
                {visible.map(tr => (
                  <TrendCard
                    key={tr.key}
                    trend={tr}
                    formatDate={formatDate}
                    onOpen={openResult}
                  />
                ))}
              </SimpleGrid>
            ) : (
              <Text c="dimmed">{t('family:labs.nothingHere')}</Text>
            )}

            <Text fw={600} size="lg" mt="md">
              {t('family:labs.reportsTitle')}
            </Text>
            <Stack gap="xs">
              {data.reports.map(r => (
                <Paper
                  key={r.lab_result_id}
                  withBorder
                  radius="lg"
                  p="sm"
                  className="fh-trend"
                  role="button"
                  tabIndex={0}
                  onClick={() => openResult(r.lab_result_id)}
                  onKeyDown={e => e.key === 'Enter' && openResult(r.lab_result_id)}
                >
                  <Group justify="space-between" wrap="nowrap">
                    <Text fw={600} truncate>
                      {r.test_name}
                    </Text>
                    <Text size="sm" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                      {r.date ? formatDate(r.date) : ''}
                    </Text>
                  </Group>
                  {r.facility && (
                    <Text size="xs" c="dimmed">
                      {r.facility}
                    </Text>
                  )}
                  <Text size="sm" mt={4}>
                    {reportLine(r)}
                  </Text>
                </Paper>
              ))}
            </Stack>
          </>
        )}
      </Stack>
    </Container>
  );
}
