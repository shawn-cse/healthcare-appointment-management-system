import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useDoctorCatalog } from '../api/useDoctorCatalog.ts';
import { Icon } from '../components/Icons.tsx';
import { ReturnLink } from '../components/Navigation.tsx';
import { LoadingScreen, formatLongDate } from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';

const feeFormat = new Intl.NumberFormat('en-BD', { maximumFractionDigits: 2 });

export default function DoctorBookingPage() {
  const { identifier = '' } = useParams();
  const { pathname, state } = useLocation();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const result = useDoctorCatalog(identifier);
  const doctor = result?.data?.doctor;
  const slots = result?.data?.upcoming_slots.filter((slot) => slot.booking_open) ?? [];
  const dates = [...new Set(slots.map((slot) => slot.date))];
  const requestedDate = params.get('date');
  const selectedDate = requestedDate && dates.includes(requestedDate) ? requestedDate : dates[0] ?? '';
  const profileUrl = `/doctors/${encodeURIComponent(identifier)}`;
  const backLabel = typeof state?.returnTo === 'string' && state.returnTo.startsWith('/doctors/')
    ? 'Back to doctor profile' : 'Back to doctors';
  const canBookAtReception = user?.role === 'admin' || user?.role === 'receptionist';
  const checkoutAvailable = Boolean(result?.data?.gateway_enabled || doctor?.accepted_payment_methods.includes('cash'));
  const returnTo = selectedDate ? `${pathname}?date=${selectedDate}` : pathname;

  function bookingUrl(slotId: number) {
    const slotUrl = `/book/${slotId}`;
    if (canBookAtReception && doctor) return `/reception/book?doctor=${doctor.id}&date=${selectedDate}&slot=${slotId}`;
    return user ? slotUrl : `/login/patient?next=${encodeURIComponent(slotUrl)}`;
  }

  return <div className="container start-booking-page">
    <div className="start-booking-nav">
      <ReturnLink className="back-link" to="/doctors">{backLabel}</ReturnLink>
      {doctor && backLabel === 'Back to doctors' && <Link to={profileUrl}>View doctor profile</Link>}
    </div>
    <header className="start-booking-heading">
      <h1>Book an appointment</h1>
      {doctor && <p>{doctor.full_doctor_title}</p>}
    </header>
    {!result && <LoadingScreen label="Loading consultation times…" />}
    {result?.error && <p className="form-errors" role="alert">{result.error}</p>}
    {doctor && <div className="start-booking-grid">
      <section className="panel start-booking-panel" aria-labelledby="consultation-selection">
        <h2 id="consultation-selection">Consultation date and time</h2>
        {user?.role === 'doctor' ? <p><Link to="/schedules">View your schedule</Link></p>
          : !checkoutAvailable ? <p>Online checkout is currently unavailable. Call the hospital for booking assistance.</p>
          : !dates.length ? <p>No consultation times are available to book right now.</p>
          : <>
            <label className="form-group start-booking-date" htmlFor="consultation-date">Consultation date
              <select id="consultation-date" className="field-control" value={selectedDate} onChange={(event) => {
                setParams({ date: event.target.value }, { replace: true, state });
              }}>
                {dates.map((date) => <option key={date} value={date}>{formatLongDate(date)}</option>)}
              </select>
            </label>
            <ul className="start-booking-times" aria-label="Available consultation times">
              {slots.filter((slot) => slot.date === selectedDate).map((slot) => <li key={slot.id}>
                <Link className="start-booking-time" to={bookingUrl(slot.id)} state={{ returnTo }}>
                  <Icon id="ic-clock" />
                  <span>{slot.start_time_12h}–{slot.end_time_12h}</span>
                  <Icon id="ic-arrow" />
                </Link>
              </li>)}
            </ul>
            {!user && <p className="start-booking-note">Choose a time, then sign in to confirm your visit.</p>}
          </>}
      </section>
      <aside className="panel start-booking-panel" aria-labelledby="consultation-details">
        <h2 id="consultation-details">Consultation details</h2>
        <dl className="start-booking-details">
          {doctor.department && <div><dt>Department</dt><dd>{doctor.department.name}</dd></div>}
          {doctor.active_room && <div><dt>Consultation room</dt><dd>{doctor.active_room}</dd></div>}
          <div><dt>First visit</dt><dd>BDT {feeFormat.format(doctor.initial_fee)}</dd></div>
          <div><dt>Follow-up</dt><dd>BDT {feeFormat.format(doctor.followup_fee)}</dd></div>
          <div><dt>Report review</dt><dd>BDT {feeFormat.format(doctor.report_fee)}</dd></div>
          {doctor.active_contact && <div><dt>Booking help</dt><dd><a href={`tel:${doctor.active_contact}`}>{doctor.active_contact}</a></dd></div>}
        </dl>
      </aside>
    </div>}
  </div>;
}
