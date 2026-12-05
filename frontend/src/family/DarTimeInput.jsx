/**
 * FAMILY: time field without the browser's own time control.
 *
 * Mantine's TimeInput is a native <input type="time">. In Arabic it needs
 * the ص/م marker typed as well, so typing "09:30" left the field empty and
 * appointment and reminder times could not be set. TimePicker is drawn by
 * Mantine, takes "09:30" directly and offers a dropdown of hours/minutes.
 * Values stay "HH:mm" strings, the same as before.
 */
import PropTypes from 'prop-types';
import { TimePicker } from '@mantine/dates';

export default function DarTimeInput({ value, onValueChange, ...props }) {
  return (
    <TimePicker
      {...props}
      dir="ltr"
      format="24h"
      withDropdown
      value={value || ''}
      onChange={next => onValueChange(next || '')}
      popoverProps={{ withinPortal: true, zIndex: 3000 }}
    />
  );
}

DarTimeInput.propTypes = {
  value: PropTypes.string,
  onValueChange: PropTypes.func.isRequired,
};
