/**
 * FAMILY: family calendar.
 *
 * Shows every family member's visits (MediKeep "encounters") on one month
 * calendar. Tapping an appointment opens upstream's visit view, which already
 * holds the visit notes and the links to lab results, treatments, procedures,
 * medications and more. No new tables: appointments are ordinary visits.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import {
  Badge,
  Box,
  Button,
  Chip,
  Container,
  Group,
  Loader,
  Menu,
  Paper,
  ScrollArea,
  Stack,
  Text,
  UnstyledButton,
} from '@mantine/core';
import { Calendar } from '@mantine/dates';
import {
  IconCalendarPlus,
  IconClock,
  IconMapPin,
  IconNotes,
  IconStethoscope,
} from '@tabler/icons-react';

import { PageHeader } from '../../components';
import VisitViewModal from '../../components/medical/visits/VisitViewModal';
import { apiService } from '../../services/api';
import patientApi from '../../services/api/patientApi';
import {
  useCacheManager,
  useCurrentPatient,
  usePractitioners,
} from '../../hooks/useGlobalData';
import { useDateFormat } from '../../hooks/useDateFormat';
import logger from '../../services/logger';
import AppointmentCreateDialog from './AppointmentCreateDialog';
import './familyCalendar.css';

// One colour per family member, in the order the patient list returns them.
const MEMBER_COLORS = ['blue', 'pink', 'teal', 'orange', 'grape', 'lime', 'cyan', 'red'];

const toDay = value => (value ? String(value).slice(0, 10) : '');

const sortByDateTime = (a, b) =>
  `${toDay(a.date)} ${a.visit_time || '99'}`.localeCompare(
    `${toDay(b.date)} ${b.visit_time || '99'}`
  );

const memberName = p =>
  [p?.first_name, p?.last_name].filter(Boolean).join(' ') || `#${p?.id}`;

const FamilyCalendar = () => {
  const { t } = useTranslation(['family', 'common']);
  const navigate = useNavigate();
  const { formatDate, formatLongDate } = useDateFormat();
  const { patient: currentPatient } = useCurrentPatient();
  const { setCurrentPatient, invalidateAll, refreshPatient } = useCacheManager();
  const { practitioners } = usePractitioners();

  const [members, setMembers] = useState([]);
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('all');
  const [month, setMonth] = useState(dayjs().format('YYYY-MM-DD'));
  const [selectedDay, setSelectedDay] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [conditions, setConditions] = useState([]);
  const [creating, setCreating] = useState(null); // { patientId, date }

  const colorFor = useCallback(
    patientId => {
      const idx = members.findIndex(m => m.id === patientId);
      return MEMBER_COLORS[(idx < 0 ? 0 : idx) % MEMBER_COLORS.length];
    },
    [members]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await patientApi.getAccessiblePatients('view');
      const list = res?.patients || [];
      setMembers(list);
      const perMember = await Promise.all(
        list.map(p =>
          apiService
            .getPatientEncounters(p.id)
            .then(rows => (Array.isArray(rows) ? rows : []))
            .catch(() => [])
        )
      );
      setVisits(
        perMember
          .flatMap((rows, i) => rows.map(v => ({ ...v, patient_id: v.patient_id ?? list[i].id })))
          .sort(sortByDateTime)
      );
    } catch (err) {
      logger.error('family_calendar_load_failed', {
        message: 'Failed to load family calendar',
        error: err?.message,
        component: 'FamilyCalendar',
      });
      setError(t('family:calendar.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(
    () =>
      filter === 'all' ? visits : visits.filter(v => String(v.patient_id) === filter),
    [visits, filter]
  );

  const byDay = useMemo(() => {
    const map = new Map();
    shown.forEach(v => {
      const d = toDay(v.date);
      if (!map.has(d)) map.set(d, []);
      map.get(d).push(v);
    });
    return map;
  }, [shown]);

  const today = dayjs().format('YYYY-MM-DD');
  const listForPanel = selectedDay
    ? byDay.get(selectedDay) || []
    : shown.filter(v => toDay(v.date) >= today).slice(0, 15);

  // Linked records, edit and navigation all act on the active patient, so make
  // the appointment's family member active before opening it.
  const ensureActive = useCallback(
    async patientId => {
      if (!patientId || currentPatient?.id === patientId) return;
      const switched = await patientApi.switchActivePatient(patientId);
      setCurrentPatient(switched);
      invalidateAll();
      refreshPatient();
    },
    [currentPatient?.id, setCurrentPatient, invalidateAll, refreshPatient]
  );

  const openVisit = async visit => {
    try {
      await ensureActive(visit.patient_id);
      const conds = await apiService
        .getPatientConditions(visit.patient_id)
        .catch(() => []);
      setConditions(Array.isArray(conds) ? conds : []);
      setViewing(visit);
    } catch (err) {
      logger.error('family_calendar_open_failed', {
        message: 'Failed to open appointment',
        error: err?.message,
        component: 'FamilyCalendar',
      });
    }
  };

  const startCreate = async patientId => {
    await ensureActive(patientId);
    setCreating({ patientId, date: selectedDay || today });
  };

  const defaultCreateTarget =
    filter !== 'all' ? Number(filter) : currentPatient?.id || members[0]?.id;

  const renderDay = date => {
    const day = dayjs(date).date();
    const items = byDay.get(toDay(date)) || [];
    const colors = [...new Set(items.map(v => colorFor(v.patient_id)))].slice(0, 3);
    return (
      <div className="fh-cal-day">
        <span>{day}</span>
        {colors.length > 0 && (
          <span className="fh-cal-dots">
            {colors.map(c => (
              <span key={c} className="fh-dot" style={{ background: `var(--mantine-color-${c}-6)` }} />
            ))}
          </span>
        )}
      </div>
    );
  };

  return (
    <Container size="sm" px={{ base: 12, sm: 'md' }} py="md" className="fh-calendar">
      <PageHeader title={t('family:calendar.title')} icon="🗓️" />

      <Stack gap="md" mt="md">
        <ScrollArea type="never" offsetScrollbars={false}>
          <Chip.Group multiple={false} value={filter} onChange={setFilter}>
            <Group gap={8} wrap="nowrap">
              <Chip value="all" radius="xl" variant="light">
                {t('family:calendar.everyone')}
              </Chip>
              {members.map(m => (
                <Chip key={m.id} value={String(m.id)} radius="xl" variant="light" color={colorFor(m.id)}>
                  {m.first_name || memberName(m)}
                </Chip>
              ))}
            </Group>
          </Chip.Group>
        </ScrollArea>

        <Paper p="sm" className="fh-cal-month">
          <Calendar
            static
            date={month}
            onDateChange={setMonth}
            size="md"
            getDayProps={date => ({
              selected: selectedDay === toDay(date),
              onClick: () => setSelectedDay(selectedDay === toDay(date) ? null : toDay(date)),
            })}
            renderDay={renderDay}
          />
        </Paper>

        <Group justify="space-between" align="center">
          <Text fw={700} size="lg">
            {selectedDay
              ? formatLongDate
                ? formatLongDate(selectedDay)
                : formatDate(selectedDay)
              : t('family:calendar.upcoming')}
          </Text>
          <Group gap={6}>
            {selectedDay && (
              <Button variant="subtle" size="compact-sm" onClick={() => setSelectedDay(null)}>
                {t('family:calendar.showUpcoming')}
              </Button>
            )}
            {filter === 'all' && members.length > 1 ? (
              <Menu position="bottom-end">
                <Menu.Target>
                  <Button leftSection={<IconCalendarPlus size={18} />} size="sm">
                    {t('family:calendar.addAppointment')}
                  </Button>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Label>{t('family:calendar.pickMember')}</Menu.Label>
                  {members.map(m => (
                    <Menu.Item
                      key={m.id}
                      leftSection={<Box className="fh-dot" bg={`var(--mantine-color-${colorFor(m.id)}-6)`} />}
                      onClick={() => startCreate(m.id)}
                    >
                      {memberName(m)}
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>
            ) : (
              <Button
                leftSection={<IconCalendarPlus size={18} />}
                size="sm"
                disabled={!defaultCreateTarget}
                onClick={() => startCreate(defaultCreateTarget)}
              >
                {t('family:calendar.addAppointment')}
              </Button>
            )}
          </Group>
        </Group>

        {loading ? (
          <Group justify="center" py="xl">
            <Loader />
          </Group>
        ) : error ? (
          <Text c="red">{error}</Text>
        ) : listForPanel.length === 0 ? (
          <Text c="dimmed">
            {selectedDay ? t('family:calendar.noneOnDay') : t('family:calendar.noUpcoming')}
          </Text>
        ) : (
          <Stack gap="sm">
            {listForPanel.map(v => {
              const member = members.find(m => m.id === v.patient_id);
              const color = colorFor(v.patient_id);
              const doctor = practitioners?.find(p => p.id === v.practitioner_id);
              return (
                <UnstyledButton key={`${v.patient_id}-${v.id}`} onClick={() => openVisit(v)}>
                  <Paper p="md" className="fh-appt" style={{ '--fh-appt-color': `var(--mantine-color-${color}-6)` }}>
                    <Group justify="space-between" wrap="nowrap" align="flex-start">
                      <Stack gap={4} style={{ minWidth: 0 }}>
                        <Text fw={700} lineClamp={1}>
                          {v.reason}
                        </Text>
                        <Group gap={10} c="dimmed" wrap="wrap">
                          <Group gap={4}>
                            <IconClock size={14} />
                            <Text size="sm">
                              {!selectedDay && `${formatDate(v.date)} · `}
                              {v.visit_time ? v.visit_time.slice(0, 5) : t('family:calendar.allDay')}
                            </Text>
                          </Group>
                          {doctor && (
                            <Group gap={4}>
                              <IconStethoscope size={14} />
                              <Text size="sm" lineClamp={1}>{doctor.name}</Text>
                            </Group>
                          )}
                          {v.location && (
                            <Group gap={4}>
                              <IconMapPin size={14} />
                              <Text size="sm" lineClamp={1}>{v.location}</Text>
                            </Group>
                          )}
                        </Group>
                        {v.notes && (
                          <Group gap={4} c="dimmed" wrap="nowrap">
                            <IconNotes size={14} style={{ flexShrink: 0 }} />
                            <Text size="sm" lineClamp={1}>{v.notes}</Text>
                          </Group>
                        )}
                      </Stack>
                      {member && (
                        <Badge color={color} variant="light" style={{ flexShrink: 0 }}>
                          {member.first_name || memberName(member)}
                        </Badge>
                      )}
                    </Group>
                  </Paper>
                </UnstyledButton>
              );
            })}
          </Stack>
        )}
      </Stack>

      {viewing && (
        <VisitViewModal
          isOpen
          onClose={() => setViewing(null)}
          visit={viewing}
          onEdit={visit => navigate(`/visits?view=${visit.id}`)}
          practitioners={practitioners || []}
          conditions={conditions}
          navigate={navigate}
          patientId={viewing.patient_id}
        />
      )}

      {creating && (
        <AppointmentCreateDialog
          patientId={creating.patientId}
          date={creating.date}
          onClose={() => setCreating(null)}
          onCreated={() => {
            load();
          }}
        />
      )}
    </Container>
  );
};

export default FamilyCalendar;
