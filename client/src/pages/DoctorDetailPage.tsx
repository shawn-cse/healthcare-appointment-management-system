import { useEffect, useRef } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useDoctorCatalog } from '../api/useDoctorCatalog.ts';
import { ProfessionalDetails } from '../components/DoctorCard.tsx';
import { Icon } from '../components/Icons.tsx';
import { ReturnLink } from '../components/Navigation.tsx';
import { LoadingScreen, formatLongDate } from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';

export default function DoctorDetailPage({ focusBooking = false }: { focusBooking?: boolean }) {
  const { identifier = '' } = useParams();
  const { pathname, state } = useLocation();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const bookingRef = useRef<HTMLElement | null>(null);

  const result = useDoctorCatalog(identifier);
  const doctor = result?.data?.doctor;
  const weeklySchedules = result?.data?.weekly_schedules ?? [];
  const slots = result?.data?.upcoming_slots.filter((slot) =>
    slot.booking_open || (slot.visible_remaining === 0 && slot.booking_window_open)) ?? [];
  const dates = [...new Set(slots.map((slot) => slot.date))];
  const requestedDate = params.get('date');
  const selectedDate = requestedDate && dates.includes(requestedDate)
    ? requestedDate : slots.find((slot) => slot.booking_open)?.date ?? dates[0] ?? '';

  const canBookAtReception = user?.role === 'admin' || user?.role === 'receptionist';
  const checkoutAvailable = Boolean(
    result?.data?.gateway_enabled || doctor?.accepted_payment_methods.includes('cash')
  );
  const returnTo = selectedDate ? `${pathname}?date=${selectedDate}` : pathname;

  useEffect(() => {
    if (focusBooking && doctor && bookingRef.current) {
      bookingRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusBooking, doctor]);

  function bookingUrl(slotId: number) {
    const slotUrl = `/book/${slotId}`;
    if (canBookAtReception && doctor) {
      return `/reception/book?doctor=${doctor.id}&date=${selectedDate}&slot=${slotId}`;
    }
    return user ? slotUrl : `/login/patient?next=${encodeURIComponent(slotUrl)}`;
  }

  if (!result) {
    return <LoadingScreen />;
  }

  if (!doctor) {
    return (
      <div className="container" style={{ padding: '48px 0' }}>
        <div className="panel empty-state">
          <h3>Specialist doctor not found</h3>
          <p>{result.error || 'The doctor profile is currently unavailable.'}</p>
          <ReturnLink to="/doctors" className="button button-primary button-sm">
            Back to Specialist Doctors
          </ReturnLink>
        </div>
      </div>
    );
  }

  const sortedSchedules = [...weeklySchedules].sort(
    (a, b) => ((a.weekday + 2) % 7) - ((b.weekday + 2) % 7)
  );
  const dateSlots = slots.filter((slot) => slot.date === selectedDate);

  return (
    <div className="doctor-profile-page container">
      <div className="profile-top-bar">
        <ReturnLink className="back-link" to="/doctors">
          ‹ Back to Specialist Doctors
        </ReturnLink>
      </div>

      {/* Doctor Profile Card */}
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
            <div className="doctor-badge-row">
              {doctor.department?.name && <span className="dept-pill-tag">{doctor.department.name}</span>}
              {doctor.bmdc_display && <span className="bmdc-pill-tag">{doctor.bmdc_display}</span>}
            </div>
            <h1 className="doctor-profile-title">{doctor.full_doctor_title}</h1>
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
            <Icon id="ic-wallet" className="icon icon-xs" /> Consultation Fees
          </span>
          <div className="fees-strip-pills">
            <div className="fee-pill-card">
              <span className="fee-pill-type">1st Visit / New</span>
              <b className="fee-pill-amount">Tk. {Math.round(doctor.initial_fee)}</b>
            </div>
            <div className="fee-pill-card">
              <span className="fee-pill-type">
                Follow-up ({doctor.followup_within_days}d)
              </span>
              <b className="fee-pill-amount">Tk. {Math.round(doctor.followup_fee)}</b>
            </div>
            <div className="fee-pill-card">
              <span className="fee-pill-type">
                Report Review ({doctor.report_within_days}d)
              </span>
              <b className="fee-pill-amount">Tk. {Math.round(doctor.report_fee)}</b>
            </div>
          </div>
        </div>

        <div className="unified-schedule-strip">
          <span className="fees-strip-title">
            <Icon id="ic-clock" className="icon icon-xs" /> Appointment Schedule
          </span>
          {sortedSchedules.length > 0 ? (
            <div className="unified-schedule-pills">
              {sortedSchedules.map((period) => (
                <div key={period.id} className="unified-schedule-pill">
                  <strong>{period.weekday_short.toUpperCase()}</strong>
                  <span>
                    {period.start_time_12h}–{period.end_time_12h}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="unified-schedule-empty">No recurring consultation times published.</p>
          )}
        </div>
      </div>

      {/* Unified Booking Section */}
      <section
        id="booking-section"
        ref={bookingRef}
        className="panel unified-booking-panel"
        aria-labelledby="unified-booking-title"
      >
        <div className="unified-booking-head">
          <div>
            <h2 id="unified-booking-title">Book Appointment</h2>
            <p>Select a consultation date and an available time slot to continue.</p>
          </div>
        </div>

        {user?.role === 'doctor' ? (
          <p className="unified-booking-msg">
            Doctor accounts cannot book appointments. <Link to="/schedules">View your schedule</Link>
          </p>
        ) : !checkoutAvailable ? (
          <p className="unified-booking-msg">
            Online booking is currently unavailable. Please call the helpline for assistance.
          </p>
        ) : !dates.length ? (
          <p className="unified-booking-msg">
            No consultation slots are available to book right now.
          </p>
        ) : (
          <div className="unified-booking-body">
            <div className="unified-date-picker">
              <label className="form-group start-booking-date" htmlFor="consultation-date">
                <span>Consultation Date</span>
                <select
                  id="consultation-date"
                  className="field-control"
                  value={selectedDate}
                  onChange={(event) => {
                    setParams({ date: event.target.value }, { replace: true, state });
                  }}
                >
                  {dates.map((date) => (
                    <option key={date} value={date}>
                      {formatLongDate(date)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="unified-slots-wrap">
              <span className="unified-slots-label">Available Time Slots</span>
              <ul className="unified-slots-grid" aria-label="Available consultation times">
                {dateSlots.map((slot) => {
                  const time = <span className="unified-slot-time">
                    <Icon id="ic-clock" />
                    <span>
                      {slot.start_time_12h}–{slot.end_time_12h}
                      {slot.visible_remaining !== undefined && <small className="slot-remaining">
                        {slot.visible_capacity} places · {slot.visible_booked} booked · {slot.visible_remaining} remaining
                      </small>}
                    </span>
                  </span>;
                  return <li key={slot.id}>
                    {slot.booking_open ? (
                      <Link className="unified-slot-btn" to={bookingUrl(slot.id)} state={{ returnTo }}>
                        {time}<span className="unified-slot-cta">Book Slot <Icon id="ic-arrow" /></span>
                      </Link>
                    ) : (
                      <div className="unified-slot-btn unified-slot-full">
                        {time}<span className="unified-slot-cta">Fully booked</span>
                      </div>
                    )}
                  </li>;
                })}
              </ul>
              {!user && (
                <p className="unified-booking-note">
                  Select a time slot, then sign in as a patient to confirm your booking.
                </p>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
