import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({}) }));
vi.mock('../platform', () => ({ isNativeApp: () => true }));

import { planReads } from '../healthConnect';

const EVERYTHING = '2000-01-01T00:00:00.000Z';
const base = {
  kinds: ['weight', 'steps', 'sleep'],
  seen: ['weight', 'steps', 'sleep'],
  full: false,
  lastUntil: '2026-12-10T10:00:00.000Z',
};

describe('Health Connect read plan', () => {
  it('reads everything on the first sync', () => {
    const { groups } = planReads({ ...base, lastUntil: undefined, changes: null });
    expect(groups).toEqual({ [EVERYTHING]: ['weight', 'steps', 'sleep'] });
  });

  it('reads a day back by time on an app without changes tokens', () => {
    const { groups } = planReads({ ...base, changes: null });
    expect(groups).toEqual({ '2026-12-09T10:00:00.000Z': ['weight', 'steps', 'sleep'] });
  });

  it('reads only kinds that changed, from the start of that day', () => {
    const since = '2026-12-11T09:30:00.000Z';
    const day = new Date(since);
    day.setHours(0, 0, 0, 0);
    const { groups, deleted } = planReads({
      ...base,
      changes: {
        kinds: {
          weight: { status: 'ok' },
          steps: { status: 'ok', since },
          sleep: { status: 'ok', deleted: ['s-1'] },
        },
      },
    });
    expect(groups).toEqual({ [day.toISOString()]: ['steps'] });
    expect(deleted).toEqual(['s-1']);
  });

  it('falls back to the last read time when a token expired', () => {
    const { groups } = planReads({
      ...base,
      kindRead: { sleep: '2026-11-01T00:00:00.000Z' },
      changes: { kinds: { weight: { status: 'ok' }, steps: { status: 'new' }, sleep: { status: 'expired' } } },
    });
    expect(groups).toEqual({
      '2026-12-09T10:00:00.000Z': ['steps'],
      '2026-10-31T00:00:00.000Z': ['sleep'],
    });
  });

  it('reads a newly chosen kind in full and skips kinds not allowed', () => {
    const { groups } = planReads({
      ...base,
      kinds: ['weight', 'steps', 'hrv'],
      seen: ['weight', 'steps'],
      changes: { kinds: { weight: { status: 'ok' }, hrv: { status: 'new' } } },
    });
    expect(groups).toEqual({ [EVERYTHING]: ['hrv'] });
  });
});
