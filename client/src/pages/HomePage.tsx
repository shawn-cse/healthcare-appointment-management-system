import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { LoadingScreen } from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { Department, Doctor } from '../types/index.ts';
import '../styles/home-landing.css';

type HomeCatalog = {
  departments: Department[];
  doctors?: Doctor[];
  hospital: { name: string; phone: string; address: string };
};

const departmentIcons = new Map([
  ['cardiology', 'ic-activity'],
  ['general-medicine', 'ic-clipboard'],
  ['pediatrics', 'ic-users'],
  ['neurology', 'ic-stethoscope'],
  ['orthopedics', 'ic-plus'],
  ['gynecology-and-obstetrics', 'ic-user'],
]);

const BOOKING_STEPS = [
  { icon: 'ic-stethoscope', title: 'Review your options', description: 'Choose a doctor and check the fee for your visit type.' },
  { icon: 'ic-calendar', title: 'Reserve a consultation', description: 'Select a session, then sign in and choose a payment method.' },
  { icon: 'ic-clipboard', title: 'Check your visit details', description: 'Open My appointments to find your queue number and visit slip.' },
];

const consultationFeeFormat = new Intl.NumberFormat('en-BD', { maximumFractionDigits: 2 });

export default function HomePage({ specialtiesOnly = false }: { specialtiesOnly?: boolean }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [catalog, setCatalog] = useState<HomeCatalog>();
  const [loadError, setLoadError] = useState(false);
  const [deptFilter, setDeptFilter] = useState('');
  const [selectedDepartment, setSelectedDepartment] = useState('');

  const departments = catalog?.departments || [];
  const doctors = catalog?.doctors || [];

  const featuredDepartments = useMemo(() => {
    const prioritized = [...departmentIcons.keys()].flatMap((slug) =>
      departments.filter((department) => department.slug === slug)
    );
    const remaining = departments.filter((department) => !departmentIcons.has(department.slug));
    return [...prioritized, ...remaining].slice(0, 6);
  }, [departments]);

  const filteredDepartments = useMemo(() => {
    if (!specialtiesOnly) return featuredDepartments;
    const term = deptFilter.trim().toLowerCase();
    if (!term) return departments;
    return departments.filter(
      (d) =>
        d.name.toLowerCase().includes(term) ||
        (d.description || '').toLowerCase().includes(term)
    );
  }, [specialtiesOnly, featuredDepartments, departments, deptFilter]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<HomeCatalog>('/catalog/home', { signal: controller.signal })
      .then(({ data }) => setCatalog(data))
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true);
      });
    return () => controller.abort();
  }, []);

  function searchDoctors(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const query = String(formData.get('q') || '').trim();
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (selectedDepartment) params.set('department', selectedDepartment);
    const search = params.toString();
    navigate({ pathname: '/doctors', search: search ? `?${search}` : '' });
  }

  if (specialtiesOnly) {
    return (
      <div className="home-page">
        <section className="gh-page-banner">
          <div className="home-width gh-page-banner-inner">
            <div>
              <span className="gh-eyebrow">Clinical Specialties</span>
              <h1>Medical Departments</h1>
              <p>
                Choose a department to view specialist doctors, consultation fees, and weekly
                chamber schedules.
              </p>
            </div>
            <div className="gh-dept-filter-box">
              <Icon id="ic-search" />
              <input
                type="search"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                placeholder="Filter departments..."
                aria-label="Filter departments"
              />
            </div>
          </div>
        </section>

        <section className="home-width gh-section">
          {filteredDepartments.length > 0 ? (
            <ul className="gh-department-grid">
              {filteredDepartments.map((department) => (
                <li key={department.id}>
                  <Link className="gh-department-card" to={`/doctors?department=${department.id}`}>
                    <span className="gh-icon-badge">
                      <Icon id={departmentIcons.get(department.slug) || 'ic-stethoscope'} />
                    </span>
                    <div className="gh-department-body">
                      <h3>{department.name}</h3>
                      {department.description && <p>{department.description}</p>}
                    </div>
                    <Icon id="ic-arrow" className="icon gh-card-arrow" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : loadError || catalog ? (
            <div className="gh-empty-box">
              <p>
                {loadError
                  ? 'Departments could not be loaded right now.'
                  : deptFilter
                    ? `No departments match "${deptFilter}".`
                    : 'No departments are currently listed.'}
              </p>
              <Link className="home-primary-button" to="/doctors">
                Browse All Doctors <Icon id="ic-arrow" />
              </Link>
            </div>
          ) : (
            <LoadingScreen label="Loading departments..." />
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="home-page gh-landing">
      <div className="home-width">
        <section className="gh-landing-hero" aria-labelledby="home-title">
          <div className="gh-landing-intro">
            <p className="gh-landing-location">
              <Icon id="ic-map-pin" /> {catalog?.hospital.address || 'Dhaka, Bangladesh'}
            </p>
            <h1 id="home-title">Book a specialist <em>consultation.</em></h1>
            <p className="gh-landing-lead">Compare fees and consultation schedules before choosing a doctor.</p>
            <form className="gh-search-bar" role="search" aria-label="Doctor directory" onSubmit={searchDoctors}>
              <label className="gh-search-input-wrap">
                <Icon id="ic-search" />
                <input name="q" type="search" aria-label="Doctor name or specialty" placeholder="Name or specialty" />
              </label>
              {departments.length > 0 && (
                <select className="gh-search-select" aria-label="Filter by department" value={selectedDepartment}
                  onChange={(event) => setSelectedDepartment(event.target.value)}>
                  <option value="">All departments</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>{department.name}</option>
                  ))}
                </select>
              )}
              <button type="submit" className="home-primary-button">Find a doctor</button>
            </form>

            {featuredDepartments.length > 0 && (
              <div className="gh-quick-chips" aria-label="Specialty shortcuts">
                {featuredDepartments.slice(0, 4).map((department) => (
                  <Link key={department.id} className="gh-quick-chip" to={`/doctors?department=${department.id}`}>
                    {department.name}
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="gh-landing-photo">
            <img src="/images/consultation.webp" alt="A doctor listening to a patient during a consultation"
              width={1200} height={800} fetchPriority="high" />
          </div>
        </section>

        <nav className="gh-landing-shortcuts" aria-label="Patient resources">
          <Link to={user ? '/appointments' : '/login/patient?next=%2Fappointments'}>
            <span className="gh-icon-badge"><Icon id="ic-calendar" /></span>
            <span><strong>My appointments</strong><small>Bookings, payments, and visit slips</small></span>
          </Link>
          <Link to="/contact">
            <span className="gh-icon-badge"><Icon id="ic-map-pin" /></span>
            <span><strong>Plan your visit</strong><small>Hospital address and clinic hours</small></span>
          </Link>
          <Link to="/policy">
            <span className="gh-icon-badge"><Icon id="ic-clipboard" /></span>
            <span><strong>Booking policies</strong><small>Payments, changes, and refunds</small></span>
          </Link>
        </nav>
      </div>

      <section className="home-width gh-section" aria-labelledby="home-departments-title">
        <div className="gh-section-head">
          <h2 id="home-departments-title">Browse by specialty</h2>
          <Link className="home-secondary-button" to="/specialties">All departments</Link>
        </div>
        {featuredDepartments.length > 0 ? (
          <ul className="gh-department-grid">
            {featuredDepartments.map((department) => (
              <li key={department.id}>
                <Link className="gh-department-card" to={`/doctors?department=${department.id}`}>
                  <span className="gh-icon-badge">
                    <Icon id={departmentIcons.get(department.slug) || 'ic-stethoscope'} />
                  </span>
                  <div className="gh-department-body">
                    <h3>{department.name}</h3>
                    {department.description && <p>{department.description}</p>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : loadError || catalog ? (
          <div className="gh-empty-box">
            <p>{loadError ? 'Unable to load departments.' : 'No departments are listed.'}</p>
            <Link className="home-secondary-button" to="/doctors">Browse all doctors</Link>
          </div>
        ) : (
          <LoadingScreen label="Loading departments…" />
        )}
      </section>

      {doctors.length > 0 && (
        <section className="gh-section-tinted" aria-labelledby="home-doctors-title">
          <div className="home-width gh-section">
            <div className="gh-section-head">
              <h2 id="home-doctors-title">Specialists at Green Hospital</h2>
              <Link className="home-secondary-button" to="/doctors">View all doctors</Link>
            </div>
            <div className="gh-doctor-grid">
              {doctors.slice(0, 3).map((doctor) => {
                const profileUrl = `/doctors/${doctor.profile_slug}`;
                const initials = [doctor.first_name, doctor.last_name].map((name) => name?.trim().charAt(0)).join('')
                  || doctor.name.trim().charAt(0);
                return (
                  <article key={doctor.id} className="gh-doctor-card">
                    <div className="gh-doctor-top">
                      <span className="gh-doctor-avatar" aria-hidden="true">
                        {doctor.avatar ? <img src={doctor.avatar} alt="" loading="lazy" /> : initials.toUpperCase()}
                      </span>
                      <div className="gh-doctor-meta">
                        {doctor.department && <span className="gh-dept-pill">{doctor.department.name}</span>}
                        <h3>{doctor.full_doctor_title}</h3>
                        {doctor.designation && <p>{doctor.designation}</p>}
                      </div>
                    </div>
                    <dl className="gh-landing-fee">
                      <dt>First visit</dt>
                      <dd>Tk. {consultationFeeFormat.format(doctor.initial_fee)}</dd>
                    </dl>
                    <div className="gh-doctor-actions">
                      <Link className="home-secondary-button" to={profileUrl} state={{ returnTo: '/' }}>View profile</Link>
                      {user?.role !== 'doctor' && (
                        <Link className="home-primary-button" to={`${profileUrl}/booking`} state={{ returnTo: '/' }}>
                          Book appointment
                        </Link>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      )}

      <section className="home-width gh-section" aria-labelledby="home-steps-title">
        <div className="gh-section-head"><h2 id="home-steps-title">How to book online</h2></div>
        <ol className="gh-steps-grid">
          {BOOKING_STEPS.map((item) => (
            <li key={item.title} className="gh-step-card">
              <span className="gh-icon-badge"><Icon id={item.icon} /></span>
              <div><h3>{item.title}</h3><p>{item.description}</p></div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
