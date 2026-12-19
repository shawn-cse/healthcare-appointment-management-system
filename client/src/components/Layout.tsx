import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import api from '../api/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Department } from '../types/index.ts';
import { Icon } from './Icons.tsx';
import { PageContent, dashboardPath, profilePath, rolePath } from './Navigation.tsx';

interface NavItem {
  to: string;
  label: string;
  icon: string;
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.innerWidth > 900 && localStorage.getItem('gh_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.body.classList.remove('public-layout');
    document.body.classList.add('app-layout');
    if (collapsed) document.body.classList.add('sidebar-collapsed');
    else document.body.classList.remove('sidebar-collapsed');
    if (mobileNavOpen) document.body.classList.add('nav-open');
    else document.body.classList.remove('nav-open');
    return () => {
      document.body.classList.remove('app-layout', 'sidebar-collapsed', 'nav-open');
    };
  }, [collapsed, mobileNavOpen]);

  useEffect(() => {
    setMobileNavOpen(false);
    setDropdownOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
        setMobileNavOpen(false);
      }
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  if (!user) return null;

  const dashboard = { to: dashboardPath(user.role), label: 'Dashboard', icon: 'ic-grid' };
  const appointments = { to: rolePath(user.role, 'appointments'), label: 'Appointments', icon: 'ic-calendar' };
  const payments = { to: rolePath(user.role, 'payments'), label: 'Payments', icon: 'ic-wallet' };
  const refunds = { to: rolePath(user.role, 'refunds'), label: 'Refunds', icon: 'ic-wallet' };
  const complaints = { to: rolePath(user.role, 'service/complaints'), label: 'Complaints', icon: 'ic-alert' };
  const directory = { to: rolePath(user.role, 'staff'), label: 'Doctors & Staff', icon: 'ic-users' };
  const support = { to: rolePath(user.role, 'complaints'), label: 'Support', icon: 'ic-help' };
  const personalComplaints = { ...support, label: 'Complaint & Support' };
  const groups: { label?: string; items: NavItem[] }[] = [];
  if (!user.is_active) {
    groups.push({ items: [user.role === 'patient' ? personalComplaints : support] });
  } else if (user.role === 'patient') {
    groups.push({ items: [dashboard,
      { to: '/doctors', label: 'Find doctors', icon: 'ic-stethoscope' },
      { ...appointments, label: 'My appointments' }, { ...payments, label: 'My payments' },
      { ...support, label: 'Complaint & Support' },
    ] });
  } else if (user.role === 'doctor') {
    groups.push({ items: [
      dashboard,
      { ...appointments, label: 'Manage Appointments' },
      { to: rolePath(user.role, 'schedules'), label: 'My Schedule', icon: 'ic-clock' },
      ...(user.doctor_profile_id ? [{ to: `/doctors/${user.doctor_profile_id}/rules`, label: 'Fees & Booking Rules', icon: 'ic-settings' }] : []),
    ] }, { label: 'Clinic & Support', items: [
      { to: rolePath(user.role, 'reports'), label: 'My Reports', icon: 'ic-chart' },
      { ...complaints, label: 'Complaints Management' },
      { to: rolePath(user.role, 'bulk-sms'), label: 'Bulk SMS', icon: 'ic-chat' },
      { ...directory, label: 'Doctor & Staff List' },
    ] });
  } else if (user.role === 'receptionist') {
    groups.push({ items: [dashboard, appointments, { to: rolePath(user.role, 'register-booking'), label: 'Register booking', icon: 'ic-plus' }, payments, refunds] },
      { label: 'Hospital', items: [directory, { to: rolePath(user.role, 'bulk-sms'), label: 'Bulk SMS', icon: 'ic-chat' }] });
  } else {
    groups.push(
      { items: [dashboard, appointments, { to: rolePath(user.role, 'register-booking'), label: 'Register booking', icon: 'ic-plus' }] },
      { label: 'Hospital', items: [directory,
        { to: rolePath(user.role, 'patients'), label: 'Patients', icon: 'ic-user' },
        { to: rolePath(user.role, 'departments'), label: 'Departments', icon: 'ic-building' },
        { to: rolePath(user.role, 'rooms'), label: 'Rooms', icon: 'ic-building' },
        { ...complaints, label: 'Complaints Management' },
        { to: rolePath(user.role, 'bulk-sms'), label: 'Bulk SMS', icon: 'ic-chat' },
      ] },
      { label: 'Finance', items: [payments, refunds] },
      { label: 'Oversight', items: [
        { to: rolePath(user.role, 'reports'), label: 'Reports & Analytics', icon: 'ic-chart' },
        { to: rolePath(user.role, 'activity-log'), label: 'Activity log', icon: 'ic-clipboard' },
      ] },
    );
  }

  const toggleNav = () => {
    if (window.innerWidth <= 900) {
      setMobileNavOpen((prev) => !prev);
    } else {
      setCollapsed((prev) => {
        const next = !prev;
        try {
          localStorage.setItem('gh_sidebar_collapsed', next ? 'true' : 'false');
        } catch {
          // ignore
        }
        return next;
      });
    }
  };

  const handleLogout = () => {
    const portal = logout();
    showToast('You have been successfully signed out.', 'success');
    navigate(`/login/${portal}`);
  };

  const workspaceLabel =
    user.role === 'admin'
      ? 'Administration'
      : user.role === 'doctor'
        ? 'Doctor Workspace'
        : user.role === 'receptionist'
          ? 'Front Desk'
          : 'Patient Portal';

  const initials =
    ((user.first_name || '').slice(0, 1) + (user.last_name || '').slice(0, 1)).toUpperCase() ||
    user.username.slice(0, 2).toUpperCase();

  const todayFormatted = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date());

  return (
    <>
      <div className="sidebar-scrim" onClick={() => setMobileNavOpen(false)} />
      <aside className="sidebar" id="sidebar">
        <div className="sidebar-header-row">
          <Link className="brand sidebar-brand" to={dashboardPath(user.role)}>
            <span className="brand-mark-emblem">
              <svg className="brand-logo-icon" viewBox="0 0 40 40">
                <use href="#ic-hospital-logo" />
              </svg>
            </span>
            <span className="brand-text-wrap">
              <strong>Green Hospital</strong>
              <small>{user.role === 'patient' ? 'Patient Portal' : 'Clinical Management'}</small>
            </span>
          </Link>
        </div>
        <div className="sidebar-scroll">
          <nav className="nav-list" aria-label="Main navigation">
            {groups.map((group, index) => <div className="nav-group" key={group.label || index}>
              {group.label && <div className="nav-eyebrow">{group.label}</div>}
              {group.items.map((item) => <NavLink key={item.to} to={item.to} end={item.to === '/doctors'} className={({ isActive }) =>
                isActive || (item.to === '/service/complaints' && location.pathname === '/service/support') ? 'active' : ''
              }>
                <Icon id={item.icon} /> <span>{item.label}</span>
              </NavLink>)}
            </div>)}
          </nav>
        </div>
      </aside>

      <div className="app-shell">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="sidebar-toggle-btn"
              id="sidebar-toggle-btn"
              onClick={toggleNav}
              aria-label="Toggle side menu"
              title="Toggle side menu"
            >
              <svg className="icon chevron-left" viewBox="0 0 24 24">
                <path
                  d="M15 19l-7-7 7-7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <svg className="icon chevron-right" viewBox="0 0 24 24">
                <path
                  d="M9 5l7 7-7 7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <div className="topbar-collapsed-brand" id="topbar-collapsed-brand">
              <Link className="brand" to={dashboardPath(user.role)}>
                <span className="brand-mark-emblem">
                  <svg className="brand-logo-icon" viewBox="0 0 40 40">
                    <use href="#ic-hospital-logo" />
                  </svg>
                </span>
                <strong>Green Hospital</strong>
              </Link>
            </div>
            <div className="topbar-breadcrumb">
              <span className="breadcrumb-prefix">Green Hospital</span>
              <span className="breadcrumb-separator">/</span>
              <span className="breadcrumb-current">{workspaceLabel}</span>
            </div>
          </div>

          <div className="topbar-right">
            <span className="today-chip">
              <Icon id="ic-clock" />
              {todayFormatted}
            </span>

            <div
              className={`profile-dropdown-wrap ${dropdownOpen ? 'is-open' : ''}`}
              id="profile-dropdown-wrap"
              ref={dropdownRef}
            >
              <button
                type="button"
                className="profile-chip profile-trigger"
                id="profile-trigger-btn"
                aria-expanded={dropdownOpen}
                aria-haspopup="true"
                onClick={(e) => {
                  e.stopPropagation();
                  setDropdownOpen((prev) => !prev);
                }}
              >
                <span className="avatar avatar-small">
                  {user.avatar ? (
                    <img src={user.avatar} alt={user.display_name} />
                  ) : (
                    initials
                  )}
                </span>
                <span className="profile-chip-text">
                  <b>{user.display_name}</b>
                  <small>{user.role_display}</small>
                </span>
                <svg className="icon dropdown-chevron" viewBox="0 0 24 24">
                  <path
                    d="m6 9 6 6 6-6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>

              <div className="profile-dropdown-menu" id="profile-dropdown-menu" role="menu">
                <div className="dropdown-user-header">
                  <span className="avatar avatar-medium">
                    {user.avatar ? (
                      <img src={user.avatar} alt={user.display_name} />
                    ) : (
                      initials
                    )}
                  </span>
                  <div className="dd-user-meta">
                    <strong className="dd-user-name">{user.display_name}</strong>
                    <span className="dd-user-email">{user.email || user.username}</span>
                    <span className="role-pill-badge">{user.role_display}</span>
                  </div>
                </div>
                <div className="dropdown-divider" />
                {user.is_active && <div className="dropdown-links-list">
                  <Link to={profilePath(user.role)} className="dropdown-link-item" role="menuitem">
                    <Icon id="ic-settings" />
                    <span>Profile Settings</span>
                  </Link>
                </div>}
                <div className="dropdown-divider" />
                <div className="dropdown-logout-form">
                  <button
                    type="button"
                    className="dropdown-link-item dropdown-logout-action"
                    role="menuitem"
                    onClick={handleLogout}
                  >
                    <Icon id="ic-log-out" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="main-content" id="main-content">
          <PageContent>{children}</PageContent>
          <footer className="app-footer">
            <span>
              © {new Date().getFullYear()} Green Hospital. Clinical Care &amp; Patient Management
              System.
            </span>
          </footer>
        </main>
      </div>
    </>
  );
}

