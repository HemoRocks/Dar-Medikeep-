/**
 * FAMILY (G4): global keyboard shortcuts and the "?" help list.
 * Pages opt in to "n" by marking their main add button
 * data-shortcut="new"; the search box carries data-shortcut="search".
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Kbd, Modal, Table } from '@mantine/core';
import { useAuth } from '../contexts/AuthContext';
import {
  SEQUENCE_TIMEOUT_MS,
  blockingDialogOpen,
  resolveShortcut,
} from './shortcuts';

const HELP_ROWS = [
  { keys: ['/'], labelKey: 'shortcuts.search' },
  { keys: ['n'], labelKey: 'shortcuts.new' },
  { keys: ['g', 'd'], labelKey: 'shortcuts.dashboard' },
  { keys: ['g', 'm'], labelKey: 'shortcuts.medicines' },
  { keys: ['g', 'c'], labelKey: 'shortcuts.calendar' },
  { keys: ['g', 'l'], labelKey: 'shortcuts.labs' },
  { keys: ['g', 'v'], labelKey: 'shortcuts.visits' },
  { keys: ['g', 's'], labelKey: 'shortcuts.settings' },
  { keys: ['Esc'], labelKey: 'shortcuts.close' },
  { keys: ['Shift', 'F10'], labelKey: 'shortcuts.menu' },
  { keys: ['?'], labelKey: 'shortcuts.help' },
];

export default function KeyboardShortcuts() {
  const navigate = useNavigate();
  const { t } = useTranslation('family');
  const { isAuthenticated } = useAuth();
  const [helpOpen, setHelpOpen] = useState(false);
  const pendingG = useRef(false);
  const timer = useRef(null);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const onKey = event => {
      if (blockingDialogOpen()) return;
      const result = resolveShortcut(event, pendingG.current);
      clearTimeout(timer.current);
      pendingG.current = result.pendingG;
      if (result.pendingG) {
        timer.current = setTimeout(() => {
          pendingG.current = false;
        }, SEQUENCE_TIMEOUT_MS);
      }
      switch (result.action) {
        case 'go':
          event.preventDefault();
          navigate(result.path);
          break;
        case 'search': {
          const box = // The page's own filter box first, else the global search.
            document.querySelector('[data-shortcut="search-page"]') ||
            document.querySelector('[data-shortcut="search"]');
          const input = box?.matches('input')
            ? box
            : box?.querySelector('input');
          if (input) {
            event.preventDefault();
            input.focus();
          }
          break;
        }
        case 'new': {
          const btn = document.querySelector(
            '[data-shortcut="new"]:not(:disabled)'
          );
          if (btn) {
            event.preventDefault();
            btn.click();
          }
          break;
        }
        case 'help':
          event.preventDefault();
          setHelpOpen(true);
          break;
        default:
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      clearTimeout(timer.current);
    };
  }, [isAuthenticated, navigate]);

  return (
    <Modal
      opened={helpOpen}
      onClose={() => setHelpOpen(false)}
      title={t('shortcuts.title')}
      size="md"
      zIndex={3000}
    >
      <Table verticalSpacing="sm" aria-label={t('shortcuts.title')}>
        <Table.Tbody>
          {HELP_ROWS.map(row => (
            <Table.Tr key={row.labelKey}>
              <Table.Td>{t(row.labelKey)}</Table.Td>
              <Table.Td
                style={{ textAlign: 'end', whiteSpace: 'nowrap' }}
                dir="ltr"
              >
                {row.keys.map((k, i) => (
                  <span key={k}>
                    {i > 0 && ' '}
                    <Kbd>{k}</Kbd>
                  </span>
                ))}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Modal>
  );
}
