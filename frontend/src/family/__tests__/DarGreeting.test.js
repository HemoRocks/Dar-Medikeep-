import { describe, expect, it } from 'vitest';
import { greetingKey, todayLabel } from '../DarGreeting';

describe('DarGreeting helpers', () => {
  it('picks the greeting by hour', () => {
    expect(greetingKey(6)).toBe('morning');
    expect(greetingKey(13)).toBe('afternoon');
    expect(greetingKey(21)).toBe('evening');
  });

  it('writes the date DD/MM/YYYY with Western digits in Arabic too', () => {
    const d = new Date(2026, 11, 3, 9);
    expect(todayLabel(d, 'en').date).toBe('03/12/2026');
    expect(todayLabel(d, 'ar').date).toBe('03/12/2026');
    expect(todayLabel(d, 'en').weekday).toBe('Thursday');
  });
});
