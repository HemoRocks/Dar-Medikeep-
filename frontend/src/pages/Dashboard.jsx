import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Container,
  Grid,
  Card,
  Text,
  Group,
  Stack,
  Badge,
  Paper,
  SimpleGrid,
  ThemeIcon,
  Progress,
  Box,
  Flex,
  Tooltip,
  useMantineColorScheme,
} from '@mantine/core';
import {
  IconStethoscope,
  IconFlask,
  IconPill,
  IconHeartbeat,
  IconVaccine,
  IconClipboardList,
  IconAlertTriangle,
  IconBrain,
  IconMedicalCross,
  IconCalendarEvent,
  IconFileExport,
  IconUser,
  IconBuilding,
  IconSettings,
  IconChevronRight,
  IconAlertCircle,
  IconPhoneCall,
  IconUsers,
  IconShield,
  IconBandage,
  IconDeviceDesktop,
  IconDroplet,
  IconBodyScan,
} from '@tabler/icons-react';
import { PageHeader } from '../components';
import { PatientSelector } from '../components/medical';
// FAMILY: ask for real details while registration's placeholders remain
import AboutYouPrompt from '../family/AboutYouPrompt';
import { GlobalSearch } from '../components/common';
import { InvitationNotifications } from '../components/dashboard';
import AgentLabel from '../components/shared/AgentLabel';
import { apiService } from '../services/api';
import frontendLogger from '../services/frontendLogger';
import { timezoneService } from '../services/timezoneService';
import { useAuth } from '../contexts/AuthContext';
import { isUserAdmin } from '../utils/authUtils';
import { useViewport } from '../hooks/useViewport';
import { useCurrentPatient, useCacheManager } from '../hooks/useGlobalData';
import { useDateFormat } from '../hooks/useDateFormat';
import {
  getActivityNavigationUrl,
  getActivityIcon,
  getActionBadgeColor,
  getActionIcon,
  isActivityClickable,
} from '../utils/activityNavigation';
import AppName from '../family/AppName'; // FAMILY
import DarGreeting from '../family/DarGreeting'; // FAMILY
import TodayDoses from '../family/doses/TodayDoses'; // FAMILY
import DarLinkGroup from '../family/DarLinkGroup'; // FAMILY
import { usePatientPermissions } from '../hooks/usePatientPermissions'; // FAMILY
import { activityAction, activityText, utcTime } from '../family/activityText'; // FAMILY

