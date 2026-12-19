import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { discardOtherConversations } from './api/assistantConversation.ts';
import { AppLayout, PublicLayout } from './components/Layout.tsx';
import { canonicalPageUrl, dashboardPath, rolePath } from './components/Navigation.tsx';
import { LoadingScreen } from './components/UI.tsx';
import { useAuth } from './context/AuthContext.tsx';
import type { UserRole } from './types/index.ts';

import BookPage from './pages/BookPage.tsx';
import ComplaintNewPage from './pages/ComplaintNewPage.tsx';
import ComplaintsPage, { ComplaintDetailPage } from './pages/ComplaintsPage.tsx';
import DashboardPage from './pages/DashboardPage.tsx';
import DoctorBookingPage from './pages/DoctorBookingPage.tsx';
import DoctorDetailPage from './pages/DoctorDetailPage.tsx';
import DoctorsPage from './pages/DoctorsPage.tsx';
import HomePage from './pages/HomePage.tsx';
import HospitalInfoPage from './pages/HospitalInfoPage.tsx';
import LoginChoicePage from './pages/LoginChoicePage.tsx';
import LoginPage from './pages/LoginPage.tsx';
import NotFoundPage from './pages/NotFoundPage.tsx';
import PaymentsPage from './pages/PaymentsPage.tsx';
import CommissionPage from './pages/CommissionPage.tsx';
import ProfilePage from './pages/ProfilePage.tsx';
import RegisterPage from './pages/RegisterPage.tsx';
import { WeeklyFormPage } from './pages/ScheduleFormsPage.tsx';

const AppointmentDetailPage = lazy(() => import('./pages/AppointmentDetailPage.tsx'));
const AppointmentsPage = lazy(() => import('./pages/AppointmentsPage.tsx'));
const AuditLogPage = lazy(() => import('./pages/AuditLogPage.tsx'));
const BulkSmsPage = lazy(() => import('./pages/BulkSmsPage.tsx'));
const ComplaintQueuePage = lazy(() => import('./pages/ComplaintQueuePage.tsx'));
const DepartmentsPage = lazy(() => import('./pages/DepartmentsPage.tsx'));
const DoctorRulesPage = lazy(() => import('./pages/DoctorRulesPage.tsx'));
const PatientsPage = lazy(() => import('./pages/PatientsPage.tsx'));
const RefundsPage = lazy(() => import('./pages/RefundsPage.tsx'));
const ReportsPage = lazy(() => import('./pages/ReportsPage.tsx'));
const RoomsPage = lazy(() => import('./pages/RoomsPage.tsx'));
const SchedulePage = lazy(() => import('./pages/SchedulePage.tsx'));
const StaffBookPage = lazy(() => import('./pages/StaffBookPage.tsx'));
const StaffListPage = lazy(() => import('./pages/StaffListPage.tsx'));
const PatientAssistant = lazy(() => import('./components/PatientAssistant.tsx'));

const publicAssistantPath = /^(?:\/|\/(?:doctors(?:\/[^/]+(?:\/booking)?)?|specialties|hospital-info|about|policy|contact|login(?:\/patient)?|register)\/?)$/;

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.is_active && !pathname.startsWith('/complaints')) return <Navigate to="/complaints" replace />;
  return <>{children}</>;
}

function RequireRole({ roles, children }: { roles: UserRole[]; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.is_active) return <Navigate to="/complaints" replace />;
  if (!roles.includes(user.role)) return <Navigate to={dashboardPath(user.role)} replace />;
  return <>{children}</>;
}

function RoleRedirect({ to }: { to: string }) {
  const { user, loading } = useAuth();
  const { search } = useLocation();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.is_active && !to.startsWith('complaints')) return <Navigate to={rolePath(user.role, 'complaints')} replace />;
  return <Navigate to={`${rolePath(user.role, to)}${search}`} replace />;
}

function RoleAppointmentRedirect() {
  const { user, loading } = useAuth();
  const { id } = useParams<{ id: string }>();
  const { search, state } = useLocation();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={`${rolePath(user.role, `appointments/${id ?? ''}`)}${search}`} state={state} replace />;
}

function RoleGuard({ roles, target, children }: { roles?: UserRole[]; target: string; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const { role } = useParams<{ role: string }>();
  const { search, state } = useLocation();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.is_active && !target.startsWith('complaints')) return <Navigate to={rolePath(user.role, 'complaints')} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={dashboardPath(user.role)} replace />;
  if (role !== user.role) return <Navigate to={`${rolePath(user.role, target)}${search}`} state={state} replace />;
  return <>{children}</>;
}

