/**
 * FAMILY: Activity and sleep (/activity). Design: Dar canvas, "Android app ·
 * activity and sleep".
 *
 * Shows what the Android app brought in from Health Connect and Vitals has
 * no place for: sleep with its stages, steps, distance, active calories,
 * exercise, resting heart rate, heart rate variability, body fat, VO2 max,
 * water and food. Reads GET /family/health-metrics/{patient}.
 */
import { useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Loader, Select } from '@mantine/core';
import {
  IconActivity,
  IconMoon,
  IconRun,
  IconShoe,
} from '@tabler/icons-react';
import { PageHeader } from '../../components';
import { useCurrentPatient, usePatientList } from '../../hooks/useGlobalData';
import { useDateFormat } from '../../hooks/useDateFormat';
import { getIntlLocale } from '../../utils/constants';
import { apiService } from '../../services/api';
import logger from '../../services/logger';
import { isNativeApp } from '../native/platform';
import PatternsCard from './PatternsCard';
import './activity.css';
import './patterns.css';

const RANGES = { week: 7, month: 30, year: 365 };
const STAGES = ['deep', 'light', 'rem', 'awake'];
const TILES = [
  'active_calories',
  'exercise',
  'resting_heart_rate',
  'hrv',
  'body_fat',
  'vo2_max',
  'hydration',
  'nutrition',
];
// a day's total adds up over a month or year; a reading is averaged
const SUMMED = new Set(['steps', 'distance', 'active_calories', 'hydration', 'nutrition', 'exercise', 'sleep']);

const memberName = p => [p?.first_name, p?.last_name].filter(Boolean).join(' ') || `#${p?.id}`;
const isoDay = d => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const TODAY = () => isoDay(new Date());

/** Rows → one number per bar: days for a week or month, months for a year. */
function buckets(rows, range, locale) {
  const days = RANGES[range];
  const byDay = new Map();
  rows.forEach(r => byDay.set(r.day, (byDay.get(r.day) || 0) + r.value));
  const now = new Date();
  if (range === 'year') {
    const out = [];
    for (let i = 11; i >= 0; i -= 1) {
      const m = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
      const values = [...byDay.entries()].filter(([d]) => d.startsWith(key)).map(([, v]) => v);
      // a month shows the average day, so months of different length compare
      const value = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
      out.push({
        key,
        label: m.toLocaleDateString(locale, { month: locale.startsWith('ar') ? 'numeric' : 'narrow' }),
        value,
        full: m.toLocaleDateString(locale, { month: 'long', year: 'numeric' }),
      });
    }
    return out;
  }
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = isoDay(d);
    out.push({
      key,
      label:
        range === 'week'
          ? d.toLocaleDateString(locale, { weekday: 'short' })
          : i % 5 === 0
            ? String(d.getDate())
            : '',
      value: byDay.get(key) || 0,
      full: d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }),
    });
  }
  return out;
}

function Bars({ data, format, tone, label }) {
  const max = Math.max(...data.map(d => d.value), 0) || 1;
  return (
    <div className="dar-act-bars" role="img" aria-label={label}>
      {data.map((d, i) => (
        <div key={d.key} className="dar-act-bar" title={d.value ? `${d.full}: ${format(d.value)}` : d.full}>
          <div
            className="dar-act-fill"
            data-tone={tone}
            data-last={i === data.length - 1 || undefined}
            style={{ height: `${Math.max(d.value ? 4 : 0, Math.round((d.value / max) * 70))}px` }}
          />
          <span>{d.label}</span>
        </div>
      ))}
    </div>
  );
}

Bars.propTypes = {
  data: PropTypes.array.isRequired,
  format: PropTypes.func.isRequired,
  tone: PropTypes.string,
  label: PropTypes.string.isRequired,
};

