import { describe, expect, it } from 'vitest';
import { findingText } from '../activity/PatternsCard';
import { toWrite } from '../labs/PortalImport';
import { patternsAr, patternsEn } from '../patternsText';

// a tiny t() over the English strings
const get = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
const t = (key, vars = {}) => {
  const raw = get(patternsEn, key.replace('family:', '')) ?? vars.defaultValue ?? key;
  return raw.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k]);
};

describe('Patterns sentences', () => {
  it('says a metric link in words, with the day-before lag', () => {
    expect(findingText({ outcome: 'symptoms', driver: 'sleep', direction: 'down', lag_days: 1 }, t)).toBe(
      'Lower symptoms after more sleep the day before'
    );
    expect(findingText({ outcome: 'sleep', driver: 'steps', direction: 'up', lag_days: 0 }, t)).toBe(
      'Higher sleep with more steps'
    );
  });
  it('names the medicine as given', () => {
    expect(findingText({ outcome: 'systolic', driver: 'Amlodipine', kind: 'medicine', direction: 'down' }, t)).toBe(
      'Lower blood pressure on Amlodipine days'
    );
  });
});

describe('Portal import counts', () => {
  it('counts new and changed, not rows edited in Dar', () => {
    expect(toWrite({ new: 4, changed: 2, edited: 1, duplicate: 9 })).toBe(5);
    expect(toWrite(undefined)).toBe(0);
  });
});

describe('Arabic strings', () => {
  it('has every English key', () => {
    const keys = (o, p = '') =>
      Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(patternsAr).sort()).toEqual(keys(patternsEn).sort());
  });
});
