import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { LoadingScreen, StatusPill, formatLongDate, formatDateTime } from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Appointment, Doctor } from '../types/index.ts';
import '../styles/reception-dashboard.css';

interface DashboardResponse {
  role: string;
  today: string;
  counts: Record<string, number>;
  upcoming?: Appointment[];
  history?: Appointment[];
  today_appointments?: Appointment[];
  recent_appointments?: Appointment[];
  unpaid_appointments?: Appointment[];
  assigned_doctors?: Doctor[];
  notifications: Array<{ id: string; date: string; label: string; link: string }>;
}

function TodayQueue({ date, todayAppointments }: { date: string; todayAppointments: Appointment[] }) {
  return (
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2>Today&apos;s appointment queue</h2>
              <p>{formatLongDate(date)}</p>
            </div>
            <Link to="/appointments?date_preset=today" className="text-link">
              Full queue <Icon id="ic-arrow" />
            </Link>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Doctor / time</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {todayAppointments.length ? (
                  todayAppointments.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <span className="table-primary">{a.patient_name}</span>
                        <small className="table-sub">{a.reference}</small>
                      </td>
                      <td>
                        <span>{a.doctor.name}</span>
                        <small className="table-sub">{a.consultation_time_12h ?? a.slot.start_time_12h}</small>
                      </td>
                      <td>
                        <StatusPill status={a.payment_status} label={a.payment_status_display} />
                      </td>
                      <td>
                        <StatusPill status={a.status} label={a.status_display} />
                      </td>
                      <td>
                        <Link className="table-action" to={`/appointments/${a.reference}`}>
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="table-empty">
                      No consultations scheduled for today.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState(false);
  const [showAssignedDoctors, setShowAssignedDoctors] = useState(false);

  useEffect(() => {
    if (searchParams.get('payment_error') === '1') {
      showToast('Online payment verification failed or was cancelled. Please retry from your appointments.', 'error');
      const next = new URLSearchParams(searchParams);
      next.delete('payment_error');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, showToast]);

  useEffect(() => {
    let active = true;
    const load = () => {
      api
        .get<DashboardResponse>('/dashboard')
        .then((res) => {
          if (active) {
            setData(res.data);
            setError(false);
          }
        })
        .catch(() => { if (active) setError(true); });
    };
    load();
    const timer = window.setInterval(load, 30_000);
    window.addEventListener('focus', load);
    window.addEventListener('gh:appointment-booked', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
      window.removeEventListener('gh:appointment-booked', load);
    };
  }, []);

  if (error && !data) return <p role="alert">The dashboard could not load. Refresh the page to try again.</p>;

  if (!user || !data) {
    return (
      <>
        <LoadingScreen />
      </>
    );
  }

  const fullName =
    [user.first_name, user.last_name].filter(Boolean).join(' ').trim() ||
    user.display_name ||
    user.username;

  if (user.role === 'patient') {
    const upcoming = (data.upcoming || []).slice(0, 5);
    const unpaid = data.unpaid_appointments || [];
    const history = (data.history || []).slice(0, 3);
    const updates = (data.notifications || []).slice(0, 5);

    return (
      <div className="dashboard-page patient-dashboard pd-compact">
        <div className="page-heading pd-head">
          <div>
            <p className="eyebrow">PATIENT PORTAL</p>
            <h1>Good to see you, {fullName}.</h1>
          </div>
          <div className="heading-actions">
            <Link className="button button-outline button-sm" to="/complaints">
              <Icon id="ic-help" /> Support
            </Link>
            <Link className="button button-primary button-sm" to="/doctors">
              <Icon id="ic-plus" /> Book Appointment
            </Link>
          </div>
        </div>

        <div className="pd-metrics">
          <Link to="/appointments" className="metric-card pd-metric">
            <div className="metric-top">
              <span>Upcoming</span>
              <span className="metric-icon green"><Icon id="ic-calendar" /></span>
            </div>
            <strong>{data.counts.upcoming ?? 0}</strong>
            <small>Scheduled visits</small>
          </Link>

          <Link to="/payments" className={`metric-card pd-metric${unpaid.length > 0 ? ' pd-metric-warn' : ''}`}>
            <div className="metric-top">
              <span>Unpaid</span>
              <span className="metric-icon amber"><Icon id="ic-wallet" /></span>
            </div>
            <strong>{unpaid.length}</strong>
            <small>{unpaid.length > 0 ? 'Action needed' : 'All settled'}</small>
          </Link>

          <Link to="/appointments?status=completed" className="metric-card pd-metric">
            <div className="metric-top">
              <span>Completed</span>
              <span className="metric-icon blue"><Icon id="ic-check" /></span>
            </div>
            <strong>{data.counts.completed ?? 0}</strong>
            <small>Past visits</small>
          </Link>

          <Link to="/complaints" className="metric-card pd-metric">
            <div className="metric-top">
              <span>Support</span>
              <span className="metric-icon amber"><Icon id="ic-help" /></span>
            </div>
            <strong>{data.counts.complaints ?? 0}</strong>
            <small>Open tickets</small>
          </Link>
        </div>

        {unpaid.length > 0 && (
          <section className="panel pd-unpaid-bar" aria-label="Pending payments">
            <div className="pd-unpaid-label">
              <Icon id="ic-alert" />
              <strong>Pending Payment ({unpaid.length})</strong>
            </div>
            <div className="pd-unpaid-items">
              {unpaid.slice(0, 3).map((appt) => (
                <Link key={appt.id} to={`/appointments/${appt.reference}`} className="pd-unpaid-chip">
                  <span>{appt.reference}</span>
                  <span>{appt.doctor.full_doctor_title || appt.doctor.name}</span>
                  <b>Tk. {Math.round(appt.fee)}</b>
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="pd-grid">
          <section className="panel pd-panel">
            <div className="panel-header">
              <div>
                <h2>Upcoming Appointments</h2>
                <p>Live schedule, room &amp; queue status</p>
              </div>
              <Link className="text-link" to="/appointments">
                All <Icon id="ic-arrow" />
              </Link>
            </div>

            <div className="appointment-feed pd-feed">
              {upcoming.length ? (
                upcoming.map((a) => {
                  const dt = new Date(`${a.slot.date}T00:00:00`);
                  const day = String(dt.getDate()).padStart(2, '0');
                  const month = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(dt);
                  return (
                    <Link key={a.id} className="appointment-item pd-appt-row" to={`/appointments/${a.reference}`}>
                      <div className="date-box">
                        <b>{day}</b>
                        <small>{month}</small>
                      </div>
                      <div className="appointment-main">
                        <strong>{a.doctor.full_doctor_title || `Dr. ${a.doctor.name}`}</strong>
                        <span>
                          {a.doctor.department?.name || 'Consultation'} · {a.consultation_time_12h ?? a.slot.start_time_12h}
                        </span>
                        <small>
                          {a.reference} · {a.doctor.active_room ? `Room ${a.doctor.active_room}` : 'Room TBA'}
                          {a.serial_number ? ` · Queue #${a.serial_number}` : ''}
                        </small>
                      </div>
                      <StatusPill status={a.status} label={a.status_display} />
                    </Link>
                  );
                })
              ) : (
                <div className="empty-state pd-empty">
                  <span className="empty-icon"><Icon id="ic-calendar" /></span>
                  <h3>No upcoming appointments</h3>
                  <p>Book a specialist consultation to see your live queue and room details here.</p>
                  <Link className="button button-primary button-sm" to="/doctors">
                    <Icon id="ic-stethoscope" /> Find a Doctor
                  </Link>
                </div>
              )}
            </div>
          </section>

          <div className="pd-side">
            <section className="panel pd-panel">
              <div className="panel-header">
                <div>
                  <h2>Recent Activity</h2>
                  <p>Bookings, refunds &amp; support updates</p>
                </div>
              </div>
              {updates.length ? (
                <ul className="pd-activity-list">
                  {updates.map((item) => (
                    <li key={item.id}>
                      <Link to={item.link}>
                        <span>{item.label}</span>
                        <time dateTime={item.date}>{formatDateTime(item.date)}</time>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pd-muted-note">No recent updates yet.</p>
              )}
            </section>

            <section className="panel pd-panel">
              <div className="panel-header">
                <div>
                  <h2>Recent Visits</h2>
                  <p>Latest completed consultations</p>
                </div>
                <Link className="text-link" to="/appointments">
                  History <Icon id="ic-arrow" />
                </Link>
              </div>
              {history.length ? (
                <ul className="pd-history-list">
                  {history.map((h) => (
                    <li key={h.id}>
                      <Link to={`/appointments/${h.reference}`}>
                        <div>
                          <strong>{h.doctor.full_doctor_title || `Dr. ${h.doctor.name}`}</strong>
                          <small>{h.doctor.department?.name || 'Consultation'} · {formatLongDate(h.slot.date)}</small>
                        </div>
                        <span className="pd-ref-tag">{h.reference}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pd-muted-note">No completed visits recorded yet.</p>
              )}
            </section>
          </div>
        </div>
      </div>
    );
  }

  const todayAppointments = data.today_appointments || [];
  if (user.role === 'admin') {
    const money = new Intl.NumberFormat('en-BD', { style: 'currency', currency: 'BDT', currencyDisplay: 'code' });
    return <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADMINISTRATION</p>
          <h1>Good to see you, {fullName}.</h1>
        </div>
      </div>
      <div className="metric-grid">
        {([['today', "Today's patients"], ['total', 'Total appointment bookings'], ['paid', 'Paid bookings'], ['unpaid', 'Unpaid bookings']]).map(([key, label]) =>
          <div className="metric-card" key={key}><span>{label}</span><strong>{data.counts[key].toLocaleString('en-BD')}</strong></div>
        )}
      </div>
      <div className="metric-grid three-metrics">
        {([['revenue_today', 'Hospital revenue today'], ['revenue_7_days', 'Hospital revenue over 7 days'], ['revenue_30_days', 'Hospital revenue over 30 days']]).map(([key, label]) =>
          <div className="metric-card" key={key}><span>{label}</span><strong>{money.format(data.counts[key])}</strong></div>
        )}
      </div>
      <TodayQueue date={data.today} todayAppointments={todayAppointments} />
    </>;
  }

  if (user.role === 'doctor') {
    const doc = data.assigned_doctors?.[0];
    const updates = (data.notifications || []).slice(0, 6);
    const earnings = Number(data.counts.doctor_earnings || 0);
    return (
      <div className="dashboard-page pd-compact">
        <div className="page-heading pd-head">
          <div>
            <p className="eyebrow">YOUR CLINIC</p>
            <h1>
              Good day, {/^dr\.?\s/i.test(fullName) ? fullName : `Dr. ${fullName}`}.
            </h1>
          </div>
          <div className="heading-actions">
            <Link to="/schedules" className="button button-outline button-sm">
              <Icon id="ic-clock" /> My schedule
            </Link>
            <Link to="/appointments" className="button button-primary button-sm">
              <Icon id="ic-calendar" /> Manage appointments
            </Link>
          </div>
        </div>

        <div className="pd-metrics">
          <Link to="/appointments?date_preset=today" className="metric-card pd-metric">
            <div className="metric-top">
              <span>Today&apos;s Patients</span>
              <span className="metric-icon green"><Icon id="ic-users" /></span>
            </div>
            <strong>{data.counts.today ?? 0}</strong>
            <small>Scheduled for today</small>
          </Link>

          <Link to="/appointments" className="metric-card pd-metric">
            <div className="metric-top">
              <span>Upcoming</span>
              <span className="metric-icon blue"><Icon id="ic-calendar" /></span>
            </div>
            <strong>{data.counts.upcoming ?? 0}</strong>
            <small>Active reservations</small>
          </Link>

          <Link to="/appointments?status=completed" className="metric-card pd-metric">
            <div className="metric-top">
              <span>Completed</span>
              <span className="metric-icon blue"><Icon id="ic-check" /></span>
            </div>
            <strong>{data.counts.completed ?? 0}</strong>
            <small>Total consultations</small>
          </Link>

          <Link to="/reports" className="metric-card pd-metric">
            <div className="metric-top">
              <span>Doctor Earnings</span>
              <span className="metric-icon green"><Icon id="ic-wallet" /></span>
            </div>
            <strong>Tk. {Math.round(earnings).toLocaleString('en-BD')}</strong>
            <small>Net consultation share</small>
          </Link>
        </div>

        {doc && (
          <section className="panel pd-unpaid-bar" style={{ background: '#f4faf6', borderColor: '#cce3d5' }} aria-label="Clinic assignment">
            <div className="pd-unpaid-label" style={{ color: 'var(--forest-dark)' }}>
              <Icon id="ic-stethoscope" />
              <strong>{doc.department?.name || 'Department not assigned'}</strong>
              {doc.active_room && <span>· {doc.active_room}</span>}
              {doc.assigned_receptionist_name && <span>· Receptionist: {doc.assigned_receptionist_name}</span>}
            </div>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--forest)' }}>
              {doc.assigned_days_text}
            </span>
          </section>
        )}

        <div className="pd-grid">
          <TodayQueue date={data.today} todayAppointments={todayAppointments} />

          <div className="pd-side">
            <section className="panel pd-panel">
              <div className="panel-header">
                <div>
                  <h2>Recent Activity</h2>
                  <p>Appointments, inquiries &amp; updates</p>
                </div>
              </div>
              {updates.length ? (
                <ul className="pd-activity-list">
                  {updates.map((item) => (
                    <li key={item.id}>
                      <Link to={item.link}>
                        <span>{item.label}</span>
                        <time dateTime={item.date}>{formatDateTime(item.date)}</time>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pd-muted-note">No recent updates yet.</p>
              )}
            </section>

            <section className="panel pd-panel">
              <div className="panel-header">
                <div>
                  <h2>Clinic Overview &amp; Actions</h2>
                  <p>Inquiries, support &amp; settings</p>
                </div>
              </div>
              <div className="mini-panel" style={{ marginBottom: 12 }}>
                <div>
                  <span>Pending Complaints</span>
                  <strong>{data.counts.complaints ?? 0}</strong>
                </div>
                <div>
                  <span>Doctor Support</span>
                  <strong>{data.counts.support ?? 0}</strong>
                </div>
              </div>
              <div className="pd-activity-list">
                {user.doctor_profile_id && (
                  <Link to={`/doctors/${user.doctor_profile_id}/rules`}>
                    <span>Fees &amp; Booking rules</span>
                    <Icon id="ic-arrow" />
                  </Link>
                )}
                <Link to="/complaints">
                  <span>Doctor support &amp; patient messages</span>
                  <Icon id="ic-arrow" />
                </Link>
                <Link to="/reports">
                  <span>My reports &amp; earnings</span>
                  <Icon id="ic-arrow" />
                </Link>
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="reception-dashboard">
      <header className="reception-hero">
        <div>
          <p><Icon id="ic-calendar" /> {formatLongDate(data.today)}</p>
          <h1>Reception dashboard</h1>
          <span>{fullName}</span>
        </div>
        <Link to="/reception/book" className="button reception-create"><Icon id="ic-plus" /> New appointment</Link>
      </header>

      {error && <p role="status" className="reception-warning">The latest refresh failed. Showing the last loaded dashboard.</p>}

      <div className="reception-metrics">
        {([
          ['today', 'Scheduled today', 'ic-users', 'green', '/appointments?date_preset=today'],
          ['upcoming', 'Upcoming bookings', 'ic-calendar', 'blue', '/appointments?date_preset=upcoming'],
          ['unpaid', 'Unpaid bookings', 'ic-wallet', 'amber', '/appointments?payment=unpaid'],
          ['spaces', 'Open places today', 'ic-clock', 'violet', '/schedules'],
        ] as const).map(([key, label, icon, tone, href]) => (
          <Link key={key} to={href} className="metric-card reception-metric">
            <span className={`metric-icon ${tone}`}><Icon id={icon} /></span>
            <div><strong>{(data.counts[key] ?? 0).toLocaleString('en-BD')}</strong><span>{label}</span></div>
            <Icon id="ic-arrow" className="icon reception-metric-arrow" />
          </Link>
        ))}
      </div>

      <div className="reception-grid">
        <div className="reception-main">
          <section className="panel reception-panel" aria-labelledby="reception-queue">
            <div className="reception-section-head">
              <div>
                <h2 id="reception-queue">Today’s appointment queue</h2>
                <p>{todayAppointments.length < data.counts.today ? `Showing ${todayAppointments.length} of ${data.counts.today} appointments` : `${data.counts.today ?? 0} scheduled appointments`}</p>
              </div>
              <Link to="/appointments?date_preset=today" className="text-link">Full queue <Icon id="ic-arrow" /></Link>
            </div>
            {todayAppointments.length ? (
              <ol className="reception-queue">
                {todayAppointments.map((appointment) => (
                  <li key={appointment.id}>
                    <Link className="reception-queue-row" to={`/appointments/${appointment.reference}`} aria-label={`Open appointment for ${appointment.patient_name}, ${appointment.reference}`}>
                      <time className="reception-time">{appointment.consultation_time_12h ?? appointment.slot.start_time_12h}</time>
                      <span className="reception-person"><strong>{appointment.patient_name}</strong><small>{appointment.reference}{appointment.serial_number ? ` · Queue #${appointment.serial_number}` : ''}</small></span>
                      <span className="reception-doctor"><strong>{appointment.doctor.full_doctor_title || appointment.doctor.name}</strong><small>{appointment.doctor.department?.name}</small></span>
                      <span className="reception-tags">
                        <StatusPill status={appointment.status} label={appointment.status_display} />
                        <StatusPill status={appointment.payment_status} label={appointment.payment_status_display} />
                      </span>
                      <Icon id="ic-arrow" className="icon reception-row-arrow" />
                    </Link>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="reception-empty">
                <Icon id="ic-calendar" />
                <strong>No consultations scheduled for today</strong>
                <Link to="/schedules" className="text-link">View schedules <Icon id="ic-arrow" /></Link>
              </div>
            )}
          </section>

          <section className="panel reception-panel" aria-labelledby="reception-activity">
            <div className="reception-section-head"><h2 id="reception-activity">Recent activity</h2></div>
            {data.notifications.length ? <ul className="reception-list">
              {data.notifications.slice(0, 6).map((item) => (
                <li key={item.id}><Link to={item.link}><span>{item.label}</span><time dateTime={item.date}>{formatDateTime(item.date)}</time></Link></li>
              ))}
            </ul> : <p className="reception-note">No recent activity.</p>}
          </section>
        </div>

        <aside className="reception-side" aria-label="Front desk and clinic assignments">
          <section className="panel reception-panel">
            <div className="reception-section-head"><h2>Front desk tasks</h2></div>
            <ul className="reception-list reception-tasks">
              {([
                ['Awaiting payment confirmation', 'pending', '/appointments?status=pending', 'ic-clock'],
                ['Approved refunds to process', 'refunds', '/finance/refunds?status=approved', 'ic-wallet'],
                ['Open patient complaints', 'complaints', '/complaints', 'ic-chat'],
                ['Open staff support requests', 'support', '/complaints', 'ic-help'],
              ] as const).map(([label, key, href, icon]) => (
                <li key={key}><Link to={href}><Icon id={icon} /><span>{label}</span><b>{data.counts[key] ?? 0}</b></Link></li>
              ))}
            </ul>
          </section>

          <section className="panel reception-panel">
            <div className="reception-section-head">
              <h2>Assigned doctors</h2>
              <Link to="/schedules" className="text-link">Schedules <Icon id="ic-arrow" /></Link>
            </div>
            {data.assigned_doctors?.length ? <>
              <ul id="reception-assigned-doctors" className="reception-list reception-assigned">
              {(showAssignedDoctors ? data.assigned_doctors : data.assigned_doctors.slice(0, 4)).map((doctor) => (
                <li key={doctor.id}>
                  <Link to={`/schedules?doctor=${doctor.id}`}>
                    <span className="metric-icon green"><Icon id="ic-stethoscope" /></span>
                    <span className="reception-person">
                      <strong>{doctor.full_doctor_title || doctor.name}</strong>
                      <small>{[doctor.department?.name, doctor.active_room].filter(Boolean).join(' · ')}</small>
                      <small>{doctor.assigned_days_text}</small>
                    </span>
                    <Icon id="ic-arrow" />
                  </Link>
                </li>
              ))}
              </ul>
              {data.assigned_doctors.length > 4 && <button className="reception-show-doctors" type="button"
                aria-expanded={showAssignedDoctors} aria-controls="reception-assigned-doctors" onClick={() => setShowAssignedDoctors((expanded) => !expanded)}>
                {showAssignedDoctors ? 'Show fewer doctors' : `Show all ${data.assigned_doctors.length} assigned doctors`}
              </button>}
            </> : <p className="reception-note">No doctors assigned to your account.</p>}
          </section>

          <section className="panel reception-panel">
            <div className="reception-section-head"><h2>Appointment history</h2></div>
            <ul className="reception-list reception-tasks">
              <li><Link to="/appointments?status=completed"><Icon id="ic-check" /><span>Completed</span><b>{data.counts.completed ?? 0}</b></Link></li>
              <li><Link to="/appointments?status=cancelled"><Icon id="ic-x" /><span>Cancelled</span><b>{data.counts.cancelled ?? 0}</b></Link></li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
