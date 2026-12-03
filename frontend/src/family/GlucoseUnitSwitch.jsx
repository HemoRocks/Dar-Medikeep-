/**
 * FAMILY: pick the unit the meter shows, under the blood glucose field.
 */
import { SegmentedControl } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { MGDL, MMOL } from './glucose';

export default function GlucoseUnitSwitch({ value, onChange }) {
  const { t } = useTranslation('family');
  return (
    <SegmentedControl
      mt={6}
      size="sm"
      fullWidth
      value={value}
      onChange={onChange}
      aria-label={t('glucose.unitLabel')}
      data={[
        { value: MMOL, label: MMOL },
        { value: MGDL, label: MGDL },
      ]}
    />
  );
}
