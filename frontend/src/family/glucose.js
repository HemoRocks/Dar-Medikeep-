/**
 * FAMILY: home blood sugar in mmol/L or mg/dL.
 *
 * Upstream stores and shows blood glucose in mg/dL only. Meters sold in the
 * UAE show either unit, so each reading can be typed in whichever unit the
 * meter shows (the last one used is remembered on this device, mmol/L at
 * first). Readings are still stored in mg/dL, so charts, reports and
 * upstream code keep working; screens show both units.
 */
import { useCallback, useState } from 'react';

export const MMOL = 'mmol/L';
export const MGDL = 'mg/dL';
const MGDL_PER_MMOL = 18.016;
const STORAGE_KEY = 'dar-glucose-unit';

export const toMgdl = (value, unit) =>
  unit === MMOL ? Math.round(value * MGDL_PER_MMOL) : value;

export const fromMgdl = (mgdl, unit) =>
  unit === MMOL ? Math.round((mgdl / MGDL_PER_MMOL) * 10) / 10 : mgdl;

export function getGlucoseUnit() {
  try {
    return localStorage.getItem(STORAGE_KEY) === MGDL ? MGDL : MMOL;
  } catch {
    return MMOL;
  }
}

export function useGlucoseUnit() {
  const [unit, setUnit] = useState(getGlucoseUnit);
  const choose = useCallback(next => {
    setUnit(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // private mode: remember for this visit only
    }
  }, []);
  return [unit, choose];
}

/** The other unit, for showing "5.6 mmol/L (101 mg/dL)". */
export function glucoseDisplay(mgdl, unit = getGlucoseUnit()) {
  if (mgdl === null || mgdl === undefined || mgdl === '') return null;
  const other = unit === MMOL ? MGDL : MMOL;
  return {
    value: fromMgdl(Number(mgdl), unit),
    unit,
    secondary: `${fromMgdl(Number(mgdl), other)} ${other}`,
  };
}

export function formatGlucose(mgdl, unit = getGlucoseUnit()) {
  const shown = glucoseDisplay(mgdl, unit);
  return shown ? `${shown.value} ${shown.unit} (${shown.secondary})` : '';
}

/** Field settings for the vitals form in the chosen unit. */
export function glucoseFieldConfig(config, unit, t) {
  if (unit !== MMOL) return config;
  return {
    ...config,
    unit: MMOL,
    placeholder: t('vitals:form.exampleValue', {
      value: '5.6',
      defaultValue: 'e.g., {{value}}',
    }),
    min: 1.1,
    max: 44.4,
    step: 0.1,
    validation: {
      min: {
        value: 1.1,
        message: t(
          'family:glucose.min',
          'Blood glucose must be at least 1.1 mmol/L'
        ),
      },
      max: {
        value: 44.4,
        message: t(
          'family:glucose.max',
          'Blood glucose cannot exceed 44.4 mmol/L'
        ),
      },
    },
  };
}
