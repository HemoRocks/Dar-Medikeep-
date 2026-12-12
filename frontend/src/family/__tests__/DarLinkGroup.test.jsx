import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { IconPill, IconSettings } from '@tabler/icons-react';
import DarLinkGroup from '../DarLinkGroup';

describe('DarLinkGroup', () => {
  it('renders a titled list of real links with hints and a quiet row', () => {
    render(
      <MemoryRouter>
        <DarLinkGroup
          title="Everyday"
          items={[
            {
              title: 'Medicines',
              hint: 'What is taken and when',
              icon: IconPill,
              link: '/medications',
            },
            {
              title: 'Admin dashboard',
              icon: IconSettings,
              link: '/admin',
              quiet: true,
            },
          ]}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { name: 'Everyday' })).toBeTruthy();
    const med = screen.getByRole('link', { name: /Medicines/ });
    expect(med.getAttribute('href')).toBe('/medications');
    expect(screen.getByText('What is taken and when')).toBeTruthy();
    const admin = screen.getByRole('link', { name: /Admin dashboard/ });
    expect(admin.className).toContain('is-quiet');
    expect(admin.className).toContain('no-hint');
  });
});