export default function ActivityPage() {
  const { t, i18n } = useTranslation(['family']);
  const { formatDate } = useDateFormat();
  // Arabic with Latin digits, the way the rest of Dar writes numbers
  const locale = i18n.language?.startsWith('ar') ? 'ar-AE-u-nu-latn' : getIntlLocale(i18n.language);
  const { patient: currentPatient } = useCurrentPatient();
  const { patientList } = usePatientList();
  const members = useMemo(() => {
    const list = [...(patientList || [])];
    if (currentPatient && !list.some(p => p.id === currentPatient.id)) list.unshift(currentPatient);
    return list;
  }, [patientList, currentPatient]);

  const [memberId, setMemberId] = useState(null);
  const [range, setRange] = useState('week');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(null);

  useEffect(() => {
    if (!memberId && currentPatient?.id) setMemberId(currentPatient.id);
  }, [currentPatient?.id, memberId]);

  useEffect(() => {
    if (!memberId) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    apiService
      .get(`/family/health-metrics/${memberId}?days=${RANGES[range] + 1}`, { signal: controller.signal })
      .then(setData)
      .catch(err => {
        if (err?.name === 'AbortError') return;
        logger.error('family_activity_failed', {
          message: 'Could not load activity',
          status: err?.status,
          component: 'ActivityPage',
        });
        setError(true);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [memberId, range]);

  const n = (value, digits = 0) =>
    Number(value).toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  const hm = minutes => {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return h ? t('family:activity.hm', { h, m: String(m).padStart(2, '0') }) : t('family:activity.min', { m });
  };
  const fmt = {
    steps: v => n(v),
    distance: v => t('family:activity.km', { v: n(v / 1000, 1) }),
    active_calories: v => t('family:activity.kcal', { v: n(v) }),
    exercise: v => hm(v),
    resting_heart_rate: v => t('family:activity.bpm', { v: n(v) }),
    hrv: v => t('family:activity.ms', { v: n(v) }),
    body_fat: v => `${n(v, 1)} %`,
    vo2_max: v => n(v, 1),
    hydration: v => t('family:activity.litres', { v: n(v, 1) }),
    nutrition: v => t('family:activity.kcal', { v: n(v) }),
    sleep: v => hm(v),
  };

  const kinds = data?.kinds || {};
  const rows = kind => kinds[kind] || [];
  const latest = kind => rows(kind)[rows(kind).length - 1];
  const dayLabel = day =>
    day === TODAY() ? t('family:activity.today') : formatDate(new Date(`${day}T12:00:00`));
  const average = list => (list.length ? list.reduce((a, r) => a + r.value, 0) / list.length : null);
  const hasAny = Object.values(kinds).some(list => list?.length);
  const person = members.find(m => m.id === memberId);

  // sleep: the latest night, and the range's average night
  const nights = rows('sleep');
  const night = nights[nights.length - 1];
  const nightStages = night?.details || {};
  const stageTotal = STAGES.reduce((a, s) => a + (nightStages[s] || 0), 0);
  const perNight = new Map();
  nights.forEach(r => perNight.set(r.day, (perNight.get(r.day) || 0) + r.value));
  const avgNight = perNight.size ? [...perNight.values()].reduce((a, b) => a + b, 0) / perNight.size : null;
  const time = iso => new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });

  const todaySteps = latest('steps');
  const todayDistance = rows('distance').find(r => r.day === todaySteps?.day);

  const tile = kind => {
    const list = rows(kind);
    const last = list[list.length - 1];
    if (!last) return null;
    if (kind === 'exercise') {
      const day = last.day;
      const total = list.filter(r => r.day === day).reduce((a, r) => a + r.value, 0);
      return { value: fmt.exercise(total), sub: dayLabel(day) };
    }
    if (kind === 'hrv') {
      return { value: fmt.hrv(average(list)), sub: t('family:activity.averageOf', { range: t(`family:activity.avg.${range}`) }) };
    }
    if (kind === 'resting_heart_rate') {
      return { value: fmt[kind](last.value), sub: t('family:activity.rangeAvg', { v: fmt[kind](average(list)), range: t(`family:activity.avg.${range}`) }) };
    }
    if (kind === 'nutrition') {
      const d = last.details || {};
      const parts = ['protein', 'carbs', 'fat']
        .filter(k => d[k] !== undefined)
        .map(k => t(`family:activity.food.${k}`, { v: n(d[k]) }));
      return { value: fmt.nutrition(last.value), sub: [dayLabel(last.day), ...parts].join(' · ') };
    }
    return { value: fmt[kind](last.value), sub: dayLabel(last.day) };
  };

  const workouts = [...rows('exercise')].reverse().slice(0, 5);

  return (
    <div className="dar-act">
      {/* the full name is too long for a phone's header bar */}
      <PageHeader title={t('family:activity.short')} icon="🌙" />
      <header className="dar-act-head">
        <div className="dar-act-kicker">
          {person ? t('family:activity.kicker', { name: memberName(person) }) : t('family:activity.kickerNone')}
        </div>
        {members.length > 1 && (
          <Select
            allowDeselect={false}
            checkIconPosition="right"
            aria-label={t('family:activity.person')}
            data={members.map(m => ({ value: String(m.id), label: memberName(m) }))}
            value={memberId ? String(memberId) : null}
            onChange={v => setMemberId(Number(v))}
          />
        )}
      </header>

      <div className="dar-act-seg" role="group" aria-label={t('family:activity.range')}>
        {Object.keys(RANGES).map(key => (
          <button key={key} type="button" aria-pressed={range === key} onClick={() => setRange(key)}>
            {t(`family:activity.ranges.${key}`)}
          </button>
        ))}
      </div>

      {loading && !data && (
        <div className="dar-act-center">
          <Loader size="sm" />
        </div>
      )}
      {error && <p className="dar-act-note">{t('family:activity.failed')}</p>}

      {data && !hasAny && (
        <section className="dar-act-card">
          <div className="dar-act-strong">{t('family:activity.emptyHead')}</div>
          <p className="dar-act-sub">
            {isNativeApp() ? t('family:activity.emptyApp') : t('family:activity.emptyWeb')}
          </p>
          {isNativeApp() && (
            <Link className="dar-act-link" to="/sync">
              {t('family:activity.openSync')}
            </Link>
          )}
        </section>
      )}

      {data && hasAny && (
        <>
          {night && (
            <section className="dar-act-card">
              <div className="dar-act-row">
                <div className="dar-act-icon" data-tone="lil">
                  <IconMoon size={22} aria-hidden="true" />
                </div>
                <div className="dar-act-grow">
                  <div className="dar-act-strong">{t('family:activity.sleep')}</div>
                  <div className="dar-act-sub">
                    {t('family:activity.night', {
                      day: dayLabel(night.day),
                      from: time(night.start),
                      to: night.end ? time(night.end) : '',
                    })}
                  </div>
                </div>
                <div className="dar-act-big">{hm(night.value)}</div>
              </div>
              {stageTotal > 0 && (
                <>
                  <div
                    className="dar-act-stages"
                    role="img"
                    aria-label={STAGES.filter(s => nightStages[s])
                      .map(s => `${t(`family:activity.stage.${s}`)} ${hm(nightStages[s])}`)
                      .join(', ')}
                  >
                    {STAGES.filter(s => nightStages[s]).map(s => (
                      <div key={s} data-stage={s} style={{ width: `${(nightStages[s] / stageTotal) * 100}%` }} />
                    ))}
                  </div>
                  <div className="dar-act-legend" aria-hidden="true">
                    {STAGES.filter(s => nightStages[s]).map(s => (
                      <span key={s}>
                        <i data-stage={s} />
                        {t(`family:activity.stage.${s}`)} {hm(nightStages[s])}
                      </span>
                    ))}
                  </div>
                </>
              )}
              <Bars
                data={buckets(nights, range, locale)}
                format={fmt.sleep}
                tone="sleep"
                label={t('family:activity.chartOf', { what: t('family:activity.sleep') })}
              />
              {avgNight && (
                <div className="dar-act-sub">
                  {t('family:activity.avgNight', { range: t(`family:activity.avg.${range}`), v: hm(avgNight) })}
                </div>
              )}
            </section>
          )}

          {todaySteps && (
            <section className="dar-act-card">
              <div className="dar-act-row">
                <div className="dar-act-icon" data-tone="sage">
                  <IconShoe size={22} aria-hidden="true" />
                </div>
                <div className="dar-act-grow">
                  <div className="dar-act-strong">{t('family:activity.steps')}</div>
                  <div className="dar-act-sub">
                    {[dayLabel(todaySteps.day), todayDistance && fmt.distance(todayDistance.value)]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                <div className="dar-act-big">{fmt.steps(todaySteps.value)}</div>
              </div>
              <Bars
                data={buckets(rows('steps'), range, locale)}
                format={fmt.steps}
                tone="steps"
                label={t('family:activity.chartOf', { what: t('family:activity.steps') })}
              />
            </section>
          )}

          {TILES.some(k => rows(k).length) && (
            <>
              <h2 className="dar-act-label">{t('family:activity.more')}</h2>
              <div className="dar-act-tiles">
                {TILES.map(kind => {
                  const info = tile(kind);
                  if (!info) return null;
                  return (
                    <button
                      key={kind}
                      type="button"
                      className="dar-act-card dar-act-tile"
                      aria-expanded={open === kind}
                      onClick={() => setOpen(open === kind ? null : kind)}
                    >
                      <span className="dar-act-k">
                        <i data-kind={kind} />
                        {t(`family:sync.hcKind.${kind}`)}
                      </span>
                      <span className="dar-act-v">{info.value}</span>
                      <span className="dar-act-sub">{info.sub}</span>
                    </button>
                  );
                })}
              </div>
              {open && rows(open).length > 0 && (
                <section className="dar-act-card">
                  <div className="dar-act-strong">{t(`family:sync.hcKind.${open}`)}</div>
                  <Bars
                    data={buckets(
                      SUMMED.has(open)
                        ? rows(open)
                        : // a reading a day at most: the day's average
                          Object.values(
                            rows(open).reduce((acc, r) => {
                              (acc[r.day] = acc[r.day] || []).push(r);
                              return acc;
                            }, {})
                          ).map(list => ({ day: list[0].day, value: average(list) })),
                      range,
                      locale
                    )}
                    format={fmt[open]}
                    tone="tile"
                    label={t('family:activity.chartOf', { what: t(`family:sync.hcKind.${open}`) })}
                  />
                </section>
              )}
            </>
          )}

          {workouts.length > 0 && (
            <>
              <h2 className="dar-act-label">{t('family:activity.workouts')}</h2>
              {workouts.map(w => (
                <section key={w.start} className="dar-act-card dar-act-workout">
                  <div className="dar-act-icon" data-tone="sky">
                    {w.details?.activity === 'walking' || w.details?.activity === 'hiking' ? (
                      <IconShoe size={22} aria-hidden="true" />
                    ) : w.details?.activity === 'running' || w.details?.activity === 'treadmill' ? (
                      <IconRun size={22} aria-hidden="true" />
                    ) : (
                      <IconActivity size={22} aria-hidden="true" />
                    )}
                  </div>
                  <div className="dar-act-grow">
                    <div className="dar-act-strong">
                      {w.details?.title ||
                        t(`family:activity.sport.${w.details?.activity || 'other'}`, {
                          defaultValue: t('family:activity.sport.other'),
                        })}
                    </div>
                    <div className="dar-act-sub">
                      {dayLabel(w.day)} {time(w.start)}
                    </div>
                  </div>
                  <strong>{hm(w.value)}</strong>
                </section>
              ))}
            </>
          )}

          {data.last_import && (
            <p className="dar-act-note">
              {t('family:activity.lastImport', { when: formatDate(new Date(`${data.last_import}Z`)) })}
            </p>
          )}
        </>
      )}

      {/* idea 9: what moves with what; also works without Health Connect */}
      {memberId && (
        <PatternsCard patientId={memberId} name={person ? memberName(person) : ''} locale={locale} />
      )}
    </div>
  );
}
