import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { LoadingScreen } from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { Department, Doctor } from '../types/index.ts';

type HomeCatalog = {
  departments: Department[];
  doctors?: Doctor[];
  doctor_count?: number;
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
  {
    step: '01',
    title: 'Select a Specialist',
    description: 'Search by doctor name or medical department and review qualifications, room, and fees.',
  },
  {
    step: '02',
    title: 'Choose Date & Queue Slot',
    description: 'Pick an open consultation window from the doctor’s weekly schedule with real-time availability.',
  },
  {
    step: '03',
    title: 'Confirm & Visit Chamber',
    description: 'Complete booking online or at reception and arrive with your confirmed queue number.',
  },
];

export default function HomePage({ specialtiesOnly = false }: { specialtiesOnly?: boolean }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [catalog, setCatalog] = useState<HomeCatalog>();
  const [loadError, setLoadError] = useState(false);
  const [deptFilter, setDeptFilter] = useState('');
  const [selectedDepartment, setSelectedDepartment] = useState('');

  const departments = catalog?.departments || [];
  const doctors = catalog?.doctors || [];
  const doctorCount = typeof catalog?.doctor_count === 'number' ? catalog.doctor_count : doctors.length;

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
    <div className="home-page">
      <section className="gh-hero" aria-labelledby="home-title">
        <div className="home-width gh-hero-grid">
          <div className="gh-hero-copy">
            <span className="gh-eyebrow">Outpatient &amp; Diagnostic Care</span>
            <h1 id="home-title">Find the right specialist and book your visit online</h1>
            <p className="gh-hero-lead">
              Search verified consultants by name or specialty, compare transparent consultation fees,
              and reserve your chamber queue slot without waiting in line.
            </p>

            <form className="gh-search-bar" role="search" aria-label="Doctor directory" onSubmit={searchDoctors}>
              <label className="gh-search-input-wrap">
                <Icon id="ic-search" />
                <input
                  name="q"
                  type="search"
                  aria-label="Doctor name or specialty"
                  placeholder="Search doctor name, symptom, or specialty..."
                />
              </label>
              {departments.length > 0 && (
                <select
                  className="gh-search-select"
                  aria-label="Filter by department"
                  value={selectedDepartment}
                  onChange={(e) => setSelectedDepartment(e.target.value)}
                >
                  <option value="">All departments</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={String(dept.id)}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              )}
              <button type="submit" className="home-primary-button">
                Search <Icon id="ic-arrow" />
              </button>
            </form>

            <dl className="gh-hero-stats">
              <div>
                <dt>{doctorCount > 0 ? `${doctorCount}+` : 'Verified'}</dt>
                <dd>Specialist Doctors</dd>
              </div>
              <div>
                <dt>{departments.length > 0 ? departments.length : 'Multi'}</dt>
                <dd>Clinical Departments</dd>
              </div>
              <div>
                <dt>24/7</dt>
                <dd>Emergency &amp; Support</dd>
              </div>
            </dl>
          </div>

          <aside className="gh-hero-panel" aria-label="Quick patient actions">
            <div className="gh-hero-panel-head">
              <span className="gh-panel-tag">Patient Access</span>
              <h2>Manage your care online</h2>
            </div>

            <div className="gh-panel-links">
              <Link className="gh-panel-link" to="/doctors">
                <span className="gh-icon-badge">
                  <Icon id="ic-stethoscope" />
                </span>
                <div>
                  <strong>Browse Specialists</strong>
                  <small>Compare fees, rooms &amp; weekly schedules</small>
                </div>
                <Icon id="ic-arrow" className="icon gh-card-arrow" />
              </Link>

              <Link
                className="gh-panel-link"
                to={user ? '/appointments' : '/login/patient?next=%2Fappointments'}
              >
                <span className="gh-icon-badge">
                  <Icon id="ic-calendar" />
                </span>
                <div>
                  <strong>My Appointments</strong>
                  <small>Check queue status, payments &amp; visit slips</small>
                </div>
                <Icon id="ic-arrow" className="icon gh-card-arrow" />
              </Link>

              <Link className="gh-panel-link" to={user ? '/dashboard' : '/register'}>
                <span className="gh-icon-badge">
                  <Icon id="ic-user" />
                </span>
                <div>
                  <strong>{user ? 'Open Patient Portal' : 'Create Patient Account'}</strong>
                  <small>
                    {user ? 'Go to your personal dashboard' : 'Register once for faster bookings'}
                  </small>
                </div>
                <Icon id="ic-arrow" className="icon gh-card-arrow" />
              </Link>
            </div>

            <div className="gh-hero-panel-foot">
              <span>Questions about fees or refunds?</span>
              <Link to="/policy">View hospital policies</Link>
            </div>
          </aside>
        </div>
      </section>

      <section className="home-width gh-section" aria-labelledby="home-departments-title">
        <div className="gh-section-head">
          <div>
            <span className="gh-section-kicker">Specialties</span>
            <h2 id="home-departments-title">Medical Departments</h2>
            <p>Select a department to view available doctors and consultation schedules.</p>
          </div>
          <Link className="home-secondary-button" to="/specialties">
            All departments <Icon id="ic-arrow" />
          </Link>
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
                  <Icon id="ic-arrow" className="icon gh-card-arrow" />
                </Link>
              </li>
            ))}
          </ul>
        ) : loadError || catalog ? (
          <div className="gh-empty-box">
            <p>{loadError ? 'Departments could not be loaded.' : 'No departments are currently listed.'}</p>
            <Link className="home-primary-button" to="/doctors">
              Browse Doctors <Icon id="ic-arrow" />
            </Link>
          </div>
        ) : (
          <LoadingScreen label="Loading departments..." />
        )}
      </section>

      {doctors.length > 0 && (
        <section className="gh-section-tinted" aria-labelledby="home-doctors-title">
          <div className="home-width gh-section">
            <div className="gh-section-head">
              <div>
                <span className="gh-section-kicker">Consultants</span>
                <h2 id="home-doctors-title">Featured Specialists</h2>
                <p>Book directly with our active specialists across key departments.</p>
              </div>
              <Link className="home-secondary-button" to="/doctors">
                View all doctors <Icon id="ic-arrow" />
              </Link>
            </div>

            <div className="gh-doctor-grid">
              {doctors.slice(0, 6).map((doctor) => {
                const room = doctor.chamber?.room_number || doctor.active_room || doctor.room_number;
                return (
                  <article key={doctor.id} className="gh-doctor-card">
                    <div className="gh-doctor-top">
                      <div className="gh-doctor-avatar">
                        {doctor.avatar ? (
                          <img src={doctor.avatar} alt={doctor.full_doctor_title} />
                        ) : (
                          <Icon id={doctor.default_avatar} className="gh-doctor-avatar-svg" />
                        )}
                      </div>
                      <div className="gh-doctor-meta">
                        {doctor.department && (
                          <span className="gh-dept-pill">{doctor.department.name}</span>
                        )}
                        <h3>{doctor.full_doctor_title}</h3>
                        {doctor.designation && <p>{doctor.designation}</p>}
                      </div>
                    </div>

                    <dl className="gh-doctor-facts">
                      {doctor.initial_fee > 0 && (
                        <div>
                          <dt>Consultation</dt>
                          <dd>৳{doctor.initial_fee}</dd>
                        </div>
                      )}
                      {room && (
                        <div>
                          <dt>Chamber</dt>
                          <dd>Room {room}</dd>
                        </div>
                      )}
                      {doctor.assigned_days_text && (
                        <div>
                          <dt>Days</dt>
                          <dd>{doctor.assigned_days_text}</dd>
                        </div>
                      )}
                    </dl>

                    <div className="gh-doctor-actions">
                      <Link
                        className="home-secondary-button gh-btn-sm"
                        to={`/doctors/${doctor.profile_slug}`}
                      >
                        View Profile
                      </Link>
                      <Link
                        className="home-primary-button gh-btn-sm"
                        to={`/doctors/${doctor.profile_slug}/booking`}
                      >
                        Book Slot
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      )}

      <section className="home-width gh-section" aria-labelledby="home-steps-title">
        <div className="gh-section-head">
          <div>
            <span className="gh-section-kicker">Simple Process</span>
            <h2 id="home-steps-title">How Online Booking Works</h2>
            <p>Three clear steps from finding a specialist to your consultation.</p>
          </div>
        </div>

        <ol className="gh-steps-grid">
          {BOOKING_STEPS.map((item) => (
            <li key={item.step} className="gh-step-card">
              <span className="gh-step-num">{item.step}</span>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="home-width gh-cta-section">
        <div className="gh-cta-band">
          <div className="gh-cta-copy">
            <h2>Ready to schedule or manage a visit?</h2>
            <p>
              Patients can track appointments, payments, and support tickets online. Doctors and
              hospital staff can access their clinical workspace.
            </p>
          </div>
          <div className="gh-cta-actions">
            <Link className="gh-cta-btn-light" to="/login/patient">
              Patient Portal <Icon id="ic-arrow" />
            </Link>
            <Link className="gh-cta-btn-ghost" to="/login/staff">
              Staff Workspace
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
