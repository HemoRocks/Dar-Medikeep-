import React, { useEffect, Suspense, lazy } from 'react';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useLocation,
} from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';

// Import i18n configuration (initialized in index.js)
import './i18n';
import { useTranslation } from 'react-i18next';

// Mantine
import {
  DirectionProvider,
  Loader,
  MantineProvider,
  useDirection,
} from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
dayjs.extend(customParseFormat);
import { Notifications } from '@mantine/notifications';
import '@mantine/core/styles.css';
import '@mantine/dates/styles.css';
import '@mantine/notifications/styles.css';

// dayjs locale imports for Mantine date picker calendar month names
import 'dayjs/locale/fr';
import 'dayjs/locale/de';
import 'dayjs/locale/es';
import 'dayjs/locale/it';
import 'dayjs/locale/pt';
import 'dayjs/locale/ru';
import 'dayjs/locale/sv';
import 'dayjs/locale/nl';
import 'dayjs/locale/pl';
import 'dayjs/locale/th';
import 'dayjs/locale/ar';
import 'dayjs/locale/zh';

import { theme, cssVariablesResolver } from './family/theme'; // FAMILY
const FamilyCalendar = lazy(() => import('./family/calendar/FamilyCalendar')); // FAMILY
const LabImport = lazy(() => import('./family/labs/LabImport')); // FAMILY
const LabInsights = lazy(() => import('./family/labs/LabInsights')); // FAMILY
import BottomTabBar from './family/BottomTabBar'; // FAMILY
import KeyboardShortcuts from './family/KeyboardShortcuts'; // FAMILY (G4)
import InstallPrompt from './family/InstallPrompt'; // FAMILY
import NativeShell from './family/native/NativeShell'; // FAMILY: Android app
const SyncPage = lazy(() => import('./family/native/SyncPage')); // FAMILY: Android app
const PortalImport = lazy(() => import('./family/labs/PortalImport')); // FAMILY: health records from a portal
const ActivityPage = lazy(() => import('./family/activity/ActivityPage')); // FAMILY: Health Connect activity and sleep
const DoctorVisitPage = lazy(() => import('./family/doctorVisit/DoctorVisitPage')); // FAMILY: doctor visit PDF
import AppSignInPage from './family/AppSignInPage'; // FAMILY: Android app sign-in

// Responsive System
import { ResponsiveProvider } from './providers/ResponsiveProvider';

// Authentication
import { AuthProvider } from './contexts/AuthContext';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import { AppDataProvider } from './contexts/AppDataContext';
import { UserPreferencesProvider } from './contexts/UserPreferencesContext';
import { InlineCreateProvider } from './contexts/InlineCreateContext';
import ProtectedRoute, {
  AdminRoute,
  PublicRoute,
} from './components/auth/ProtectedRoute';

