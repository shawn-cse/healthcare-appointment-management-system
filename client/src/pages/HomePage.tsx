import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { Department } from '../types/index.ts';

type HomeCatalog = {
  departments: Department[];
  hospital: { name: string; phone: string; address: string };
};

const defaultHospital = { name: 'Green Hospital', phone: '+88096100016211', address: 'Mirpur, Dhaka' };
const featuredDepartments = new Map([
  ['cardiology', 'ic-activity'],
  ['general-medicine', 'ic-clipboard'],
  ['pediatrics', 'ic-users'],
  ['neurology', 'ic-stethoscope'],
  ['orthopedics', 'ic-plus'],
  ['gynecology-and-obstetrics', 'ic-user'],
]);
const featuredOrder = [...featuredDepartments.keys()];

const bookingSteps = [
  { icon: 'ic-search', title: 'Find a specialist', detail: 'Search by name or department, then compare consultation fees.' },
  { icon: 'ic-calendar', title: 'Choose a time', detail: "Open the doctor's profile and pick an available session." },
  { icon: 'ic-clipboard', title: 'Confirm your visit', detail: 'Sign in to finish booking and view the details in My Appointments.' },
];

export default function HomePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [catalog, setCatalog] = useState<HomeCatalog>();
  const [loadError, setLoadError] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const { name, phone, address } = catalog?.hospital || defaultHospital;
  const departments = catalog?.departments || [];
  const orderedDepartments = [
    ...featuredOrder.flatMap((slug) => departments.filter((department) => department.slug === slug)),
    ...departments.filter((department) => !featuredDepartments.has(department.slug)),
  ];
  const displayedDepartments = showAll ? orderedDepartments : orderedDepartments.slice(0, 6);
  const phoneLink = `tel:${phone}`;

  useEffect(() => {
    const controller = new AbortController();
    api.get<HomeCatalog>('/catalog/home', { signal: controller.signal })
      .then(({ data }) => setCatalog(data))
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, []);

  function searchDoctors(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get('q') || '').trim();
    navigate({ pathname: '/doctors', search: query ? new URLSearchParams({ q: query }).toString() : '' });
  }

  return (
    <div className="home-page">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-width home-hero-grid">
          <div className="home-hero-copy">
            <div className="home-location"><Icon id="ic-map-pin" /> {address}</div>
            <h1 id="home-title">Find the right <span>specialist.</span></h1>
            <p>Find doctors at {name}, compare consultation times and fees, and book your visit.</p>
            <form className="home-doctor-search" role="search" aria-label="Doctor directory" onSubmit={searchDoctors}>
              <label className="home-search-field">
                <Icon id="ic-search" />
                <input name="q" type="search" aria-label="Doctor name or specialty" placeholder="Name or specialty" />
              </label>
              <button type="submit" className="home-primary-button">Find a doctor <Icon id="ic-arrow" /></button>
            </form>
            <Link className="home-text-action" to="/#care">Browse departments <Icon id="ic-arrow" /></Link>
          </div>
          <img
            className="home-consultation-photo"
            src="/images/green-hospital-consultation-720.jpg"
            srcSet="/images/green-hospital-consultation-720.jpg 720w, /images/green-hospital-consultation-1448.jpg 1448w"
            sizes="(max-width: 760px) 94vw, (max-width: 1270px) 48vw, 650px"
            alt="A doctor listening to a patient during a consultation"
            width="1448"
            height="1086"
            fetchPriority="high"
          />
        </div>
      </section>

      <nav className="home-visit-bar" aria-label="Visit shortcuts">
        <div className="home-width home-visit-grid">
          <Link className="home-visit-link" to={user ? '/appointments' : '/login/patient?next=%2Fappointments'}>
            <span className="home-action-icon"><Icon id="ic-calendar" /></span>
            <span><strong>My appointments</strong><small>Patient portal</small></span>
            <Icon id="ic-arrow" className="icon home-end-icon" />
          </Link>
          <Link className="home-visit-link" to="/hospital-info#contact-us">
            <span className="home-action-icon"><Icon id="ic-map-pin" /></span>
            <span><strong>Plan your visit</strong><small>Location and clinic hours</small></span>
            <Icon id="ic-arrow" className="icon home-end-icon" />
          </Link>
          <a className="home-visit-link" href={phoneLink}>
            <span className="home-action-icon"><Icon id="ic-phone" /></span>
            <span><strong>Call the hospital</strong><small>{phone}</small></span>
            <Icon id="ic-arrow" className="icon home-end-icon" />
          </a>
        </div>
      </nav>

      <section id="care" className="home-width home-departments" aria-labelledby="home-departments-title">
        <div className="home-section-heading">
          <div><h2 id="home-departments-title">Explore departments</h2><p>Choose a specialty to see available doctors.</p></div>
          {departments.length > 6 && <button type="button" className="home-secondary-button" aria-expanded={showAll}
            aria-controls="home-department-list" onClick={() => setShowAll((expanded) => !expanded)}>
            {showAll ? 'Show featured departments' : 'View all departments'} <Icon id="ic-arrow" />
          </button>}
        </div>
        {displayedDepartments.length > 0 ? <ul id="home-department-list" className="home-department-grid">
          {displayedDepartments.map((department) => <li key={department.id}>
            <Link className="home-department-link" to={`/doctors?department=${department.id}`}>
              <span className="home-action-icon"><Icon id={featuredDepartments.get(department.slug) || 'ic-stethoscope'} /></span>
              <div><h3>{department.name}</h3>{department.description && <p>{department.description}</p>}</div>
              <Icon id="ic-arrow" className="icon home-end-icon" />
            </Link>
          </li>)}
        </ul> : loadError || catalog ? <div className="home-department-empty">
          <p>{loadError ? 'Departments could not be loaded.' : 'No departments are currently listed.'}</p>
          <Link className="home-text-action" to="/doctors">Browse doctors <Icon id="ic-arrow" /></Link>
        </div> : <p role="status" className="home-department-loading">Loading departments&hellip;</p>}
      </section>

      <section className="home-booking-guide" aria-labelledby="home-booking-title">
        <div className="home-width home-guide-content">
          <h2 id="home-booking-title">How to book your visit</h2>
          <ol className="home-steps">
            {bookingSteps.map((step) => <li key={step.title}>
              <span className="home-action-icon"><Icon id={step.icon} /></span>
              <div><h3>{step.title}</h3><p>{step.detail}</p></div>
            </li>)}
          </ol>
        </div>
      </section>
    </div>
  );
}
