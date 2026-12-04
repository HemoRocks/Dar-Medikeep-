/**
 * FAMILY: Settings > Security > Passkeys. Add a passkey on this device, see
 * the ones already added, remove one. Server side: app/family/passkeys.py.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Group, Stack, Text } from '@mantine/core';
import { IconFingerprint, IconTrash } from '@tabler/icons-react';
import { notifyError, notifySuccess } from '../utils/notifyTranslated';
import confirmDialog from './confirmDialog';
import {
  addPasskey,
  deletePasskey,
  listPasskeys,
  passkeysSupported,
} from './passkeys';

const formatDate = (iso, language) => {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat(language, {
      dateStyle: 'medium',
      numberingSystem: 'latn',
    }).format(new Date(`${iso}Z`.replace(/Z+$/, 'Z')));
  } catch {
    return iso.slice(0, 10);
  }
};

export default function PasskeySettings() {
  const { t, i18n } = useTranslation('family');
  const [passkeys, setPasskeys] = useState([]);
  const [busy, setBusy] = useState(false);
  const supported = passkeysSupported();

  const load = useCallback(async () => {
    try {
      const rows = await listPasskeys();
      setPasskeys(Array.isArray(rows) ? rows : []);
    } catch {
      setPasskeys([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async () => {
    setBusy(true);
    try {
      await addPasskey();
      notifySuccess('family:passkeys.added');
      await load();
    } catch (err) {
      if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') return;
      const code = err?.errorCode;
      notifyError(
        err?.name === 'InvalidStateError' || code === 'PASSKEY_EXISTS'
          ? 'family:passkeys.exists'
          : code === 'PASSKEY_NOT_AVAILABLE'
            ? 'family:passkeys.needsHttps'
            : 'family:passkeys.failed'
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async passkey => {
    const ok = await confirmDialog(
      t('passkeys.removeConfirm', { name: passkey.name }),
      { okLabel: t('passkeys.remove') }
    );
    if (!ok) return;
    try {
      await deletePasskey(passkey.id);
      notifySuccess('family:passkeys.removed');
      await load();
    } catch {
      notifyError('family:passkeys.failed');
    }
  };

  return (
    <div className="settings-option dar-passkeys">
      <div className="settings-option-info">
        <div className="settings-option-title">{t('passkeys.title')}</div>
        <div className="settings-option-description">
          {supported
            ? t('passkeys.intro')
            : window.isSecureContext
              ? t('passkeys.unsupported')
              : t('passkeys.needsHttps')}
        </div>
        {passkeys.length > 0 && (
          <Stack gap="xs" mt="sm">
            {passkeys.map(p => (
              <Group key={p.id} justify="space-between" wrap="nowrap" gap="sm">
                <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                  <IconFingerprint size={22} stroke={1.6} aria-hidden="true" />
                  <div style={{ minWidth: 0 }}>
                    <Text fw={600} truncate>
                      {p.name}
                    </Text>
                    <Text size="sm" c="dimmed">
                      {t('passkeys.added_on', {
                        date: formatDate(p.created_at, i18n.language),
                      })}
                      {p.last_used_at
                        ? ` · ${t('passkeys.lastUsed', {
                            date: formatDate(p.last_used_at, i18n.language),
                          })}`
                        : ''}
                    </Text>
                  </div>
                </Group>
                <Button
                  variant="subtle"
                  color="red"
                  leftSection={<IconTrash size={16} />}
                  onClick={() => remove(p)}
                >
                  {t('passkeys.remove')}
                </Button>
              </Group>
            ))}
          </Stack>
        )}
      </div>
      {supported && (
        <div className="settings-option-control">
          <Button
            variant="outline"
            leftSection={<IconFingerprint size={18} />}
            onClick={add}
            loading={busy}
          >
            {busy ? t('passkeys.adding') : t('passkeys.add')}
          </Button>
        </div>
      )}
    </div>
  );
}
