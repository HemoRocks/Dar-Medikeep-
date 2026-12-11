/**
 * FAMILY: Patterns (idea 9). Design: "Dar: Patterns and portal import" canvas,
 * artboard "Patterns (phone, EN)".
 *
 * Reads GET /family/correlations/{patient}: links between symptoms, pain,
 * blood pressure, glucose, weight, sleep and sleep, steps, exercise, heart
 * rate and each medicine. Words first, the number second, never colour alone.
 */
import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { IconPill, IconTrendingDown, IconTrendingUp } from '@tabler/icons-react';
import { apiService } from '../../services/api';
import logger from '../../services/logger';

const PERIODS = [30, 90, 365];

/** The sentence for one finding, in the reader's language. */
export function findingText(f, t) {
  const what = k => t(`family:patterns.what.${k}`, { defaultValue: k });
  const outcome = what(f.outcome).toLowerCase();
  if (f.kind === 'medicine') {
    return t(f.direction === 'up' ? 'family:patterns.medUp' : 'family:patterns.medDown', {
      outcome,
      driver: f.driver,
    });
  }
  const key = `${f.direction}${f.lag_days ? 'Lag' : ''}`;
  return t(`family:patterns.${key}`, { outcome, driver: what(f.driver).toLowerCase() });
}

function Scatter({ points, label }) {
  if (!points?.length) return null;
  const xs = points.map(p => p[0]);
  const ys = points.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = v => 14 + ((v - x0) / (x1 - x0 || 1)) * 282;
  const sy = v => 106 - ((v - y0) / (y1 - y0 || 1)) * 92;
  // least-squares line, so the direction reads at a glance
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const slope = sxx ? xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx : 0;
  const line = x => Math.min(Math.max(my + slope * (x - mx), y0), y1);
  return (
    <svg className="dar-pat-chart" viewBox="0 0 310 120" role="img" aria-label={label}>
      <line x1={sx(x0)} y1={sy(line(x0))} x2={sx(x1)} y2={sy(line(x1))} />
      {points.map(([x, y], i) => (
        // eslint-disable-next-line react/no-array-index-key
        <circle key={i} cx={sx(x)} cy={sy(y)} r="4" />
      ))}
    </svg>
  );
}

Scatter.propTypes = { points: PropTypes.array, label: PropTypes.string.isRequired };

export default function PatternsCard({ patientId, name, locale }) {
  const { t } = useTranslation(['family']);
  const [days, setDays] = useState(90);
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!patientId) return undefined;
    const controller = new AbortController();
    setError(false);
    apiService
      .get(`/family/correlations/${patientId}?days=${days}`, { signal: controller.signal })
      .then(setData)
      .catch(err => {
        if (err?.name === 'AbortError') return;
        logger.error('family_patterns_failed', { message: 'Could not load patterns', status: err?.status, component: 'PatternsCard' });
        setError(true);
      });
    return () => controller.abort();
  }, [patientId, days]);

  // whole numbers for mmHg, mg/dL and steps; one decimal for the rest
  const whole = new Set(['mmHg', 'mg/dL', 'steps', 'bpm']);
  const n = (v, d = 0) => Number(v).toLocaleString(locale, { maximumFractionDigits: d });
  const what = k => t(`family:patterns.what.${k}`, { defaultValue: k });

  return (
    <section className="dar-pat" aria-labelledby="dar-pat-title">
      <h2 id="dar-pat-title" className="dar-pat-title">{t('family:patterns.title')}</h2>
      <p className="dar-pat-intro">{t('family:patterns.intro', { name, days })}</p>
      <div className="dar-pat-seg" role="group" aria-label={t('family:patterns.range')}>
        {PERIODS.map(p => (
          <button key={p} type="button" aria-pressed={days === p} onClick={() => setDays(p)}>
            {p === 365 ? t('family:patterns.year') : t('family:patterns.days', { n: p })}
          </button>
        ))}
      </div>
      {error && <p className="dar-act-note">{t('family:patterns.failed')}</p>}
      {data && !data.findings.length && (
        <p className="dar-pat-empty">{t('family:patterns.none', { n: data.min_days })}</p>
      )}
      {data?.findings.map(f => {
        const med = f.kind === 'medicine';
        const Icon = med ? IconPill : f.direction === 'up' ? IconTrendingUp : IconTrendingDown;
        const unit = data.units?.[f.outcome] || '';
        return (
          <article key={`${f.outcome}-${f.driver}`} className="dar-pat-card">
            <span className="dar-pat-tag" data-tone={med ? 'ok' : f.strength === 'strong' ? 'due' : 'later'}>
              <Icon size={18} stroke={1.6} aria-hidden="true" />
              {med ? t('family:patterns.medicine') : t(`family:patterns.strength.${f.strength}`)}
            </span>
            <h3 className="dar-pat-head">{findingText(f, t)}</h3>
            {med ? (
              <div className="dar-pat-pair">
                <div>
                  <span>{t('family:patterns.taking')}</span>
                  <strong dir="ltr">{n(f.on_mean, whole.has(unit) ? 0 : 1)} <small>{unit}</small></strong>
                </div>
                <div>
                  <span>{t('family:patterns.notTaking')}</span>
                  <strong dir="ltr">{n(f.off_mean, whole.has(unit) ? 0 : 1)} <small>{unit}</small></strong>
                </div>
              </div>
            ) : (
              <Scatter
                points={f.points}
                label={t('family:patterns.chart', { x: what(f.driver), y: what(f.outcome) })}
              />
            )}
            <div className="dar-pat-meta">
              <span>
                {med ? t(`family:patterns.strength.${f.strength}`) : `${what(f.driver)}${f.lag_days ? ` (${t('family:patterns.lag')})` : ''}`}
                {' · '}
                {t('family:patterns.seen', { n: f.days })}
              </span>
              <span dir="ltr">{t('family:patterns.score', { v: n(f.rho, 2) })}</span>
            </div>
          </article>
        );
      })}
    </section>
  );
}

PatternsCard.propTypes = {
  patientId: PropTypes.number,
  name: PropTypes.string.isRequired,
  locale: PropTypes.string.isRequired,
};
