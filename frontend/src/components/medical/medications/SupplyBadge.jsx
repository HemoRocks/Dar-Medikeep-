import PropTypes from 'prop-types';
import { Badge } from '@mantine/core';
import { IconPill } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { getSupplyEstimate } from '../../../utils/medicationSupply';

/** "N days left" badge; orange at or below the refill threshold, red when out. */
const SupplyBadge = ({ medication, size = 'sm' }) => {
  const { t } = useTranslation('medical');
  const estimate = getSupplyEstimate(medication);
  if (!estimate) return null;

  const color =
    estimate.daysLeft <= 0 ? 'red' : estimate.low ? 'orange' : 'gray';
  const label =
    estimate.daysLeft <= 0
      ? t('medications.refill.badgeOut', 'Out, refill now')
      : t('medications.refill.badgeDaysLeft', {
          count: estimate.daysLeft,
          defaultValue: '{{count}} days left',
        });

  return (
    <Badge
      variant="light"
      color={color}
      size={size}
      leftSection={<IconPill size={12} />}
      data-testid="supply-badge"
    >
      {label}
    </Badge>
  );
};

SupplyBadge.propTypes = {
  medication: PropTypes.object.isRequired,
  size: PropTypes.string,
};

export default SupplyBadge;
