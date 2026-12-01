import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { LoadingScreen } from '../components/UI.tsx';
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

export default function HomePage({ specialtiesOnly = false }: { specialtiesOnly?: boolean }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [catalog, setCatalog] = useState<HomeCatalog>();
  const [loadError, setLoadError] = useState(false);
  const { phone, address } = catalog?.hospital || defaultHospital;
  const departments = catalog?.departments || [];
  const featured = [...featuredDepartments.keys()].flatMap((slug) => departments.filter((department) => department.slug === slug));
  const displayed = specialtiesOnly ? departments : [
    ...featured,
    ...departments.filter((department) => !featuredDepartments.has(department.slug)),
  ].slice(0, 6);
  const Heading = specialtiesOnly ? 'h1' : 'h2';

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

  return <div className="home-page">
    {!specialtiesOnly && <section className="home-hero" aria-labelledby="home-title">
      <div className="home-width home-hero-grid">
        <div className="home-hero-copy">
          <div className="home-location"><Icon id="ic-map-pin" /> {address}</div>
          <h1 id="home-title">Book a specialist consultation</h1>
          <p>Search for a doctor and choose an available date and time.</p>
          <form className="home-doctor-search" role="search" aria-label="Doctor directory" onSubmit={searchDoctors}>
            <label className="home-search-field">
              <Icon id="ic-search" />
              <input name="q" type="search" aria-label="Doctor name or specialty" placeholder="Name or specialty" />
            </label>
            <button type="submit" className="home-primary-button">Find doctors <Icon id="ic-arrow" /></button>
          </form>
        </div>
        <nav className="home-visit-panel" aria-label="Visit shortcuts">
          <h2>Patient services</h2>
          <Link className="home-visit-link" to={user ? '/appointments' : '/login/patient?next=%2Fappointments'}>
            <span className="home-action-icon"><Icon id="ic-calendar" /></span>
            <span><strong>My appointments</strong><small>View your bookings</small></span>
            <Icon id="ic-arrow" className="icon home-end-icon" />
          </Link>
          <Link className="home-visit-link" to="/contact">
            <span className="home-action-icon"><Icon id="ic-map-pin" /></span>
            <span><strong>Location and hours</strong><small>Plan your hospital visit</small></span>
            <Icon id="ic-arrow" className="icon home-end-icon" />
          </Link>
          <a className="home-visit-link" href={`tel:${phone}`}>
            <span className="home-action-icon"><Icon id="ic-phone" /></span>
            <span><strong>Call the hospital</strong><small>{phone}</small></span>
            <Icon id="ic-arrow" className="icon home-end-icon" />
          </a>
        </nav>
      </div>
    </section>}

    <section className="home-width home-departments" aria-labelledby="home-departments-title">
      <div className="home-section-heading">
        <div><Heading id="home-departments-title">Departments</Heading><p>Choose a specialty to see available doctors.</p></div>
        {!specialtiesOnly && <Link className="home-secondary-button" to="/specialties">All departments <Icon id="ic-arrow" /></Link>}
      </div>
      {displayed.length > 0 ? <ul className="home-department-grid">
        {displayed.map((department) => <li key={department.id}>
          <Link className="home-department-link" to={`/doctors?department=${department.id}`}>
            <span className="home-action-icon"><Icon id={featuredDepartments.get(department.slug) || 'ic-stethoscope'} /></span>
            <div><h3>{department.name}</h3>{department.description && <p>{department.description}</p>}</div>
            <Icon id="ic-arrow" className="icon home-end-icon" />
          </Link>
        </li>)}
      </ul> : loadError || catalog ? <div className="home-department-empty">
        <p>{loadError ? 'Departments could not be loaded.' : 'No departments are currently listed.'}</p>
        <Link to="/doctors">Browse doctors</Link>
      </div> : <LoadingScreen label="Loading departments..." />}
    </section>
  </div>;
}