function RoleAppointmentPage() {
  const { user, loading } = useAuth();
  const { role, id } = useParams<{ role: string; id: string }>();
  const { search, state } = useLocation();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.is_active) return <Navigate to={rolePath(user.role, 'complaints')} replace />;
  if (role !== user.role) return <Navigate to={`${rolePath(user.role, `appointments/${id ?? ''}`)}${search}`} state={state} replace />;
  return <AppointmentDetailPage />;
}

function RoleComplaintDetailPage() {
  const { user, loading } = useAuth();
  const { role, id } = useParams<{ role: string; id: string }>();
  const { search, state } = useLocation();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (role !== user.role) return <Navigate to={`${rolePath(user.role, `complaints/${id ?? ''}`)}${search}`} state={state} replace />;
  return <ComplaintDetailPage />;
}

export default function App() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const Layout = user ? AppLayout : PublicLayout;
  const cleanUrl = canonicalPageUrl(location);
  const adminScheduleRedirect = user?.role === 'admin' ? <Navigate to="/staff" replace /> : null;
  const assistantScope = user ? user.role === 'patient' ? `patient-${user.id}-${user.is_active}` : null : 'visitor';
  useEffect(() => {
    if (!loading) discardOtherConversations(assistantScope);
  }, [assistantScope, loading]);
  return (
    <Layout>
      {cleanUrl ? <Navigate to={cleanUrl} state={location.state} replace /> : <Suspense fallback={<LoadingScreen />}>
        <Routes>
          {/* Public Portal */}
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginChoicePage />} />
          <Route path="/login/:kind" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/doctors" element={<DoctorsPage />} />
          <Route path="/doctors/:identifier" element={<DoctorDetailPage />} />
          <Route path="/doctors/:identifier/booking" element={<DoctorBookingPage />} />
          <Route path="/specialties" element={<HomePage specialtiesOnly />} />
          <Route path="/hospital-info" element={<HospitalInfoPage />} />
          <Route path="/about" element={<HospitalInfoPage section="about" />} />
          <Route path="/policy" element={<HospitalInfoPage section="policy" />} />
          <Route path="/contact" element={<HospitalInfoPage section="contact" />} />

          {/* Authenticated Patient & Clinical Portal */}
          <Route
            path="/book/:slotId"
            element={
              <RequireRole roles={['patient']}>
                <BookPage />
              </RequireRole>
            }
          />
          <Route path="/dashboard" element={<RoleRedirect to="dashboard" />} />
          <Route path="/:role/dashboard" element={<RoleGuard target="dashboard"><DashboardPage /></RoleGuard>} />
          <Route path="/appointments" element={<RoleRedirect to="appointments" />} />
          <Route path="/:role/appointments" element={<RoleGuard target="appointments"><AppointmentsPage /></RoleGuard>} />
          <Route path="/appointments/:id" element={<RoleAppointmentRedirect />} />
          <Route path="/:role/appointments/:id" element={<RoleAppointmentPage />} />
          <Route path="/reception/book" element={<RoleRedirect to="register-booking" />} />
          <Route path="/:role/register-booking" element={<RoleGuard roles={['admin', 'receptionist']} target="register-booking"><StaffBookPage /></RoleGuard>} />
          <Route
            path="/schedules"
            element={
              <RequireRole roles={['admin', 'receptionist', 'doctor']}>
                {adminScheduleRedirect ?? <SchedulePage />}
              </RequireRole>
            }
          />
          <Route
            path="/schedules/weekly/:doctorPk"
            element={
              <RequireRole roles={['admin', 'doctor']}>
                {adminScheduleRedirect ?? <WeeklyFormPage />}
              </RequireRole>
            }
          />
          <Route
            path="/schedules/weekly/:doctorPk/:id"
            element={
              <RequireRole roles={['admin', 'doctor']}>
                {adminScheduleRedirect ?? <WeeklyFormPage />}
              </RequireRole>
            }
          />
          <Route
            path="/doctors/:id/rules"
            element={
              <RequireRole roles={['admin', 'doctor']}>
                <DoctorRulesPage />
              </RequireRole>
            }
          />

          {/* Staff, Rooms, Departments, Finance, Support & Governance */}
          <Route
            path="/staff"
            element={
              <RequireRole roles={['admin', 'doctor', 'receptionist']}>
                <StaffListPage />
              </RequireRole>
            }
          />
          <Route
            path="/staff/new"
            element={
              <RequireRole roles={['admin']}>
                <StaffListPage initialCreate />
              </RequireRole>
            }
          />
          <Route
            path="/staff/:id"
            element={
              <RequireRole roles={['admin']}>
                <StaffListPage />
              </RequireRole>
            }
          />
          <Route
            path="/patients"
            element={
              <RequireRole roles={['admin']}>
                <PatientsPage />
              </RequireRole>
            }
          />
          <Route
            path="/rooms"
            element={
              <RequireRole roles={['admin']}>
                <RoomsPage />
              </RequireRole>
            }
          />
          <Route
            path="/departments"
            element={
              <RequireRole roles={['admin']}>
                <DepartmentsPage />
              </RequireRole>
            }
          />
          <Route
            path="/finance/commission" element={<RequireRole roles={['admin']}><CommissionPage /></RequireRole>}
          />
          <Route
            path="/payments"
            element={<RequireRole roles={['patient', 'receptionist', 'admin']}><PaymentsPage /></RequireRole>}
          />
          <Route
            path="/finance/refunds"
            element={
              <RequireRole roles={['admin', 'receptionist']}>
                <RefundsPage />
              </RequireRole>
            }
          />
          <Route
            path="/complaints"
            element={
              <RequireAuth>
                <ComplaintsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/complaints/:id" element={<RequireAuth><ComplaintDetailPage /></RequireAuth>}
          />
          <Route
            path="/complaints/new"
            element={
              <RequireAuth>
                <ComplaintNewPage />
              </RequireAuth>
            }
          />
          <Route
            path="/service/complaints"
            element={
              <RequireRole roles={['admin', 'doctor']}>
                <ComplaintQueuePage />
              </RequireRole>
            }
          />
          <Route
            path="/bulk-sms"
            element={
              <RequireRole roles={['admin', 'doctor', 'receptionist']}>
                <BulkSmsPage />
              </RequireRole>
            }
          />
          <Route
            path="/reports"
            element={
              <RequireRole roles={['admin', 'doctor']}>
                <ReportsPage />
              </RequireRole>
            }
          />
          <Route
            path="/activity-log"
            element={
              <RequireRole roles={['admin']}>
                <AuditLogPage />
              </RequireRole>
            }
          />
          <Route path="/audit" element={<Navigate to="/activity-log" replace />} />
          <Route path="/profile" element={<RoleRedirect to="profile" />} />
          <Route path="/:role/profile" element={<RoleGuard target="profile"><ProfilePage /></RoleGuard>} />
          <Route path="/profile/password" element={<RoleRedirect to="profile" />} />
          <Route path="/:role/payments" element={<RoleGuard roles={['patient', 'receptionist', 'admin']} target="payments"><PaymentsPage /></RoleGuard>} />
          <Route path="/:role/refunds" element={<RoleGuard roles={['admin', 'receptionist']} target="refunds"><RefundsPage /></RoleGuard>} />
          <Route path="/:role/staff" element={<RoleGuard roles={['admin', 'doctor', 'receptionist']} target="staff"><StaffListPage /></RoleGuard>} />
          <Route path="/:role/staff/new" element={<RoleGuard roles={['admin']} target="staff/new"><StaffListPage initialCreate /></RoleGuard>} />
          <Route path="/:role/staff/:id" element={<RoleGuard roles={['admin']} target="staff"><StaffListPage /></RoleGuard>} />
          <Route path="/:role/patients" element={<RoleGuard roles={['admin']} target="patients"><PatientsPage /></RoleGuard>} />
          <Route path="/:role/departments" element={<RoleGuard roles={['admin']} target="departments"><DepartmentsPage /></RoleGuard>} />
          <Route path="/:role/rooms" element={<RoleGuard roles={['admin']} target="rooms"><RoomsPage /></RoleGuard>} />
          <Route path="/:role/schedules" element={<RoleGuard roles={['admin', 'receptionist', 'doctor']} target="schedules">{adminScheduleRedirect ?? <SchedulePage />}</RoleGuard>} />
          <Route path="/:role/complaints" element={<RoleGuard target="complaints"><ComplaintsPage /></RoleGuard>} />
          <Route path="/:role/complaints/new" element={<RoleGuard target="complaints/new"><ComplaintNewPage /></RoleGuard>} />
          <Route path="/:role/complaints/:id" element={<RoleComplaintDetailPage />} />
          <Route path="/:role/service/complaints" element={<RoleGuard roles={['admin', 'doctor']} target="service/complaints"><ComplaintQueuePage /></RoleGuard>} />
          <Route path="/:role/bulk-sms" element={<RoleGuard roles={['admin', 'doctor', 'receptionist']} target="bulk-sms"><BulkSmsPage /></RoleGuard>} />
          <Route path="/:role/reports" element={<RoleGuard roles={['admin', 'doctor']} target="reports"><ReportsPage /></RoleGuard>} />
          <Route path="/:role/activity-log" element={<RoleGuard roles={['admin']} target="activity-log"><AuditLogPage /></RoleGuard>} />

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>}
      {!loading && assistantScope && (user || publicAssistantPath.test(location.pathname)) && (
        <Suspense fallback={null}>
          <PatientAssistant key={assistantScope} scope={assistantScope} signedIn={Boolean(user?.is_active)} />
        </Suspense>
      )}
    </Layout>
  );
}