export function PublicLayout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [navExpanded, setNavExpanded] = useState(false);
  const [footerDepartments, setFooterDepartments] = useState<Department[]>([]);

  useEffect(() => {
    let active = true;
    api
      .get<{ departments: Department[] }>('/catalog/departments')
      .then((res) => {
        if (active) setFooterDepartments((res.data.departments || []).slice(0, 6));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setNavExpanded(false);
  }, [location.pathname, location.search, location.hash]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNavExpanded(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.body.classList.remove('app-layout', 'sidebar-collapsed', 'nav-open');
    document.body.classList.add('public-layout');
    return () => {
      document.body.classList.remove('public-layout');
    };
  }, []);

  return (
    <>
      <div className="header-top-bar">
        <div className="container header-top-inner">
          <div className="top-info-item">
            <Icon id="ic-phone" />
            <span className="top-info-text">
              24/7 Appointment &amp; Emergency Hotline:{' '}
              <a href="tel:+88096100016211" className="top-bar-hotline">
                <strong>+88096100016211</strong>
              </a>
            </span>
          </div>
          <div className="top-info-item hidden-mobile">
            <Icon id="ic-clock" />
            <span className="top-info-text">
              Outpatient Clinics: <strong>8:00 AM – 10:00 PM</strong> · Emergency: <strong>24/7</strong>
            </span>
          </div>
        </div>
      </div>

      <header className="public-header">
        <div className="container public-header-inner">
          <Link className="brand" to="/">
            <span className="brand-mark-emblem">
              <svg className="brand-logo-icon" viewBox="0 0 40 40">
                <use href="#ic-hospital-logo" />
              </svg>
            </span>
            <span>
              <strong>Green Hospital</strong>
              <small>Medical Center &amp; Diagnostic</small>
            </span>
          </Link>

          <nav
            className={`public-links ${navExpanded ? 'nav-expanded' : ''}`}
            id="public-navigation"
            aria-label="Primary navigation"
          >
            <NavLink to="/" end className={({ isActive }) => (isActive ? 'is-nav-active' : '')} onClick={() => setNavExpanded(false)}>
              Home
            </NavLink>
            <NavLink to="/doctors" className={({ isActive }) => (isActive ? 'is-nav-active' : '')} onClick={() => setNavExpanded(false)}>
              Find Doctors
            </NavLink>
            <NavLink to="/specialties" className={({ isActive }) => (isActive ? 'is-nav-active' : '')} onClick={() => setNavExpanded(false)}>
              Departments
            </NavLink>
            <NavLink to="/hospital-info" className={({ isActive }) => (isActive ? 'is-nav-active' : '')} onClick={() => setNavExpanded(false)}>
              Hospital Info
            </NavLink>
          </nav>

          <div className="public-header-actions">
            <Link className="button button-primary button-sm" to="/login">
              Sign In <Icon id="ic-arrow" />
            </Link>
            <button
              type="button"
              className="icon-button mobile-toggle public-mobile-toggle"
              onClick={() => setNavExpanded((prev) => !prev)}
              aria-label="Toggle navigation"
              aria-controls="public-navigation"
              aria-expanded={navExpanded}
            >
              <Icon id="ic-menu" />
            </button>
          </div>
        </div>
      </header>

      <main className="public-main-content">
        <PageContent>{children}</PageContent>
      </main>

      <footer className="public-footer">
        <div className="container">
          <div className="footer-grid">
            <div className="footer-col">
              <div className="brand footer-brand">
                <span className="brand-mark-emblem">
                  <svg className="brand-logo-icon" viewBox="0 0 40 40">
                    <use href="#ic-hospital-logo" />
                  </svg>
                </span>
                <span>
                  <strong>Green Hospital</strong>
                  <small>Medical Center &amp; Diagnostic</small>
                </span>
              </div>
              <p className="footer-desc">
                Multi-specialty outpatient consultations, diagnostic services, and 24/7 emergency
                care in Mirpur, Dhaka with transparent fees and structured queue scheduling.
              </p>
              <div className="footer-badge-wrap">
                <span className="status status-confirmed">&#10003; DGHS Approved</span>
                <span className="status status-paid">24/7 Emergency</span>
              </div>
            </div>

            <div className="footer-col">
              <h4 className="footer-heading">Quick Links</h4>
              <ul className="footer-link-list">
                <li>
                  <Link to="/doctors">Find a Specialist</Link>
                </li>
                <li>
                  <Link to="/specialties">Medical Departments</Link>
                </li>
                <li>
                  <Link to="/hospital-info">Hospital Info &amp; Policies</Link>
                </li>
                <li>
                  <Link to="/login/patient">Patient Portal</Link>
                </li>
                <li>
                  <Link to="/register">Create Patient Account</Link>
                </li>
                <li>
                  <Link to="/login/staff">Doctor &amp; Staff Workspace</Link>
                </li>
              </ul>
            </div>

            <div className="footer-col">
              <h4 className="footer-heading">Departments</h4>
              <ul className="footer-link-list">
                {footerDepartments.length ? (
                  footerDepartments.map((dep) => (
                    <li key={dep.id}>
                      <Link to={`/doctors?department=${dep.id}`}>{dep.name}</Link>
                    </li>
                  ))
                ) : (
                  <li>
                    <Link to="/doctors">Browse All Specialists</Link>
                  </li>
                )}
              </ul>
            </div>

            <div className="footer-col">
              <h4 className="footer-heading">Visit &amp; Contact</h4>
              <div className="footer-contact-item">
                <Icon id="ic-map-pin" />
                <div>
                  <b>Address</b>
                  <p>Mirpur, Dhaka, Bangladesh</p>
                </div>
              </div>
              <div className="footer-contact-item">
                <Icon id="ic-phone" />
                <div>
                  <b>24/7 Hotline</b>
                  <p>
                    <a href="tel:+88096100016211">
                      <b>+88096100016211</b>
                    </a>
                  </p>
                </div>
              </div>
              <div className="footer-contact-item">
                <Icon id="ic-clock" />
                <div>
                  <b>Clinic Hours</b>
                  <p>OPD: 8:00 AM – 10:00 PM · Emergency: 24/7</p>
                </div>
              </div>
            </div>
          </div>

          <div className="footer-bottom-bar">
            <span>
              © {new Date().getFullYear()} Green Hospital, Mirpur, Dhaka. All rights reserved.
            </span>
          </div>
        </div>
      </footer>
    </>
  );
}
