import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core'; // FAMILY: choices use the app's dropdown (DarSelect)

import FieldRenderer from '../FieldRenderer';

vi.mock('react-i18next', () => {
  const t = (key: string, fallback?: string) =>
    typeof fallback === 'string' ? fallback : key;
  return { useTranslation: () => ({ t }) };
});

const renderChoiceField = (choices: string[], onFieldChange = vi.fn()) =>
  render(
    <MantineProvider>
      <FieldRenderer
        field={{
          name: 'donation_type',
          type: 'string',
          nullable: false,
          primary_key: false,
          choices,
        }}
        value=""
        modelName="blood_donation"
        onFieldChange={onFieldChange}
      />
    </MantineProvider>
  );

describe('FieldRenderer choice labels', () => {
  test('replaces every underscore and hyphen with a space', () => {
    const onFieldChange = vi.fn();
    renderChoiceField(
      ['double_red_cells', 'life-threatening', 'in-progress'],
      onFieldChange
    );
    // FAMILY: open the app's dropdown instead of reading native <option>s
    fireEvent.click(screen.getByRole('textbox'));

    fireEvent.click(screen.getByRole('option', { name: 'Double red cells' }));
    expect(onFieldChange).toHaveBeenCalledWith(
      'donation_type',
      'double_red_cells'
    );
    fireEvent.click(screen.getByRole('textbox'));
    expect(
      screen.getByRole('option', { name: 'Life threatening' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'In progress' })
    ).toBeInTheDocument();
  });
});
