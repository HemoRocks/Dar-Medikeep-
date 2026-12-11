/**
 * StatusBadge component for medical entities
 * Provides consistent status display across all medical pages using Mantine Badge
 */

import { Badge } from '@mantine/core';
import { useTranslation } from 'react-i18next'; // FAMILY
import {
  IconAlertTriangle,
  IconCheck,
  IconCircleDashed,
  IconClock,
  IconPlayerPause,
} from '@tabler/icons-react'; // FAMILY

// FAMILY: Dar status tags (spec "Status tag"): calm tone + line icon + word,
// never colour alone. ok = going well, due = needs attention soon,
// later = finished or inactive, alert = act now.
const DAR_TONE = {
  green: 'ok',
  yellow: 'due',
  orange: 'due',
  red: 'alert',
  gray: 'later',
  blue: 'later',
  cyan: 'later',
};
const QUIET = [
  'stopped',
  'cancelled',
  'inactive',
  'completed',
  'planned',
  'ordered',
];
const TONE_ICON = {
  ok: IconCheck,
  due: IconClock,
  later: IconCircleDashed,
  alert: IconAlertTriangle,
};
export function darTone(status, color) {
  const s = String(status || '').toLowerCase();
  if (QUIET.includes(s)) return 'later';
  if (s === 'on-hold') return 'due';
  return DAR_TONE[color] || 'later';
}

const StatusBadge = ({
  status,
  size = 'md',
  className = '',
  showIcon = false,
  color, // Legacy prop for backward compatibility
  variant = 'light',
  ...props
}) => {
  const { t } = useTranslation('family'); // FAMILY: labels were English only
  if (!status) return null;

  const getStatusConfig = status => {
    const configs = {
      // Common statuses
      active: { icon: '🟢', label: 'Active', color: 'green' },
      inactive: { icon: '⚪', label: 'Inactive', color: 'gray' },
      completed: { icon: '✅', label: 'Completed', color: 'blue' },
      cancelled: { icon: '❌', label: 'Cancelled', color: 'red' },
      pending: { icon: '⏳', label: 'Pending', color: 'yellow' },

      // Medical condition statuses
      resolved: { icon: '✅', label: 'Resolved', color: 'green' },
      chronic: { icon: '🔄', label: 'Chronic', color: 'orange' },

      // Treatment statuses
      planned: { icon: '📋', label: 'Planned', color: 'blue' },
      'on-hold': { icon: '⏸️', label: 'On Hold', color: 'yellow' },

      // Medication statuses
      stopped: { icon: '⏹️', label: 'Stopped', color: 'red' },

      // Allergy severity
      severe: { icon: '🔴', label: 'Severe', color: 'red' },
      moderate: { icon: '🟡', label: 'Moderate', color: 'yellow' },
      mild: { icon: '🟢', label: 'Mild', color: 'green' },

      // Lab result statuses
      normal: { icon: '✅', label: 'Normal', color: 'green' },
      abnormal: { icon: '⚠️', label: 'Abnormal', color: 'yellow' },
      critical: { icon: '🔴', label: 'Critical', color: 'red' },

      // Procedure outcome statuses (abnormal and pending reuse existing configs above)
      successful: { icon: '✅', label: 'Successful', color: 'green' },
      complications: { icon: '⚠️', label: 'Complications', color: 'red' },
      inconclusive: { icon: '❓', label: 'Inconclusive', color: 'yellow' },

      // General statuses
      scheduled: { icon: '📅', label: 'Scheduled', color: 'blue' },
      in_progress: { icon: '🔄', label: 'In Progress', color: 'blue' },
      'in-progress': { icon: '🔄', label: 'In Progress', color: 'blue' },
      ordered: { icon: '📋', label: 'Ordered', color: 'cyan' },
    };

    return (
      configs[status?.toLowerCase()] || {
        icon: '❓',
        label: status,
        color: 'gray',
      }
    );
  };

  const baseConfig = getStatusConfig(status);
  const statusConfig = {
    ...baseConfig,
    label: t(`badge.${status?.toLowerCase()}`, baseConfig.label),
  };

  // Use legacy color prop if provided, otherwise use status-based color
  const badgeColor = color || statusConfig.color;

  // FAMILY: Dar tone with an icon, unless a caller asked for a colour.
  if (!color) {
    const tone = darTone(status, statusConfig.color);
    const ToneIcon =
      status?.toLowerCase() === 'on-hold' ? IconPlayerPause : TONE_ICON[tone];
    return (
      <Badge
        variant="light"
        size={size}
        className={`dar-status dar-status-${tone} ${className}`.trim()}
        leftSection={<ToneIcon size={15} stroke={2} aria-hidden="true" />}
        {...props}
      >
        {statusConfig.label}
      </Badge>
    );
  }

  return (
    <Badge
      variant={variant}
      color={badgeColor}
      size={size}
      className={className}
      {...props}
    >
      {showIcon && statusConfig.icon && (
        <span
          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
        >
          <span>{statusConfig.icon}</span>
          <span>{statusConfig.label}</span>
        </span>
      )}
      {!showIcon && statusConfig.label}
    </Badge>
  );
};

export default StatusBadge;