const Dashboard = () => {
  const navigate = useNavigate();
  const { t } = useTranslation(['navigation', 'common', 'shared']);
  const { formatDateTime } = useDateFormat();
  const { isViewOnly } = usePatientPermissions(); // FAMILY
  const { colorScheme } = useMantineColorScheme();
  const { isMobile } = useViewport();
  const { user: authUser } = useAuth();

  // Using global state for patient data
  const { patient: currentPatient, loading: patientLoading } =
    useCurrentPatient();
  const { refreshPatient, invalidateAll, setCurrentPatient } =
    useCacheManager();

  const [recentActivity, setRecentActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [dashboardStats, setDashboardStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  // Admin status is derived from AuthContext user (populated from /users/me),
  // not decoded client-side from the JWT — the cookie-auth flow stores the
  // token in an HttpOnly cookie that JS cannot read.
  const isAdmin = isUserAdmin(authUser);
  const [patientSelectorLoading, setPatientSelectorLoading] = useState(false);
  const [initialLoadComplete, setInitialLoadComplete] = useState(false);
  const [lastActivityUpdate, setLastActivityUpdate] = useState(null);

  // Combine loading states - only show full loading screen during initial load
  const loading =
    (patientLoading || activityLoading || statsLoading) && !initialLoadComplete;

  useEffect(() => {
    const loadInitialData = async () => {
      await Promise.all([fetchRecentActivity(), fetchDashboardStats()]);
      setInitialLoadComplete(true);
    };
    loadInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initial load runs once on mount; fetchers are stable in component scope
  }, []);

  // Note: currentPatient is now managed by useCurrentPatient hook
  // No need for local state management

  // Refresh dashboard stats when active patient changes
  useEffect(() => {
    if (currentPatient?.id && initialLoadComplete) {
      fetchDashboardStats();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-fetch on patient/load state change; fetchDashboardStats is stable in component scope
  }, [currentPatient?.id, initialLoadComplete]);

  // Refresh recent activity when active patient changes
  useEffect(() => {
    if (currentPatient?.id && initialLoadComplete) {
      fetchRecentActivity();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-fetch on patient/load state change; fetchRecentActivity is stable in component scope
  }, [currentPatient?.id, initialLoadComplete]);

  // Auto-refresh recent activity every 30 seconds to catch new updates
  useEffect(() => {
    const interval = setInterval(() => {
      // The only unattended caller. The mount load and the patient-change
      // effect below share this function and must still eject on a 401.
      fetchRecentActivity(null, { background: true });
    }, 30000); // 30 seconds

    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart interval only when patient changes; fetchRecentActivity is stable in component scope
  }, [currentPatient]);

  const handlePatientChange = async newPatient => {
    // Prevent infinite loops by checking if patient actually changed
    if (currentPatient?.id === newPatient?.id) {
      return;
    }

    frontendLogger.logInfo('Patient switched from dashboard', {
      component: 'Dashboard',
      newPatientId: newPatient?.id,
      patientName: newPatient
        ? `${newPatient.first_name} ${newPatient.last_name}`
        : null,
    });

    // Show loading state for patient selector during switch
    setPatientSelectorLoading(true);

    // Update local state
    setCurrentPatient(newPatient);

    // Invalidate all caches to force refresh of all medical data for new patient
    invalidateAll();
    refreshPatient();

    // Dashboard data will be refreshed automatically by useEffect when currentPatient changes

    // Hide loading state
    setPatientSelectorLoading(false);
  };

  const fetchRecentActivity = async (patientId = null, { background } = {}) => {
    try {
      setActivityLoading(true);
      const targetPatientId = patientId || currentPatient?.id;
      const activity = await apiService.getRecentActivity(
        targetPatientId,
        null,
        { background }
      );

      // Filter out erroneous "deleted" patient information activities
      // This is a temporary fix for a backend issue where patient updates are logged as deletions
      const filteredActivity = activity.filter(item => {
        const isPatientModel = item.model_name
          ?.toLowerCase()
          .includes('patient');
        const isDeletedAction = item.action?.toLowerCase() === 'deleted';

        // Exclude deleted patient information activities (backend logging error)
        if (isPatientModel && isDeletedAction) {
          return false;
        }

        return true;
      });

      setRecentActivity(filteredActivity);
      setLastActivityUpdate(new Date());
    } catch (error) {
      frontendLogger.logError('Error fetching activity', {
        error: error.message,
        component: 'Dashboard',
      });
    } finally {
      setActivityLoading(false);
    }
  };

  const fetchDashboardStats = async () => {
    try {
      setStatsLoading(true);
      const patientId = currentPatient?.id;
      const stats = await apiService.getDashboardStats(patientId);
      setDashboardStats(stats);
    } catch (error) {
      frontendLogger.logError('Error fetching dashboard stats', {
        error: error.message,
        component: 'Dashboard',
        patientId: currentPatient?.id,
      });
      // Set fallback stats on error
      setDashboardStats({
        total_records: 0,
        active_medications: 0,
        total_lab_results: 0,
        total_procedures: 0,
      });
    } finally {
      setStatsLoading(false);
    }
  };

  // Dashboard stats data - using real data from API
  const dashboardStatsCards = [
    {
      label: t('shared:labels.totalRecords', 'Total Records'),
      value: dashboardStats?.total_records?.toString() || '0',
      color: 'blue',
    },
    {
      label: t('dashboard.stats.activeMedications', 'Active Medications'),
      value: dashboardStats?.active_medications?.toString() || '0',
      color: 'green',
    },
    {
      label: t('shared:categories.lab_results', 'Lab Results'),
      value: dashboardStats?.total_lab_results?.toString() || '0',
      color: 'orange',
    },
    {
      label: t('shared:categories.procedures', 'Procedures'),
      value: dashboardStats?.total_procedures?.toString() || '0',
      color: 'violet',
    },
  ];

  // FAMILY: Dar record groups (canvas "Home · records and services")
  const recordGroups = [
    {
      key: 'everyday',
      title: t('family:records.groups.everyday', 'Everyday'),
      items: [
        {
          key: 'patient',
          title: t('family:records.items.patient.name', 'Patient information'),
          hint: t(
            'family:records.items.patient.hint',
            'Name, birth date, blood type'
          ),
          icon: IconUser,
          link: '/patients/me',
        },
        {
          key: 'medications',
          title: t('family:records.items.medications.name', 'Medicines'),
          hint: t(
            'family:records.items.medications.hint',
            'What is taken and when'
          ),
          icon: IconPill,
          link: '/medications',
        },
        {
          key: 'labs',
          title: t('family:records.items.labs.name', 'Lab results'),
          hint: t('family:records.items.labs.hint', 'Blood tests and reports'),
          icon: IconFlask,
          link: '/lab-results',
        },
      ],
    },
    {
      key: 'treatments',
      title: t('family:records.groups.treatments', 'Treatments'),
      items: [
        {
          key: 'treatments',
          title: t('family:records.items.treatments.name', 'Treatments'),
          hint: t('family:records.items.treatments.hint', 'Ongoing care plans'),
          icon: IconClipboardList,
          link: '/treatments',
        },
        {
          key: 'procedures',
          title: t('family:records.items.procedures.name', 'Procedures'),
          hint: t(
            'family:records.items.procedures.hint',
            'Operations and tests done'
          ),
          icon: IconMedicalCross,
          link: '/procedures',
        },
        {
          key: 'imaging',
          title: t('family:records.items.imaging.name', 'Imaging'),
          hint: t(
            'family:records.items.imaging.hint',
            'X-rays, scans and reports'
          ),
          icon: IconBodyScan,
          link: '/imaging-studies',
        },
      ],
    },
    {
      key: 'watch',
      title: t('family:records.groups.watch', 'Health watch'),
      items: [
        {
          key: 'vitals',
          title: t('family:records.items.vitals.name', 'Vital signs'),
          hint: t(
            'family:records.items.vitals.hint',
            'Blood pressure, weight, sugar'
          ),
          icon: IconHeartbeat,
          link: '/vitals',
        },
        {
          key: 'symptoms',
          title: t('family:records.items.symptoms.name', 'Symptoms'),
          hint: t(
            'family:records.items.symptoms.hint',
            'How it feels, day by day'
          ),
          icon: IconStethoscope,
          link: '/symptoms',
        },
        {
          key: 'conditions',
          title: t('family:records.items.conditions.name', 'Conditions'),
          hint: t(
            'family:records.items.conditions.hint',
            'Diagnoses to keep an eye on'
          ),
          icon: IconBrain,
          link: '/conditions',
        },
        {
          key: 'allergies',
          title: t('family:records.items.allergies.name', 'Allergies'),
          hint: t('family:records.items.allergies.hint', 'What to avoid'),
          icon: IconAlertTriangle,
          link: '/allergies',
        },
        {
          key: 'injuries',
          title: t('family:records.items.injuries.name', 'Injuries'),
          hint: t(
            'family:records.items.injuries.hint',
            'Falls, sprains and recovery'
          ),
          icon: IconBandage,
          link: '/injuries',
        },
      ],
    },
    {
      key: 'history',
      title: t('family:records.groups.history', 'History and prevention'),
      items: [
        {
          key: 'immunizations',
          title: t('family:records.items.immunizations.name', 'Vaccines'),
          hint: t(
            'family:records.items.immunizations.hint',
            'Shots and boosters'
          ),
          icon: IconVaccine,
          link: '/immunizations',
        },
        {
          key: 'donations',
          title: t('family:records.items.donations.name', 'Blood donations'),
          hint: t('family:records.items.donations.hint', 'Dates and amounts'),
          icon: IconDroplet,
          link: '/blood-donations',
        },
        {
          key: 'calendar',
          title: t('family:records.items.calendar.name', 'Calendar'),
          hint: t('family:records.items.calendar.hint', 'Appointments ahead'),
          icon: IconCalendarEvent,
          link: '/calendar',
        },
        {
          key: 'visits',
          title: t('family:records.items.visits.name', 'Visit history'),
          hint: t('family:records.items.visits.hint', 'Past doctor visits'),
          icon: IconCalendarEvent,
          link: '/visits',
        },
        {
          key: 'familyHistory',
          title: t('family:records.items.familyHistory.name', 'Family history'),
          hint: t(
            'family:records.items.familyHistory.hint',
            'Conditions that run in the family'
          ),
          icon: IconUsers,
          link: '/family-history',
        },
      ],
    },
  ];

  // FAMILY: services and tools; admin sits last, in a quieter tone
  const serviceItems = [
    {
      key: 'insurance',
      title: t('family:records.items.insurance.name', 'Insurance'),
      icon: IconShield,
      link: '/insurance',
    },
    {
      key: 'emergency',
      title: t('family:records.items.emergency.name', 'Emergency contacts'),
      icon: IconPhoneCall,
      link: '/emergency-contacts',
    },
    {
      key: 'export',
      title: t('family:records.items.export.name', 'Export records'),
      icon: IconFileExport,
      link: '/export',
    },
    {
      key: 'doctors',
      title: t('family:records.items.doctors.name', 'Doctors'),
      icon: IconUser,
      link: '/practitioners',
    },
    {
      key: 'pharmacies',
      title: t('family:records.items.pharmacies.name', 'Pharmacies'),
      icon: IconBuilding,
      link: '/pharmacies',
    },
    {
      key: 'equipment',
      title: t('family:records.items.equipment.name', 'Medical equipment'),
      icon: IconDeviceDesktop,
      link: '/medical-equipment',
    },
  ];

  if (isAdmin) {
    serviceItems.push({
      key: 'admin',
      title: t('family:records.items.admin.name', 'Admin dashboard'),
      icon: IconSettings,
      link: '/admin',
      quiet: true,
    });
  }

  const StatsRow = props => (
    <SimpleGrid cols={{ base: 2, sm: 4 }} spacing={12} {...props}>
      {dashboardStatsCards.map((stat, index) => (
        <StatCard key={index} stat={stat} />
      ))}
    </SimpleGrid>
  );

  const StatCard = ({ stat }) => (
    <Paper
      className={`dashboard-stat-card ${stat.color}`}
      withBorder
      radius="md"
      p="md"
      h={90}
    >
      <Stack align="center" justify="center" h="100%">
        <Text
          size={isMobile ? '18px' : '22px'}
          fw={700}
          c={colorScheme === 'dark' ? `${stat.color}.3` : stat.color}
        >
          {stat.value}
        </Text>
        <Text size="12px" c="dimmed" ta="center">
          {stat.label}
        </Text>
      </Stack>
    </Paper>
  );

  const ActivityItem = ({ activity, index: _index }) => {
    const isClickable = isActivityClickable(activity);
    const navigationUrl = getActivityNavigationUrl(activity);
    const ActivityIcon = getActivityIcon(activity.model_name);
    const ActionIcon = getActionIcon(activity.action);
    const actionColor = getActionBadgeColor(activity.action);
    // FAMILY: translated text and UTC-aware times (family/activityText.js)
    const formattedDescription = activityText(activity, formatDateTime);
    const tooltip = formattedDescription;
    const actionDisplayName = activityAction(activity.action);

    const handleClick = _e => {
      if (isClickable && navigationUrl) {
        navigate(navigationUrl);
        frontendLogger.logInfo('Activity item clicked', {
          component: 'Dashboard',
          activity_id: activity.id,
          model_name: activity.model_name,
          action: activity.action,
          navigation_url: navigationUrl,
        });
      }
    };

    return (
      <Tooltip label={tooltip} position="left" disabled={!tooltip}>
        <Paper
          className={isClickable ? 'dashboard-activity-item' : undefined}
          p={isMobile ? '8px 10px' : '10px 12px'}
          radius="sm"
          withBorder
          style={{
            cursor: isClickable ? 'pointer' : 'default',
          }}
          styles={theme => ({
            root: {
              backgroundColor:
                colorScheme === 'dark' ? theme.colors.dark[7] : theme.white,
              ...(isClickable
                ? {
                    '&:hover': {
                      backgroundColor:
                        colorScheme === 'dark'
                          ? theme.colors.dark[6]
                          : theme.colors.gray[1],
                      boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
                    },
                  }
                : {}),
            },
          })}
          onClick={handleClick}
        >
          <Group align="flex-start" gap="sm" wrap="nowrap">
            {/* Activity Type Icon */}
            <ThemeIcon
              color={ActivityIcon ? 'blue' : 'gray'}
              variant="light"
              size={22}
              radius={4}
              mt={2}
              style={{ flexShrink: 0 }}
            >
              {ActivityIcon ? (
                <ActivityIcon size={14} />
              ) : (
                <IconAlertCircle size={14} />
              )}
            </ThemeIcon>

            {/* Content */}
            <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
              <Group gap="xs" align="center" wrap="nowrap">
                {/* Action Badge */}
                <Badge
                  color={actionColor}
                  variant="light"
                  size="xs"
                  radius="sm"
                  leftSection={ActionIcon && <ActionIcon size={10} />}
                >
                  {actionDisplayName}
                </Badge>

                {/* Clickable indicator */}
                {isClickable && (
                  <IconChevronRight
                    size={12}
                    style={{ color: 'var(--mantine-color-dimmed)' }}
                  />
                )}
              </Group>

              <Text
                size="sm"
                fw={500}
                lineClamp={2}
                style={{ wordBreak: 'break-word' }}
              >
                {formattedDescription}
              </Text>

              <Text size="xs" c="dimmed">
                {formatDateTime(utcTime(activity.timestamp))}
              </Text>

              <AgentLabel entry={activity} />
            </Stack>
          </Group>
        </Paper>
      </Tooltip>
    );
  };

  const RecentActivityList = () => (
    <Card shadow="sm" padding={16} radius="md" withBorder>
      <Group justify="space-between" mb={12}>
        <Text size="15px" fw={600}>
          {t('dashboard.sections.recentActivity', 'Recent Activity')}
        </Text>
      </Group>

      {lastActivityUpdate && (
        <Text size="11px" c="dimmed" mb={10}>
          {t('dashboard.activity.lastUpdated', 'Last updated')}:{' '}
          {lastActivityUpdate.toLocaleTimeString([], {
            timeZone: timezoneService.getTimezone(),
          })}
        </Text>
      )}

      {recentActivity.length > 0 ? (
        <Stack gap={8}>
          {recentActivity.slice(0, 4).map((activity, index) => (
            <ActivityItem
              key={`activity-${index}-${activity.id || 'no-id'}-${activity.timestamp || `index-${index}`}`}
              activity={activity}
              index={index}
            />
          ))}
        </Stack>
      ) : (
        <Paper
          p="md"
          radius="md"
          styles={theme => ({
            root: {
              backgroundColor:
                colorScheme === 'dark'
                  ? theme.colors.dark[6]
                  : theme.colors.gray[1],
            },
          })}
        >
          <Stack align="center" gap="xs">
            <ThemeIcon color="gray" variant="light" size="lg">
              <IconAlertCircle size={20} />
            </ThemeIcon>
            <Text size="sm" fw={500} c="dimmed" ta="center">
              {t('dashboard.activity.noActivity', 'No recent activity')}
            </Text>
            <Text size="xs" c="dimmed" ta="center">
              {t(
                'dashboard.activity.noActivityDescription',
                'Your medical record activities will appear here'
              )}
            </Text>
          </Stack>
        </Paper>
      )}
    </Card>
  );

  if (loading) {
    return (
      <Container size={1400} py="xl">
        <Stack align="center" justify="center" style={{ minHeight: '60vh' }}>
          <Progress
            value={75}
            size="lg"
            radius="xl"
            w="100%"
            maw={400}
            animate
          />
          <Text c="dimmed">
            {t('dashboard.loading', 'Loading your medical dashboard...')}
          </Text>
        </Stack>
      </Container>
    );
  }

  return (
    <Container size={1400} py="md" px={{ base: 12, sm: 16, md: 'md' }}>
      <AboutYouPrompt /> {/* FAMILY */}
      <PageHeader
        title={<AppName />} /* FAMILY */
        icon={
          <img
            src="/medikeep-icon.svg"
            alt=""
            width={36}
            height={36}
            style={{ verticalAlign: 'middle' }}
          />
        }
        variant="dashboard"
        className="dar-home-header" /* FAMILY: hidden beside the sidebar */
        showBackButton={false}
      />
      <Stack gap={{ base: 16, md: 20 }} mt={{ base: 12, md: 20 }}>
        {/* FAMILY: Dar greeting (design board "Dashboard")
            in place of upstream's "MediKeep Dashboard" welcome banner */}
        <DarGreeting name={currentPatient?.first_name} />

        {/* Patient Selector and Search Bar - Responsive Layout */}
        <Flex
          justify="space-between"
          align="flex-end"
          gap="md"
          direction={{ base: 'column', sm: 'row' }}
          wrap="wrap"
          style={{ width: '100%' }}
        >
          {/* Patient Selector */}
          <Box
            className="dar-home-picker" /* FAMILY: the sidebar has it on desktop */
            style={{
              flex: '1 1 auto',
              maxWidth: isMobile ? '100%' : '500px',
              minWidth: '200px',
              width: '100%',
            }}
          >
            <PatientSelector
              onPatientChange={handlePatientChange}
              currentPatientId={currentPatient?.id}
              loading={patientSelectorLoading}
              compact={true}
            />
          </Box>

          {/* Search Bar + Advanced Search link */}
          <Group
            gap="xs"
            align="flex-end"
            style={{ width: '100%', maxWidth: isMobile ? '100%' : 350 }}
          >
            <Box style={{ flex: 1, minWidth: 120 }}>
              <GlobalSearch
                patientId={currentPatient?.id}
                placeholder={t(
                  'dashboard.search.placeholder',
                  'Search medical records...'
                )}
                width="100%"
              />
            </Box>
            <Text
              size="xs"
              c="dimmed"
              td="underline"
              mb={6}
              style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}
              onClick={() => navigate('/search')}
              role="link"
              tabIndex={0}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigate('/search');
                }
              }}
            >
              {t('dashboard.search.advancedSearch', 'Advanced Search')}
            </Text>
          </Group>
        </Flex>

        {/* Main Content Grid */}
        <Grid mb={24}>
          <Grid.Col span={{ base: 12, sm: 8 }}>
            <Stack gap={{ base: 16, md: 24 }}>
              {/* FAMILY: today's doses first, as on the design board */}
              <TodayDoses patient={currentPatient} canEdit={!isViewOnly} />

              {/* FAMILY: records in four Dar groups */}
              <section aria-labelledby="dar-records-title">
                <div className="dar-records-head">
                  <h2 id="dar-records-title" className="dar-records-title">
                    {currentPatient?.first_name
                      ? t('family:records.whose', "{{name}}'s records", {
                          name: currentPatient.first_name,
                        })
                      : t('family:records.mine', 'Records')}
                  </h2>
                  <div className="dar-records-sub">
                    {currentPatient?.first_name
                      ? t(
                          'family:records.sub',
                          'Everything kept for {{name}}, in four groups.',
                          { name: currentPatient.first_name }
                        )
                      : t(
                          'family:records.subNone',
                          'Everything kept here, in four groups.'
                        )}
                  </div>
                </div>
                <div className="dar-records-grid" style={{ marginTop: 16 }}>
                  {recordGroups.map(group => (
                    <DarLinkGroup
                      key={group.key}
                      title={group.title}
                      items={group.items}
                    />
                  ))}
                </div>
              </section>
            </Stack>
          </Grid.Col>

          <Grid.Col span={{ base: 12, sm: 4 }} className="dashboard-sidebar">
            <Stack gap={16}>
              {/* FAMILY: services and tools (was Additional Resources) */}
              <DarLinkGroup
                className="dar-services"
                title={t('family:records.services', 'Services and tools')}
                items={serviceItems}
              />
              {/* Invitation Notifications */}
              <InvitationNotifications />

              {/* Recent Activity */}
              <RecentActivityList />
            </Stack>
          </Grid.Col>
        </Grid>

        {/* Stats Row */}
        <StatsRow />
      </Stack>
    </Container>
  );
};

export default Dashboard;
