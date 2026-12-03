import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { LoadingScreen, StatusPill, formatLongDate, formatDateTime } from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Appointment, Doctor } from '../types/index.ts';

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

function Updates({ items }: { items: DashboardResponse['notifications'] }) {
  return <section className="panel padded-panel dashboard-updates"><h2>Notifications</h2>
    {items.length ? <ul>{items.map((item) => <li key={item.id}><Link to={item.link}>{item.label}</Link><time dateTime={item.date}>{formatDateTime(item.date)}</time></li>)}</ul> : <p>No notifications yet.</p>}
  </section>;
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
                        <small className="table-sub">{a.slot.start_time_12h}</small>
                      </td>
                      <td>
                        <StatusPill status={a.payment_status} label={a.payment_status_display} />
                      </td>
                      <td>
                        <StatusPill status={a.status} label={a.status_display} />
                      </td>
                      <td>
                        <Link className="table-action" to={`/appointments/${a.id}`}>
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
        .then((res) => { if (active) setData(res.data); })
        .catch(() => { if (active) setError(true); });
    };
    load();
    const timer = window.setInterval(load, 30_000);
    window.addEventListener('focus', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, []);

  if (error) return <><p role="alert">The dashboard could not load. Refresh the page to try again.</p></>;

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
                <Link key={appt.id} to={`/appointments/${appt.id}`} className="pd-unpaid-chip">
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
                    <Link key={a.id} className="appointment-item pd-appt-row" to={`/appointments/${a.id}`}>
                      <div className="date-box">
                        <b>{day}</b>
                        <small>{month}</small>
                      </div>
                      <div className="appointment-main">
                        <strong>{a.doctor.full_doctor_title || `Dr. ${a.doctor.name}`}</strong>
                        <span>
                          {a.doctor.department?.name || 'Consultation'} · {a.slot.start_time_12h}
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
                      <Link to={`/appointments/${h.id}`}>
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
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">RECEPTION WORKSPACE</p>
          <h1>Good to see you, {fullName}.</h1>
          <p>Here&apos;s the latest activity across your assigned doctors.</p>
        </div>
        <Link to="/reception/book" className="button button-primary">
          <Icon id="ic-plus" /> New appointment
        </Link>
      </div>

      <Updates items={data.notifications} />
      {!!data.assigned_doctors?.length && <section className="panel padded-panel dashboard-updates">
        <h2>Assigned doctors</h2>
        <ul>{data.assigned_doctors.map((doc) => <li key={doc.id}><strong>{doc.full_doctor_title}</strong> {doc.department?.name || 'Department pending'} {doc.active_room} {doc.assigned_receptionist_name} {doc.assigned_days_text}</li>)}</ul>
      </section>}
      <div className="metric-grid">
        {[['completed', 'Completed appointments'], ['cancelled', 'Cancelled appointments'], ['complaints', 'Pending complaints'], ['support', 'Support requests'],
          ...(user.role !== 'receptionist' ? [['doctor_earnings', 'Doctor earnings']] : []),
        ].map(([key, title]) => <div className="metric-card" key={key}><span>{title}</span><strong>{key === 'doctor_earnings' || key === 'hospital_revenue' ? `BDT ${(data.counts[key] || 0).toFixed(2)}` : data.counts[key] || 0}</strong></div>)}
      </div>
      <div className="metric-grid">
        <div className="metric-card">
          <div className="metric-top">
            <span>Today&apos;s patients</span>
            <span className="metric-icon green">
              <Icon id="ic-users" />
            </span>
          </div>
          <strong>{data.counts.today ?? 0}</strong>
          <small>Today&apos;s scheduled visits</small>
        </div>
        <div className="metric-card">
          <div className="metric-top">
            <span>Upcoming bookings</span>
            <span className="metric-icon blue">
              <Icon id="ic-calendar" />
            </span>
          </div>
          <strong>{data.counts.upcoming ?? 0}</strong>
          <small>Current active reservations</small>
        </div>
        <div className="metric-card">
          <div className="metric-top">
            <span>Unpaid bookings</span>
            <span className="metric-icon amber">
              <Icon id="ic-wallet" />
            </span>
          </div>
          <strong>{data.counts.unpaid ?? 0}</strong>
          <small>Require collection</small>
        </div>
        <div className="metric-card">
          <div className="metric-top">
            <span>Available today</span>
            <span className="metric-icon violet">
              <Icon id="ic-clock" />
            </span>
          </div>
          <strong>{data.counts.spaces ?? 0}</strong>
          <small>Open appointment places</small>
        </div>
      </div>

      <div className="content-columns">
        <TodayQueue date={data.today} todayAppointments={todayAppointments} />

        <div className="side-stack">
          <div className="panel padded-panel quick-actions">
            <h2>Quick actions</h2>
            <p>Go directly to the tasks you use most.</p>
            <Link to="/reception/book">
              <span className="quick-icon">
                <Icon id="ic-plus" />
              </span>
              <span>
                <b>Book for a patient</b>
                <small>Desk or telephone bookings</small>
              </span>
              <Icon id="ic-arrow" />
            </Link>
            <Link to="/schedules">
              <span className="quick-icon">
                <Icon id="ic-calendar" />
              </span>
              <span>
                <b>View schedules</b>
                <small>Open slots and availability</small>
              </span>
              <Icon id="ic-arrow" />
            </Link>
            {user.role === 'receptionist' ? (
              <Link to="/finance/refunds">
                <span className="quick-icon">
                  <Icon id="ic-wallet" />
                </span>
                <span>
                  <b>Refund approvals</b>
                  <small>{data.counts.refunds ?? 0} waiting for review</small>
                </span>
                <Icon id="ic-arrow" />
              </Link>
            ) : (
              <Link to="/reports">
                <span className="quick-icon">
                  <Icon id="ic-chart" />
                </span>
                <span>
                  <b>Consultation reports</b>
                  <small>Your activity and collections</small>
                </span>
                <Icon id="ic-arrow" />
              </Link>
            )}
          </div>

          <div className="mini-panel">
            <div>
              <span>Open refund requests</span>
              <strong>{data.counts.refunds ?? 0}</strong>
            </div>
            <div>
              <span>Awaiting confirmation</span>
              <strong>{data.counts.pending ?? 0}</strong>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
