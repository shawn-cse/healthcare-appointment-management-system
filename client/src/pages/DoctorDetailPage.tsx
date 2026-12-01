import { Link, useLocation, useParams } from 'react-router-dom';
import { useDoctorCatalog } from '../api/useDoctorCatalog.ts';
import { Icon } from '../components/Icons.tsx';
import { ReturnLink } from '../components/Navigation.tsx';
import { LoadingScreen } from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { ProfessionalDetails } from '../components/DoctorCard.tsx';

export default function DoctorDetailPage() {
  const { identifier = '' } = useParams();
  const { pathname, search } = useLocation();
  const { user } = useAuth();
  const result = useDoctorCatalog(identifier);
  const doctor = result?.data?.doctor;
  const weeklySchedules = result?.data?.weekly_schedules ?? [];

  if (!result) {
    return (
      <>
        <LoadingScreen />
      </>
    );
  }

  if (!doctor) {
    return (
      <>
        <div className="container" style={{ padding: '48px 0' }}>
          <div className="panel empty-state">
            <h3>Specialist doctor not found</h3>
            <p>{result.error || 'The doctor profile is currently unavailable.'}</p>
            <ReturnLink to="/doctors" className="button button-primary button-sm">
              Back to Specialist Doctors
            </ReturnLink>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="doctor-profile-page container">
        <div className="profile-top-bar">
          <ReturnLink className="back-link" to="/doctors">
            ‹ Back to Specialist Doctors
          </ReturnLink>
          {user?.role !== 'doctor' && <Link className="button button-primary"
            to={`/doctors/${doctor.profile_slug}/booking`} state={{ returnTo: pathname + search }}>
            Make appointment <Icon id="ic-arrow" />
          </Link>}
        </div>

        <div className="doctor-profile-card panel">
          <div className="doctor-profile-top">
            <div className="doctor-profile-avatar-wrap">
              {doctor.avatar ? (
                <img
                  src={doctor.avatar}
                  alt={doctor.full_doctor_title}
                  className="doctor-profile-avatar"
                />
              ) : (
                <svg className="doctor-vector-avatar-profile" viewBox="0 0 64 64">
                  <use href={`#${doctor.default_avatar}`} />
                </svg>
              )}
            </div>

            <div className="doctor-profile-meta">
              <h1 className="doctor-profile-title">{doctor.full_doctor_title}</h1>
              <div className="doctor-badge-row">
                <span className="dept-pill-tag">{doctor.department?.name || 'General Consultation'}</span>
                {doctor.bmdc_display && <span className="bmdc-pill-tag">{doctor.bmdc_display}</span>}
              </div>
              <p className="doctor-profile-designation">{doctor.designation}</p>
              <ProfessionalDetails doctor={doctor} />
            </div>
          </div>

          <div className="doctor-meta-bar">
            {doctor.active_room && (
              <div className="meta-bar-item">
                <span className="meta-bar-label">
                  <Icon id="ic-building" className="icon icon-xs" /> Room No
                </span>
                <b className="meta-bar-value">{doctor.active_room}</b>
              </div>
            )}
            <div className="meta-bar-item">
              <span className="meta-bar-label">
                <Icon id="ic-user" className="icon icon-xs" /> Receptionist
              </span>
              <b className="meta-bar-value">{doctor.assigned_receptionist_name}</b>
            </div>
            <div className="meta-bar-item">
              <span className="meta-bar-label">
                <Icon id="ic-phone" className="icon icon-xs" /> Helpline
              </span>
              <b className="meta-bar-value">
                <a
                  href={`tel:${doctor.assigned_receptionist_phone || doctor.active_contact}`}
                  className="helpline-link"
                >
                  {doctor.assigned_receptionist_phone || doctor.active_contact}
                </a>
              </b>
            </div>
          </div>

          <div className="doctor-fees-strip">
            <span className="fees-strip-title">
              <Icon id="ic-wallet" className="icon icon-xs" /> Consultation Fees:
            </span>
            <div className="fees-strip-pills">
              <div className="fee-pill-card">
                <span className="fee-pill-type">First Visit</span>
                <b className="fee-pill-amount">Tk. {Math.round(doctor.initial_fee)}</b>
              </div>
              <div className="fee-pill-card">
                <span className="fee-pill-type">
                  Follow-up (<small>within {doctor.followup_within_days}d</small>):
                </span>
                <b className="fee-pill-amount">Tk. {Math.round(doctor.followup_fee)}</b>
              </div>
              <div className="fee-pill-card">
                <span className="fee-pill-type">Report Checking</span>
                <b className="fee-pill-amount">Tk. {Math.round(doctor.report_fee)}</b>
              </div>
            </div>
          </div>
        </div>

        <section className="panel doctor-schedule-panel">
          <h2>Consultation times</h2>
          {weeklySchedules.length ? (
            <ul className="consultation-periods">
              {[...weeklySchedules].sort((a, b) => (a.weekday + 2) % 7 - (b.weekday + 2) % 7).map((period) => (
                <li key={period.id}><strong>{period.weekday_name}</strong> {period.start_time_12h}–{period.end_time_12h}</li>
              ))}
            </ul>
          ) : <p>No recurring consultation times have been published.</p>}
        </section>
      </div>
    </>
  );
}
