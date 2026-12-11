import { describe, expect, it } from 'vitest';
import { isActivePath, sidebarSections } from '../DarSidebar';

describe('DarSidebar', () => {
  it('marks Home active on / and /dashboard only', () => {
    expect(isActivePath('/dashboard', '/')).toBe(true);
    expect(isActivePath('/dashboard', '/medications')).toBe(false);
    expect(isActivePath('/medications', '/medications/12')).toBe(true);
  });

  it('keeps every other page, without the pinned four or settings', () => {
    const ids = sidebarSections(false).flatMap(g => g.items.map(i => i.id));
    expect(ids).toContain('lab-results');
    expect(ids).toContain('visits');
    expect(ids).not.toContain('medications');
    expect(ids).not.toContain('calendar');
    expect(ids).not.toContain('practitioners');
    expect(ids).not.toContain('settings');
    expect(sidebarSections(true).some(g => g.key === 'admin')).toBe(true);
  });
});
