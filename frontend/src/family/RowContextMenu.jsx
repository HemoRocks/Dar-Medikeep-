/**
 * FAMILY (G4): right-click (or Shift+F10 / the Menu key) on a record row
 * opens View, Edit, Delete at the pointer. Arrow keys move, Enter picks,
 * Esc or a click elsewhere closes it.
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { IconEdit, IconEye, IconTrash } from '@tabler/icons-react';

const MENU_WIDTH = 200;

export default function RowContextMenu({ at, items, onClose }) {
  const { t } = useTranslation('family');
  const ref = useRef(null);

  useEffect(() => {
    if (!at) return undefined;
    ref.current?.querySelector('button:not(:disabled)')?.focus();
    const close = e => {
      if (!ref.current?.contains(e.target)) onClose();
    };
    const onKey = e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [at, onClose]);

  if (!at || items.length === 0) return null;

  const left = Math.max(8, Math.min(at.x, window.innerWidth - MENU_WIDTH - 8));
  const top = Math.max(
    8,
    Math.min(at.y, window.innerHeight - items.length * 48 - 24)
  );

  const onMenuKey = e => {
    const buttons = [...ref.current.querySelectorAll('button:not(:disabled)')];
    const i = buttons.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      buttons[(i + step + buttons.length) % buttons.length]?.focus();
    } else if (e.key === 'Tab') {
      onClose();
    }
  };

  const icons = { view: IconEye, edit: IconEdit, delete: IconTrash };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={t('rowMenu.label')}
      className="dar-row-menu"
      style={{ left, top, width: MENU_WIDTH }}
      onKeyDown={onMenuKey}
    >
      {items.map(item => {
        const Icon = icons[item.id];
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            data-danger={item.id === 'delete' || undefined}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            <Icon size={18} stroke={1.6} aria-hidden="true" />
            {t(`rowMenu.${item.id}`)}
          </button>
        );
      })}
    </div>,
    document.body
  );
}
