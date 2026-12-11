import { describe, it, expect } from 'vitest';
import { getDailyUse, getSupplyEstimate } from '../medicationSupply';

const TODAY = '2026-12-11';

describe('getDailyUse', () => {
  it('prefers doses_per_day', () => {
    expect(getDailyUse({ doses_per_day: 3, reminder_times: ['08:00'] })).toBe(
      3
    );
  });
  it('falls back to the reminder schedule', () => {
    expect(getDailyUse({ reminder_times: ['08:00', '20:00'] })).toBe(2);
    expect(
      getDailyUse({ reminder_times: ['08:00'], reminder_days: [0, 2, 4] })
    ).toBeCloseTo(3 / 7);
  });
  it('returns null without any schedule', () => {
    expect(getDailyUse({ doses_per_day: '' })).toBeNull();
  });
});

describe('getSupplyEstimate', () => {
  const med = {
    supply_on_hand: 30,
    supply_counted_on: '2026-12-01',
    doses_per_day: 2,
    refill_alert_days: 7,
  };

  it('counts down from the count date', () => {
    expect(getSupplyEstimate(med, TODAY)).toEqual({
      remaining: 10,
      daysLeft: 5,
      runsOutOn: '2026-12-16',
      threshold: 7,
      low: true,
    });
  });

  it('is not low with plenty left', () => {
    expect(getSupplyEstimate({ ...med, supply_on_hand: 100 }, TODAY).low).toBe(
      false
    );
  });

  it('never goes below zero', () => {
    const est = getSupplyEstimate({ ...med, supply_on_hand: 2 }, TODAY);
    expect(est.remaining).toBe(0);
    expect(est.daysLeft).toBe(0);
  });

  it('returns null without a count', () => {
    expect(getSupplyEstimate({ ...med, supply_on_hand: '' }, TODAY)).toBeNull();
    expect(
      getSupplyEstimate({ ...med, supply_counted_on: null }, TODAY)
    ).toBeNull();
  });
});
