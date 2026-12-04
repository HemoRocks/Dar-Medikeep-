/**
 * FAMILY: drop-in for a plain <select>, drawn with the app's own dropdown
 * (Mantine Select) instead of the browser's native list.
 *
 *   <DarSelect name="role" value={v} onChange={handleChange}
 *              options={[{ value: 'user', label: 'User' }]} />
 *
 * onChange receives a { target: { name, value } } object, like a native
 * select's change event, so existing handlers keep working.
 */
import PropTypes from 'prop-types';
import { Select } from '@mantine/core';

export default function DarSelect({
  name,
  value,
  onChange,
  options,
  id,
  disabled,
  required,
  placeholder,
  className,
  'aria-label': ariaLabel,
}) {
  const data = options.map(o =>
    typeof o === 'object'
      ? { value: String(o.value), label: String(o.label ?? o.value) }
      : { value: String(o), label: String(o) }
  );
  return (
    <Select
      id={id}
      name={name}
      className={className}
      data={data}
      value={value === undefined || value === null ? null : String(value)}
      onChange={next =>
        onChange?.({
          target: { name, value: next ?? '' },
          currentTarget: { name, value: next ?? '' },
        })
      }
      disabled={disabled}
      required={required}
      placeholder={placeholder}
      allowDeselect={false}
      checkIconPosition="right"
      withCheckIcon
      maxDropdownHeight="40vh"
      // Above dialogs (Mantine modals sit at 200; some forms raise theirs),
      // so the list is never cut off by a dialog's edge.
      comboboxProps={{ withinPortal: true, zIndex: 4000 }}
      aria-label={ariaLabel}
    />
  );
}

DarSelect.propTypes = {
  name: PropTypes.string,
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  onChange: PropTypes.func,
  options: PropTypes.arrayOf(
    PropTypes.oneOfType([
      PropTypes.string,
      PropTypes.number,
      PropTypes.shape({
        value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
        label: PropTypes.node,
      }),
    ])
  ).isRequired,
  id: PropTypes.string,
  disabled: PropTypes.bool,
  required: PropTypes.bool,
  placeholder: PropTypes.string,
  className: PropTypes.string,
  'aria-label': PropTypes.string,
};
