import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { useAuth } from '../context/AuthContext.tsx';

interface HomeCatalogResponse {
  hospital: {
    name: string;
    phone: string;
    address: string;
  };
  departments: Array<{ id: number }>;
  doctor_count: number;
}

const POLICIES = [
  {
    icon: 'ic-calendar',
    title: 'Appointment Scheduling & Queue',
    text: 'Consultations follow each specialist’s weekly chamber schedule and issue an automatic queue number. Standard online bookings can be placed up to 60 days in advance.',
  },
  {
    icon: 'ic-wallet',
    title: 'Transparent Consultation Fees',
    text: 'First Visit, Follow-up, and Report Review fees are displayed clearly on every doctor’s profile. Follow-up and report rates apply within the doctor’s eligibility window.',
  },
  {
    icon: 'ic-check',
    title: 'Payment Options & Deadlines',
    text: 'Pay online during booking or at the chamber reception desk where cash is supported. Unpaid reservations with a payment deadline expire automatically when the window closes.',
  },
  {
    icon: 'ic-alert',
    title: 'Cancellations & Refunds',
    text: 'Cancel or request a reschedule through the Patient Portal before the consultation begins. Hospital-initiated cancellations are refunded in full; patient cancellations follow the doctor’s published policy.',
  },
];

const sectionTitles = {
  about: 'About Green Hospital',
  contact: 'Location & Visiting Hours',
  policy: 'Patient & Booking Policies',
};

export default function HospitalInfoPage({ section }: { section?: keyof typeof sectionTitles }) {
  const { user } = useAuth();
  const [hospital, setHospital] = useState({
    name: 'Green Hospital',
    phone: '+88096100016211',
    address: 'Mirpur, Dhaka, Bangladesh',
  });
  const [counts, setCounts] = useState<{ doctors: number | null; departments: number | null }>({
    doctors: null,
    departments: null,
  });

  useEffect(() => {
    api
      .get<HomeCatalogResponse>('/catalog/home')
      .then((res) => {
        if (res.data.hospital) {
          setHospital((prev) => ({
            name: res.data.hospital.name || prev.name,
            phone: res.data.hospital.phone || prev.phone,
            address: res.data.hospital.address || prev.address,
          }));
        }
        setCounts({
          doctors: typeof res.data.doctor_count === 'number' ? res.data.doctor_count : null,
          departments: Array.isArray(res.data.departments) ? res.data.departments.length : null,
        });
      })
      .catch(() => {});
  }, []);

  return (
    <div className="container hospital-info-page">
      <header className="panel hospital-info-header">
        <div>
          <h1>{section ? sectionTitles[section] : 'Hospital Information'}</h1>
          {(!section || section === 'about') && (
            <p>
              Outpatient specialist consultations, diagnostics, and 24/7 emergency care at{' '}
              <strong>{hospital.name}</strong>.
            </p>
          )}
        </div>
        <div className="hospital-info-header-actions">
          {section && (
            <Link to="/hospital-info" className="button button-outline button-sm">
              All Hospital Info
            </Link>
          )}
          <Link to="/doctors" className="button button-primary button-sm">
            Find Doctors <Icon id="ic-arrow" />
          </Link>
          <Link
            to={user ? '/complaints' : '/login/patient?next=%2Fcomplaints'}
            className="button button-outline button-sm"
          >
            Patient Support
          </Link>
        </div>
      </header>

      {section !== 'policy' && (
        <div className={section ? undefined : 'hospital-info-top-grid'}>
          {(!section || section === 'about') && (
            <section className="panel hospital-concise-card">
              <div className="hospital-concise-title">
                <span className="home-info-card-icon">
                  <Icon id="ic-building" />
                </span>
                <h2>Overview</h2>
              </div>
              <p className="hospital-concise-desc">
                {hospital.name} delivers multi-specialty outpatient care and diagnostic services
                with upfront fee visibility and organized chamber reception.
              </p>
              <ul className="hospital-concise-list">
                <li>
                  <strong>Medical Team:</strong>{' '}
                  {counts.doctors !== null
                    ? `${counts.doctors}+ active specialist doctors`
                    : 'Verified specialist doctors'}
                  {counts.departments !== null ? ` across ${counts.departments} departments` : ''}.
                </li>
                <li>
                  <strong>Organized Visits:</strong> Every booking includes a confirmed queue
                  number, assigned room, and reception contact.
                </li>
                <li>
                  <strong>Digital Portal:</strong> Book appointments, download visit slips, track
                  payments, and submit support requests online.
                </li>
              </ul>
            </section>
          )}

          {(!section || section === 'contact') && (
            <section className="panel hospital-concise-card">
              <div className="hospital-concise-title">
                <span className="home-info-card-icon">
                  <Icon id="ic-phone" />
                </span>
                <h2>Hours &amp; Contact</h2>
              </div>
              <dl className="hospital-contact-dl">
                <div>
                  <dt>24/7 Hotline</dt>
                  <dd>
                    <a href={`tel:${hospital.phone}`}>{hospital.phone}</a>
                  </dd>
                </div>
                <div>
                  <dt>Address</dt>
                  <dd>{hospital.address}</dd>
                </div>
                <div>
                  <dt>Outpatient Clinics</dt>
                  <dd>8:00 AM – 10:00 PM (Daily)</dd>
                </div>
                <div>
                  <dt>Emergency Wing</dt>
                  <dd>Open 24 Hours / 7 Days</dd>
                </div>
              </dl>
            </section>
          )}
        </div>
      )}

      {(!section || section === 'policy') && (
        <section className="panel hospital-concise-card">
          <div className="hospital-concise-title">
            <span className="home-info-card-icon">
              <Icon id="ic-clipboard" />
            </span>
            <h2>Booking, Fee &amp; Refund Policies</h2>
          </div>
          <div className="hospital-policy-grid">
            {POLICIES.map((item) => (
              <article key={item.title} className="hospital-policy-card">
                <div className="hospital-policy-card-head">
                  <span className="hospital-policy-icon">
                    <Icon id={item.icon} />
                  </span>
                  <h3>{item.title}</h3>
                </div>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