// Pages
// FAMILY: pages load on first visit (lazy) so startup only parses what the first screen needs
import Login from './pages/auth/Login';
import UserCreation from './pages/auth/UserCreation';
import SSOCallbackRoute from './components/auth/SSOCallbackRoute';
import ForceChangePassword from './pages/auth/ForceChangePassword';
import Dashboard from './pages/Dashboard';
const ExportPage = lazy(() => import('./pages/ExportPage'));
const PatientInfo = lazy(() => import('./pages/medical/Patient-Info'));
const Medication = lazy(() => import('./pages/medical/Medication'));
const LabResults = lazy(() => import('./pages/medical/LabResults'));
const Immunization = lazy(() => import('./pages/medical/Immunization'));
const Insurance = lazy(() => import('./pages/medical/Insurance'));
const Allergies = lazy(() => import('./pages/medical/Allergies'));
const Treatments = lazy(() => import('./pages/medical/Treatments'));
const Procedures = lazy(() => import('./pages/medical/Procedures'));
const Conditions = lazy(() => import('./pages/medical/Conditions'));
const Visits = lazy(() => import('./pages/medical/Visits'));
const Vitals = lazy(() => import('./pages/medical/Vitals'));
const Symptoms = lazy(() => import('./pages/medical/Symptoms'));
const Injuries = lazy(() => import('./pages/medical/Injuries'));
const BloodDonations = lazy(() => import('./pages/medical/BloodDonations'));
const ImagingStudies = lazy(() => import('./pages/medical/ImagingStudies'));
const MedicalEquipment = lazy(() => import('./pages/medical/MedicalEquipment'));
const Practitioners = lazy(() => import('./pages/medical/Practitioners'));
const Pharmacies = lazy(() => import('./pages/medical/Pharmacies'));
const EmergencyContacts = lazy(
  () => import('./pages/medical/EmergencyContacts')
);
const FamilyHistory = lazy(() => import('./pages/medical/FamilyHistory'));
const PlaceholderPage = lazy(() => import('./pages/PlaceholderPage'));
const Settings = lazy(() => import('./pages/Settings'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const ModelManagement = lazy(() => import('./pages/admin/ModelManagement'));
const ModelView = lazy(() => import('./pages/admin/ModelView'));
const ModelEdit = lazy(() => import('./pages/admin/ModelEdit'));
const ModelCreate = lazy(() => import('./pages/admin/ModelCreate'));
const AdminUserCreate = lazy(() => import('./pages/admin/AdminUserCreate'));
const SystemHealth = lazy(() => import('./pages/admin/SystemHealth'));
const BackupManagement = lazy(() => import('./pages/admin/BackupManagement'));
const AdminSettingsPage = lazy(
  () => import('./pages/admin/settings/AdminSettingsPage')
);
const McpAdmin = lazy(() => import('./pages/admin/McpAdmin'));
const AuditLog = lazy(() => import('./pages/admin/AuditLog'));
const TrashManagement = lazy(() => import('./pages/admin/TrashManagement'));
const DataModels = lazy(() => import('./pages/admin/DataModels'));
const PracticesAdmin = lazy(() => import('./pages/admin/PracticesAdmin'));
const UserManagement = lazy(() => import('./pages/admin/UserManagement'));
const ToolsMaintenance = lazy(() => import('./pages/admin/ToolsMaintenance'));
const Analytics = lazy(() => import('./pages/admin/Analytics'));
const ReportBuilder = lazy(() => import('./pages/reports/ReportBuilder'));
const TagManagement = lazy(() => import('./pages/tools/TagManagement'));
const SearchResults = lazy(() => import('./pages/SearchResults'));
const TestMedicationForm = lazy(() => import('./pages/TestMedicationForm'));
const ResponsiveNavigationTest = lazy(
  () => import('./pages/test/ResponsiveNavigationTest')
);

// Components
import { ErrorBoundary } from './components';
// FAMILY: no footer (copyright, GitHub and Sponsor links), see FORK.md

import logger from './services/logger';
import { timezoneService } from './services/timezoneService';
import { ENTITY_TYPES } from './utils/entityRelationships';
import {
  useActivityTracker,
  useNavigationActivityTracker,
} from './hooks/useActivityTracker';
import { apiClient } from './services/apiClient';

import { useReleaseNotes } from './hooks/useReleaseNotes';
import WhatsNewModal from './components/settings/WhatsNewModal';
import './App.css';

// Cornerstone and its decoders are several MB; only the viewer route loads them
const ImagingViewer = lazy(() => import('./pages/medical/ImagingViewer'));

// FAMILY: small, centered spinner shown while a page's code loads
const PageLoading = () => (
  <div
    role="status"
    aria-live="polite"
    style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}
  >
    <Loader size="md" />
  </div>
);

// Entity to component mapping for dynamic route generation
const ENTITY_COMPONENT_MAP = {
  [ENTITY_TYPES.MEDICATION]: Medication,
  [ENTITY_TYPES.LAB_RESULT]: LabResults,
  [ENTITY_TYPES.IMMUNIZATION]: Immunization,
  [ENTITY_TYPES.INSURANCE]: Insurance,
  [ENTITY_TYPES.PROCEDURE]: Procedures,
  [ENTITY_TYPES.ALLERGY]: Allergies,
  [ENTITY_TYPES.CONDITION]: Conditions,
  [ENTITY_TYPES.TREATMENT]: Treatments,
  [ENTITY_TYPES.ENCOUNTER]: Visits,
  [ENTITY_TYPES.VITALS]: Vitals,
  [ENTITY_TYPES.INJURY]: Injuries,
  [ENTITY_TYPES.BLOOD_DONATION]: BloodDonations,
  [ENTITY_TYPES.IMAGING_STUDY]: ImagingStudies,
  [ENTITY_TYPES.PRACTITIONER]: Practitioners,
  [ENTITY_TYPES.PHARMACY]: Pharmacies,
  [ENTITY_TYPES.EMERGENCY_CONTACT]: EmergencyContacts,
  [ENTITY_TYPES.FAMILY_MEMBER]: FamilyHistory,
};

// Entity to route path mapping
const ENTITY_ROUTE_MAP = {
  [ENTITY_TYPES.MEDICATION]: '/medications',
  [ENTITY_TYPES.LAB_RESULT]: '/lab-results',
  [ENTITY_TYPES.IMMUNIZATION]: '/immunizations',
  [ENTITY_TYPES.INSURANCE]: '/insurance',
  [ENTITY_TYPES.PROCEDURE]: '/procedures',
  [ENTITY_TYPES.ALLERGY]: '/allergies',
  [ENTITY_TYPES.CONDITION]: '/conditions',
  [ENTITY_TYPES.TREATMENT]: '/treatments',
  [ENTITY_TYPES.ENCOUNTER]: '/visits',
  [ENTITY_TYPES.VITALS]: '/vitals',
  [ENTITY_TYPES.INJURY]: '/injuries',
  [ENTITY_TYPES.BLOOD_DONATION]: '/blood-donations',
  [ENTITY_TYPES.IMAGING_STUDY]: '/imaging-studies',
  [ENTITY_TYPES.PRACTITIONER]: '/practitioners',
  [ENTITY_TYPES.PHARMACY]: '/pharmacies',
  [ENTITY_TYPES.EMERGENCY_CONTACT]: '/emergency-contacts',
  [ENTITY_TYPES.FAMILY_MEMBER]: '/family-history',
};

// Helper function to generate entity routes
const generateEntityRoutes = () => {
  return Object.entries(ENTITY_COMPONENT_MAP).map(([entityType, Component]) => {
    const routePath = ENTITY_ROUTE_MAP[entityType];
    return (
      <Route
        key={entityType}
        path={routePath}
        element={
          <ProtectedRoute>
            <Component />
          </ProtectedRoute>
        }
      />
    );
  });
};

// Component to track navigation
function NavigationTracker() {
  const location = useLocation();
  const previousLocation = React.useRef(location.pathname);
  const { trackNavigationActivity } = useNavigationActivityTracker();

  useEffect(() => {
    const currentPath = location.pathname;
    const previousPath = previousLocation.current;
    if (currentPath !== previousPath) {
      // Reset scroll position to top on route change
      window.scrollTo(0, 0);

      // Track navigation as user activity (for session timeout)
      trackNavigationActivity({
        fromPath: previousPath,
        toPath: currentPath,
        search: location.search,
        hash: location.hash,
      });

      // Log navigation as a user interaction
      logger.userAction('navigation', 'App', {
        fromPath: previousPath,
        toPath: currentPath,
        search: location.search,
        hash: location.hash,
      });

      // Log page load as an event
      logger.info(`Page loaded: ${currentPath}`, {
        category: 'navigation',
        pathname: currentPath,
        search: location.search,
        hash: location.hash,
        component: 'App',
      });
    }

    previousLocation.current = currentPath;
  }, [location, trackNavigationActivity]);

  return null;
}

// Component to handle theme-aware toast notifications
function ThemedToastContainer() {
  const { theme } = useTheme();
  const { i18n } = useTranslation(undefined, { useSuspense: false });

  return (
    <ToastContainer
      position="top-right"
      autoClose={5000}
      hideProgressBar={false}
      newestOnTop={false}
      closeOnClick
      rtl={i18n.dir() === 'rtl'}
      pauseOnFocusLoss
      draggable
      pauseOnHover
      theme={theme}
    />
  );
}

// API calls (background polling, etc.) should NOT reset the inactivity timer.
// Only real user interactions (mouse, keyboard, touch, scroll) count as activity.
// Hoisted to module scope so its identity is stable across renders.
const getApiStats = () => ({});

// Component to initialize global activity tracking with enhanced error handling
// eslint-disable-next-line unused-imports/no-unused-vars -- Reserved for future use, referenced in commented JSX
function ActivityTracker() {
  const { isTracking, getStats } = useActivityTracker({
    trackMouseMove: false,
    trackKeyboard: true,
    trackClicks: true,
    trackTouch: true,
    enabled: true,
  });

  // Log activity tracking status changes
  useEffect(() => {
    if (isTracking) {
      const stats = getStats();
      logger.debug('Global activity tracking enabled', {
        category: 'activity_tracking',
        component: 'ActivityTracker',
        timestamp: new Date().toISOString(),
        stats,
      });
    }
  }, [isTracking, getStats]);

  // Clean up API activity tracker (no longer used for inactivity tracking)
  useEffect(() => {
    return () => {
      try {
        apiClient.setActivityTracker(null);
      } catch (error) {
        logger.error('Failed to cleanup API activity tracking', {
          category: 'activity_tracking_error',
          component: 'ActivityTracker',
          error: error.message,
          timestamp: new Date().toISOString(),
        });
      }
    };
  }, []);

  // Performance monitoring for activity tracking
  useEffect(() => {
    const performanceTimer = setInterval(
      () => {
        if (isTracking) {
          const uiStats = getStats();
          const apiStats = getApiStats();

          logger.debug('Activity tracking performance', {
            category: 'activity_tracking_performance',
            component: 'ActivityTracker',
            uiStats,
            apiStats,
            timestamp: new Date().toISOString(),
          });
        }
      },
      5 * 60 * 1000
    ); // Every 5 minutes

    return () => clearInterval(performanceTimer);
  }, [isTracking, getStats]);

  return null;
}

// What's New trigger: shows release notes modal on first login after version change
function WhatsNewTrigger() {
  const { showModal, dismissModal, unseenReleases, currentVersion } =
    useReleaseNotes();
  return (
    <WhatsNewModal
      opened={showModal}
      onClose={dismissModal}
      releases={unseenReleases}
      currentVersion={currentVersion}
    />
  );
}

// Keeps Mantine's direction in step with the UI language (Arabic is RTL).
function DirectionSync() {
  const { i18n } = useTranslation(undefined, { useSuspense: false });
  const { setDirection } = useDirection();
  const dir = i18n.dir(i18n.resolvedLanguage || i18n.language);
  useEffect(() => {
    setDirection(dir);
  }, [dir, setDirection]);
  return null;
}

// Bridge: reads theme from ThemeContext, passes forceColorScheme to MantineProvider
// so both CSS variables and Mantine switch in the same render - no flash.
function ThemedMantineProvider({ children }) {
  const { theme: colorScheme } = useTheme();
  // useSuspense: false — we only read i18n.language here, not translated strings,
  // so there's no reason to suspend this high-tree component during language changes.
  const { i18n } = useTranslation(undefined, { useSuspense: false });
  return (
    <DirectionProvider initialDirection={i18n.dir(i18n.language)}>
      <MantineProvider
        theme={theme}
        forceColorScheme={colorScheme}
        cssVariablesResolver={cssVariablesResolver}
      >
        <DirectionSync />
        {/* Above every dialog (2000-4000), so a message raised while one is open is seen */}
        <Notifications zIndex={5000} />
        <ResponsiveProvider>
          <DatesProvider settings={{ locale: i18n.language }}>
            {/* Hosts create dialogs opened from inside other dialogs */}
            <InlineCreateProvider>{children}</InlineCreateProvider>
          </DatesProvider>
        </ResponsiveProvider>
      </MantineProvider>
    </DirectionProvider>
  );
}

function App() {
  useEffect(() => {
    // Initialize frontend logging
    logger.info('Medical Records App initialized', {
      category: 'app_lifecycle',
      component: 'App',
      userAgent: navigator.userAgent,
      url: window.location.href,
    });

    // Initialize timezone service
    timezoneService.init().catch(error => {
      logger.warn(
        'timezone_service_init_failed',
        'Timezone service initialization failed',
        {
          error: error.message,
          component: 'App',
        }
      );
    });

    // Set up performance monitoring
    const startTime = performance.now();

    return () => {
      const loadTime = performance.now() - startTime;
      logger.debug('App performance metrics', {
        category: 'performance',
        component: 'App',
        loadTime: loadTime,
      });
    };
  }, []);
  return (
    <ErrorBoundary componentName="App">
      <Router>
        <AuthProvider>
          <UserPreferencesProvider>
            <AppDataProvider>
              <ThemeProvider>
                <ThemedMantineProvider>
                  {/* Suspense lives INSIDE the theme providers so Mantine and CSS
                        variables remain applied to the fallback and stay mounted during
                        language-change suspensions — otherwise the fallback renders
                        un-themed and causes a dark/light flash on switch. */}
                  <Suspense
                    fallback={
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'center',
                          alignItems: 'center',
                          height: '100vh',
                        }}
                      >
                        Loading...
                      </div>
                    }
                  >
                    <NavigationTracker />
                    <WhatsNewTrigger />
                    <BottomTabBar /> {/* FAMILY */}
                    <KeyboardShortcuts /> {/* FAMILY (G4) */}
                    <InstallPrompt /> {/* FAMILY */}
                    <NativeShell /> {/* FAMILY: Android app */}
                    {/* <ActivityTracker /> */}
                    <div className="App">
                      <div style={{ flex: 1 }}>
                        {/* FAMILY: inner Suspense keeps the tab bar on screen while a lazy page loads */}
                        <Suspense fallback={<PageLoading />}>
                          <Routes>
                            {/* Public Routes */}
                            <Route
                              path="/login"
                              element={
                                <PublicRoute>
                                  <Login />
                                </PublicRoute>
                              }
                            />
                            <Route
                              path="/user-creation"
                              element={
                                <PublicRoute requiresRegistration>
                                  <UserCreation />
                                </PublicRoute>
                              }
                            />
                            <Route
                              path="/auth/sso/callback"
                              element={<SSOCallbackRoute />}
                            />
                            {/* Forced password change — requires authentication but not full access */}
                            <Route
                              path="/change-password"
                              element={
                                <ProtectedRoute>
                                  <ForceChangePassword />
                                </ProtectedRoute>
                              }
                            />
                            {/* Protected Routes */}
                            <Route
                              path="/dashboard"
                              element={
                                <ProtectedRoute>
                                  <Dashboard />
                                </ProtectedRoute>
                              }
                            />
                            {/* Medical Records Routes */}
                            <Route
                              path="/patients/me"
                              element={
                                <ProtectedRoute>
                                  <PatientInfo />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/patients/:section?"
                              element={
                                <ProtectedRoute>
                                  <PlaceholderPage />
                                </ProtectedRoute>
                              }
                            />
                            {/* Generated entity routes */}
                            {generateEntityRoutes()}
                            {/* FAMILY: many lab reports at once, and lab trends */}
                            <Route
                              path="/lab-results/import"
                              element={
                                <ProtectedRoute>
                                  <LabImport />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/vitals/import"
                              element={
                                <ProtectedRoute>
                                  <LabImport forVitals />
                                </ProtectedRoute>
                              }
                            />
                            {/* FAMILY: health records (FHIR, C-CDA, MyChart) from a portal */}
                            <Route
                              path="/lab-results/import/records"
                              element={
                                <ProtectedRoute>
                                  <PortalImport />
                                </ProtectedRoute>
                              }
                            />
                            {/* FAMILY: sleep, steps and exercise from Health Connect */}
                            <Route
                              path="/activity"
                              element={
                                <ProtectedRoute>
                                  <ActivityPage />
                                </ProtectedRoute>
                              }
                            />
                            {/* FAMILY: one-tap doctor visit summary PDF */}
                            <Route
                              path="/reports/doctor-visit"
                              element={
                                <ProtectedRoute>
                                  <DoctorVisitPage />
                                </ProtectedRoute>
                              }
                            />
                            {/* FAMILY: Android app sync and Health Connect */}
                            <Route
                              path="/sync"
                              element={
                                <ProtectedRoute>
                                  <SyncPage />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/app-sign-in"
                              element={
                                <ProtectedRoute>
                                  <AppSignInPage />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/lab-results/insights"
                              element={
                                <ProtectedRoute>
                                  <LabInsights />
                                </ProtectedRoute>
                              }
                            />
                            {/* FAMILY: family calendar */}
                            <Route
                              path="/calendar"
                              element={
                                <ProtectedRoute>
                                  <FamilyCalendar />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/imaging-studies/:studyId/viewer"
                              element={
                                <ProtectedRoute>
                                  <ImagingViewer />
                                </ProtectedRoute>
                              }
                            />
                            {/* Symptom Diary Route */}
                            <Route
                              path="/symptoms"
                              element={
                                <ProtectedRoute>
                                  <Symptoms />
                                </ProtectedRoute>
                              }
                            />
                            {/* Medical Equipment Route */}
                            <Route
                              path="/medical-equipment"
                              element={
                                <ProtectedRoute>
                                  <MedicalEquipment />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/reports/builder"
                              element={
                                <ProtectedRoute>
                                  <ReportBuilder />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/tools/tags"
                              element={
                                <ProtectedRoute>
                                  <TagManagement />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/tag-search"
                              element={<Navigate to="/search" replace />}
                            />
                            <Route
                              path="/search"
                              element={
                                <ProtectedRoute>
                                  <SearchResults />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/export"
                              element={
                                <ProtectedRoute>
                                  <ExportPage />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/settings"
                              element={
                                <ProtectedRoute>
                                  <Settings />
                                </ProtectedRoute>
                              }
                            />
                            {/* Admin Routes - Require Admin Role */}
                            <Route
                              path="/admin"
                              element={
                                <AdminRoute>
                                  <AdminDashboard />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/analytics"
                              element={
                                <AdminRoute>
                                  <Analytics />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/data-models"
                              element={
                                <AdminRoute>
                                  <DataModels />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/create-user"
                              element={
                                <AdminRoute>
                                  <AdminUserCreate />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/backup"
                              element={
                                <AdminRoute>
                                  <BackupManagement />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/users"
                              element={
                                <AdminRoute>
                                  <UserManagement />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/practices"
                              element={
                                <AdminRoute>
                                  <PracticesAdmin />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/models/:modelName"
                              element={
                                <AdminRoute>
                                  <ModelManagement />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/models/:modelName/:recordId"
                              element={
                                <AdminRoute>
                                  <ModelView />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/models/:modelName/:recordId/edit"
                              element={
                                <AdminRoute>
                                  <ModelEdit />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/models/:modelName/create"
                              element={
                                <AdminRoute>
                                  <ModelCreate />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/system-health"
                              element={
                                <AdminRoute>
                                  <SystemHealth />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/settings/:section?"
                              element={
                                <AdminRoute>
                                  <AdminSettingsPage />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/audit-log"
                              element={
                                <AdminRoute>
                                  <AuditLog />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/trash"
                              element={
                                <AdminRoute>
                                  <TrashManagement />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/tools"
                              element={
                                <AdminRoute>
                                  <ToolsMaintenance />
                                </AdminRoute>
                              }
                            />
                            <Route
                              path="/admin/mcp"
                              element={
                                <AdminRoute>
                                  <McpAdmin />
                                </AdminRoute>
                              }
                            />
                            {/* Development/Testing Routes */}
                            <Route
                              path="/test/medication-form"
                              element={
                                <ProtectedRoute>
                                  <TestMedicationForm />
                                </ProtectedRoute>
                              }
                            />

                            {/* Navigation Test Page */}
                            <Route
                              path="/test/navigation"
                              element={
                                <ProtectedRoute>
                                  <ResponsiveNavigationTest />
                                </ProtectedRoute>
                              }
                            />
                            {/* Emergency service worker cleanup route */}
                            <Route
                              path="/kill-sw"
                              /* eslint-disable i18next/no-literal-string -- emergency developer route */
                              element={
                                <div
                                  style={{
                                    padding: '20px',
                                    textAlign: 'center',
                                  }}
                                >
                                  <h1>Service Worker Cleanup</h1>
                                  <p>
                                    All service workers and caches have been
                                    cleared.
                                  </p>
                                  <p>
                                    Please close this tab and restart your
                                    browser completely.
                                  </p>
                                  <button
                                    onClick={() => (window.location.href = '/')}
                                    style={{
                                      padding: '10px 20px',
                                      margin: '10px',
                                    }}
                                  >
                                    Go Back to App
                                  </button>
                                </div>
                              }
                              /* eslint-enable i18next/no-literal-string */
                            />
                            {/* Default redirect */}
                            <Route
                              path="/"
                              element={<Navigate to="/dashboard" />}
                            />
                          </Routes>
                        </Suspense>
                      </div>

                      {/* FAMILY: footer removed */}
                    </div>
                    {/* Toast Notifications */}
                    <ThemedToastContainer />
                  </Suspense>
                </ThemedMantineProvider>
              </ThemeProvider>
            </AppDataProvider>
          </UserPreferencesProvider>
        </AuthProvider>
      </Router>
    </ErrorBoundary>
  );
}

export default App;
