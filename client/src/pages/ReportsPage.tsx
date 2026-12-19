import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { GreenDatePicker } from '../components/DateTimePickers.tsx';
import { ManagementTable } from '../components/ManagementTable.tsx';
import {
  LoadingScreen,
  StatusPill,
  formatDateTime,
  formatDisplayDate,
  hospitalDate,
} from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { Appointment, Doctor } from '../types/index.ts';

const views = [
  ['appointments', 'Appointments'],
  ['transactions', 'Collections & Refunds'],
  ['by-doctor', 'Volume by Doctor'],
  ['shares', 'Revenue by Doctor'],
] as const;

type DoctorTotals = {
  id: number;
  doctor: string;
  department: string;
  appointments: number;
  completed: number;
  cancelled: number;
  gross: number;
  refunds: number;
  hospital: number;
  earnings: number;
};

type Transaction = {
  id: number;
  appointment_id: number;
  reference: string;
  kind: string;
  doctor_id: number;
  doctor: string;
  department: string;
  method_display: string;
  processed_at: string;
  amount: number;
  hospital: number;
  doctor_earnings: number;
};

type ReportsData = {
  report: {
    total: number;
    completed: number;
    cancelled: number;
    collected: number;
    refunded: number;
    net: number;
    hospital_cut: number;
    doctor_cut: number;
  };
  appointments: Appointment[];
  transactions: Transaction[];
  doctors: Doctor[];
  from_date: string;
  to_date: string;
};

const money = (value: number) =>
  'Tk. ' +
  value.toLocaleString('en-BD', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const shortMoney = (value: number) =>
  'Tk. ' + Math.round(value).toLocaleString('en-BD');

export default function ReportsPage() {
  const { user } = useAuth();
  const isDoctor = user?.role === 'doctor';
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<ReportsData>();
  const [error, setError] = useState('');

  const availableViews = isDoctor ? views.slice(0, 2) : views;
  const requestedView = params.get('view');
  const rawView =
    requestedView === 'collections' || requestedView === 'refunds'
      ? 'transactions'
      : requestedView && ['revenue', 'earnings', 'commission'].includes(requestedView)
        ? 'shares'
        : views.find(([key]) => key === requestedView)?.[0] ?? 'appointments';
  const view = isDoctor && (rawView === 'by-doctor' || rawView === 'shares') ? 'appointments' : rawView;

  const transactionKind =
    params.get('kind') ??
    (requestedView === 'collections' ? 'charge' : requestedView === 'refunds' ? 'refund' : '');

  const filters = new URLSearchParams(params);
  filters.delete('view');
  filters.delete('kind');
  const query = filters.toString();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setLoading(true);
    api
      .get<ReportsData>(`/reports?${query}`, { signal: controller.signal })
      .then(({ data }) => setData(data))
      .catch((err) => {
        if (!controller.signal.aborted) setError(getApiErrorMessage(err, 'Unable to load reports.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query]);

  function filter(key: string, value: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (key === 'view') next.delete('kind');
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }

  function preset(days: string) {
    if (!days) return;
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      const now = new Date();
      next.set('from', hospitalDate(new Date(+now - (Number(days) - 1) * 86400_000)));
      next.set('to', hospitalDate(now));
      return next;
    });
  }

  function resetFilters() {
    setParams(view !== 'appointments' ? { view } : {});
  }

  const from = params.get('from') || data?.from_date || '';
  const to = params.get('to') || data?.to_date || '';
  const selectedDepartment = params.get('department') || '';
  const selectedDoctor = params.get('doctor') || '';
  const paymentMethod = params.get('payment_method') || '';

  const doctorTotals = useMemo(() => {
    const totals = new Map<number, DoctorTotals>();
    for (const item of data?.appointments || []) {
      const id = item.doctor.id;
      const row = totals.get(id) ?? {
        id,
        doctor: item.doctor.name,
        department: item.doctor.department?.name || 'General',
        appointments: 0,
        completed: 0,
        cancelled: 0,
        gross: 0,
        refunds: 0,
        hospital: 0,
        earnings: 0,
      };
      row.appointments += 1;
      if (item.status === 'completed') row.completed += 1;
      if (item.status === 'cancelled') row.cancelled += 1;
      totals.set(id, row);
    }
    for (const item of data?.transactions || []) {
      const id = item.doctor_id;
      const row = totals.get(id) ?? {
        id,
        doctor: item.doctor,
        department: item.department || 'General',
        appointments: 0,
        completed: 0,
        cancelled: 0,
        gross: 0,
        refunds: 0,
        hospital: 0,
        earnings: 0,
      };
      row.gross += item.kind === 'charge' ? item.amount : 0;
      row.refunds += item.kind === 'refund' ? item.amount : 0;
      row.hospital += item.hospital;
      row.earnings += item.doctor_earnings;
      totals.set(id, row);
    }
    return [...totals.values()];
  }, [data]);

  const filteredTransactions = useMemo(
    () =>
      (data?.transactions || []).filter(
        (item) => !transactionKind || item.kind === transactionKind
      ),
    [data, transactionKind]
  );

  // Daily Revenue Trend across the selected date range
  const revenueTrend = useMemo(() => {
    const byDay = new Map<string, { date: string; net: number; hospital: number }>();
    for (const t of data?.transactions || []) {
      const day = (t.processed_at || '').slice(0, 10);
      if (!day) continue;
      const entry = byDay.get(day) ?? { date: day, net: 0, hospital: 0 };
      entry.net += t.kind === 'charge' ? t.amount : -t.amount;
      entry.hospital += t.hospital;
      byDay.set(day, entry);
    }
    const sorted = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-14);
    const maxVal = Math.max(1, ...sorted.map((d) => Math.max(0, d.net)));
    return sorted.map((d) => ({
      ...d,
      shortDate: new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }).format(
        new Date(`${d.date}T00:00:00`)
      ),
      netPct: Math.min(100, Math.round((Math.max(0, d.net) / maxVal) * 100)),
      hospPct: Math.min(100, Math.round((Math.max(0, d.hospital) / maxVal) * 100)),
    }));
  }, [data]);

  // Department Performance (Revenue & Appointment Volume)
  const departmentStats = useMemo(() => {
    const map = new Map<string, { name: string; appointments: number; netRevenue: number }>();
    for (const doc of doctorTotals) {
      const name = doc.department || 'General';
      const cur = map.get(name) ?? { name, appointments: 0, netRevenue: 0 };
      cur.appointments += doc.appointments;
      cur.netRevenue += Math.max(0, doc.gross - doc.refunds);
      map.set(name, cur);
    }
    const list = [...map.values()].sort((a, b) => b.netRevenue - a.netRevenue || b.appointments - a.appointments);
    const maxRev = Math.max(1, ...list.map((d) => d.netRevenue));
    return list.slice(0, 6).map((d) => ({
      ...d,
      pct: Math.min(100, Math.round((d.netRevenue / maxRev) * 100)),
    }));
  }, [doctorTotals]);

  // Collection Mode Breakdown
  const collectionModes = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of data?.transactions || []) {
      if (t.kind !== 'charge') continue;
      const mode = t.method_display || 'Other';
      map.set(mode, (map.get(mode) || 0) + t.amount);
    }
    const entries = [...map.entries()].sort((a, b) => b[1] - a[1]);
    const total = Math.max(1, entries.reduce((s, [, v]) => s + v, 0));
    return entries.map(([label, amount]) => ({
      label,
      amount,
      pct: Math.round((amount / total) * 100),
    }));
  }, [data]);

  const departmentsList = useMemo(
    () => [
      ...new Map(
        (data?.doctors || []).flatMap((d) =>
          d.department ? ([[d.department.id, d.department.name]] as const) : []
        )
      ),
    ],
    [data]
  );

  const completionRate =
    data && data.report.total > 0
      ? Math.round((data.report.completed / data.report.total) * 100)
      : 0;

  return (
    <div className="reports-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ANALYTICS &amp; RECONCILIATION</p>
          <h1>Reports &amp; Analytics</h1>
          <p>
            Analyze hospital revenue, department performance, appointment volume, and payment
            settlements across custom date ranges.
          </p>
        </div>
      </div>

      {/* Filters Panel */}
      <section className="panel reports-filters" aria-label="Report filters">
        <div className="reports-filter-grid">
          <div className="reports-filter-field">
            <label htmlFor="rep-from">From Date</label>
            <GreenDatePicker
              id="rep-from"
              value={from}
              onChange={(val) => filter('from', val)}
              placeholder="Start date"
              maxToday
            />
          </div>

          <div className="reports-filter-field">
            <label htmlFor="rep-to">To Date</label>
            <GreenDatePicker
              id="rep-to"
              value={to}
              onChange={(val) => filter('to', val)}
              placeholder="End date"
              maxToday
            />
          </div>

          <div className="reports-filter-field">
            <label htmlFor="rep-preset">Quick Range</label>
            <select
              id="rep-preset"
              className="field-control"
              value=""
              onChange={(e) => preset(e.target.value)}
            >
              <option value="">Select preset…</option>
              <option value="1">Today</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="365">Last year</option>
            </select>
          </div>

          <div className="reports-filter-field">
            <label htmlFor="rep-mode">Collection Mode</label>
            <select
              id="rep-mode"
              className="field-control"
              value={paymentMethod}
              onChange={(e) => filter('payment_method', e.target.value)}
            >
              <option value="">All modes</option>
              <option value="cash">Cash</option>
              <option value="online">Online</option>
            </select>
          </div>

          <div className="reports-filter-field">
            <label htmlFor="rep-dept">Department</label>
            {isDoctor ? (
              <div className="field-control" style={{ display: 'flex', alignItems: 'center', background: '#f8faf9' }}>
                {data?.doctors[0]?.department?.name || user?.doctor_profile?.department_name || 'Not assigned'}
              </div>
            ) : (
              <select
                id="rep-dept"
                className="field-control"
                value={selectedDepartment}
                onChange={(e) => {
                  const next = new URLSearchParams(params);
                  if (e.target.value) next.set('department', e.target.value);
                  else next.delete('department');
                  next.delete('doctor');
                  setParams(next);
                }}
              >
                <option value="">All departments</option>
                {departmentsList.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="reports-filter-field">
            <label htmlFor="rep-doc">Doctor</label>
            {isDoctor ? (
              <div className="field-control" style={{ display: 'flex', alignItems: 'center', background: '#f8faf9' }}>
                {data?.doctors[0]?.full_doctor_title || user?.display_name}
              </div>
            ) : (
              <select
                id="rep-doc"
                className="field-control"
                value={selectedDoctor}
                onChange={(e) => filter('doctor', e.target.value)}
              >
                <option value="">All doctors</option>
                {(data?.doctors || [])
                  .filter(
                    (doctor) =>
                      !selectedDepartment || String(doctor.department?.id) === selectedDepartment
                  )
                  .map((doctor) => (
                    <option key={doctor.id} value={doctor.id}>
                      {doctor.name}
                    </option>
                  ))}
              </select>
            )}
          </div>
        </div>

        <div className="reports-filter-foot">
          <span className="reports-period-note">
            Showing period: <strong>{from ? formatDisplayDate(from) : '—'}</strong> to{' '}
            <strong>{to ? formatDisplayDate(to) : '—'}</strong>
            {loading && data ? ' · Updating…' : ''}
          </span>
          {(selectedDepartment || selectedDoctor || paymentMethod || params.get('from') || params.get('to')) && (
            <button type="button" className="quick-clear-link" onClick={resetFilters}>
              Reset filters
            </button>
          )}
        </div>
      </section>

      {error && (
        <p className="form-errors" role="alert">
          {error}
        </p>
      )}

      {!data ? (
        !error && <LoadingScreen />
      ) : (
        <div className="reports-body" aria-busy={loading}>
          {/* Executive KPI Strip */}
          <div className="reports-kpi-grid">
            <div className="metric-card">
              <span>Total Appointments</span>
              <strong>{data.report.total.toLocaleString('en-BD')}</strong>
              <small>
                {data.report.completed} completed ({completionRate}%) · {data.report.cancelled}{' '}
                cancelled
              </small>
            </div>
            <div className="metric-card">
              <span>Gross Collections</span>
              <strong>{shortMoney(data.report.collected)}</strong>
              <small>{money(data.report.collected)}</small>
            </div>
            <div className="metric-card">
              <span>Refunds Issued</span>
              <strong>{shortMoney(data.report.refunded)}</strong>
              <small>{money(data.report.refunded)}</small>
            </div>
            <div className="metric-card">
              <span>Net Hospital Revenue</span>
              <strong>{shortMoney(data.report.hospital_cut)}</strong>
              <small>
                Net {shortMoney(data.report.net)} · Doctor {shortMoney(data.report.doctor_cut)}
              </small>
            </div>
          </div>

          {/* Revenue Trend Graph across Custom Range */}
          <section className="panel reports-chart-card">
            <div className="reports-chart-head">
              <div>
                <h2>Hospital Revenue Trend (Custom Range)</h2>
                <small>Daily net collections vs hospital revenue share</small>
              </div>
              <div className="reports-legend">
                <span><i className="legend-dot tone-green" /> Net Collections</span>
                <span><i className="legend-dot tone-forest" /> Hospital Share</span>
              </div>
            </div>
            {revenueTrend.length > 0 ? (
              <div className="reports-vchart" role="img" aria-label="Hospital revenue trend chart">
                {revenueTrend.map((day) => (
                  <div key={day.date} className="reports-vbar-col" title={`${day.shortDate}: Net ${shortMoney(day.net)} | Hospital ${shortMoney(day.hospital)}`}>
                    <div className="reports-vbar-pair">
                      <div
                        className="reports-vbar tone-green"
                        style={{ height: `${Math.max(day.net > 0 ? 6 : 0, day.netPct)}%` }}
                      />
                      <div
                        className="reports-vbar tone-forest"
                        style={{ height: `${Math.max(day.hospital > 0 ? 6 : 0, day.hospPct)}%` }}
                      />
                    </div>
                    <span className="reports-vbar-val">{shortMoney(day.hospital)}</span>
                    <span className="reports-vbar-lbl">{day.shortDate}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="pd-muted-note">No settled transactions recorded in this date range.</p>
            )}
          </section>

          {/* Department & Collection Mode Charts (Admin only) */}
          {!isDoctor && (
            <div className="reports-charts-grid">
              <section className="panel reports-chart-card">
                <div className="reports-chart-head">
                  <h2>Department Performance</h2>
                  <small>Net revenue &amp; appointment volume</small>
                </div>
                {departmentStats.length > 0 ? (
                  <div className="reports-bar-list">
                    {departmentStats.map((dept) => (
                      <div key={dept.name} className="reports-bar-row">
                        <div className="reports-bar-meta">
                          <span>
                            {dept.name} <small>({dept.appointments} visits)</small>
                          </span>
                          <strong>{shortMoney(dept.netRevenue)}</strong>
                        </div>
                        <div className="reports-bar-track">
                          <div
                            className="reports-bar-fill tone-green"
                            style={{ width: `${Math.max(dept.netRevenue > 0 ? 4 : 0, dept.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="pd-muted-note">No department data available for this period.</p>
                )}
              </section>

              <section className="panel reports-chart-card">
                <div className="reports-chart-head">
                  <h2>Collection Modes &amp; Revenue Split</h2>
                  <small>Share by payment channel</small>
                </div>
                <div className="reports-bar-list">
                  {collectionModes.length > 0 ? (
                    collectionModes.map((mode) => (
                      <div key={mode.label} className="reports-bar-row">
                        <div className="reports-bar-meta">
                          <span>
                            {mode.label} <small>({mode.pct}%)</small>
                          </span>
                          <strong>{shortMoney(mode.amount)}</strong>
                        </div>
                        <div className="reports-bar-track">
                          <div
                            className="reports-bar-fill tone-blue"
                            style={{ width: `${Math.max(mode.amount > 0 ? 4 : 0, mode.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="pd-muted-note">No collections recorded in this period.</p>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* Report View Tabs */}
          <nav className="filter-tabs" aria-label="Report view">
            {availableViews.map(([key, label]) => (
              <button
                key={key}
                className={`filter-tab ${view === key ? 'active' : ''}`}
                type="button"
                aria-pressed={view === key}
                onClick={() => filter('view', key)}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Data Table */}
          {view === 'appointments' ? (
            <ManagementTable
              rows={data.appointments}
              rowKey={(item) => item.id}
              dateColumn={3}
              columns={[
                {
                  heading: 'Appointment',
                  value: (a) => a.reference,
                  cell: (a) => <Link to={`/appointments/${a.reference}`}>{a.reference}</Link>,
                },
                { heading: 'Doctor', value: (a) => a.doctor.name },
                { heading: 'Patient', value: (a) => a.patient_name },
                {
                  heading: 'Consultation Date',
                  value: (a) => a.slot.date,
                  cell: (a) => formatDisplayDate(a.slot.date),
                },
                { heading: 'Visit Type', value: (a) => a.visit_type_display },
                { heading: 'Mode', value: (a) => a.payment_method_display },
                {
                  heading: 'Status',
                  value: (a) => a.status_display,
                  cell: (a) => <StatusPill status={a.status} label={a.status_display} />,
                },
              ]}
            />
          ) : view === 'transactions' ? (
            <ManagementTable
              key={view}
              rows={filteredTransactions}
              rowKey={(item) => item.id}
              dateColumn={5}
              filters={
                <select
                  className="field-control"
                  aria-label="Transaction type"
                  value={transactionKind}
                  onChange={(e) => {
                    const next = new URLSearchParams(params);
                    next.set('view', 'transactions');
                    if (e.target.value) next.set('kind', e.target.value);
                    else next.delete('kind');
                    setParams(next);
                  }}
                >
                  <option value="">All transactions</option>
                  <option value="charge">Collections (Payments)</option>
                  <option value="refund">Refunds</option>
                </select>
              }
              columns={[
                {
                  heading: 'Transaction',
                  value: (item) => item.id,
                  cell: (item) => (
                    <Link to={`/appointments/${item.reference}?transaction=${item.id}`}>
                      #{item.id}
                    </Link>
                  ),
                },
                { heading: 'Appointment', value: (item) => item.reference },
                { heading: 'Doctor', value: (item) => item.doctor },
                {
                  heading: 'Type',
                  value: (item) => (item.kind === 'refund' ? 'Refund' : 'Collection'),
                },
                { heading: 'Collection Mode', value: (item) => item.method_display },
                {
                  heading: 'Date',
                  value: (item) => item.processed_at,
                  cell: (item) => formatDateTime(item.processed_at),
                },
                {
                  heading: 'Amount',
                  value: (item) => item.amount,
                  cell: (item) => money(item.amount),
                },
              ]}
            />
          ) : (
            <ManagementTable
              key={view}
              rows={doctorTotals.filter((row) =>
                view === 'by-doctor' ? row.appointments > 0 : row.gross !== 0 || row.refunds !== 0
              )}
              rowKey={(item) => item.id}
              dateColumn={view === 'by-doctor' ? 2 : 4}
              columns={[
                { heading: 'Doctor', value: (item) => item.doctor },
                { heading: 'Department', value: (item) => item.department },
                ...(view === 'by-doctor'
                  ? [
                      {
                        heading: 'Appointments',
                        value: (item: DoctorTotals) => item.appointments,
                      },
                      { heading: 'Completed', value: (item: DoctorTotals) => item.completed },
                      { heading: 'Cancelled', value: (item: DoctorTotals) => item.cancelled },
                    ]
                  : [
                      {
                        heading: 'Gross Collections',
                        value: (item: DoctorTotals) => item.gross,
                        cell: (item: DoctorTotals) => money(item.gross),
                      },
                      {
                        heading: 'Refunds',
                        value: (item: DoctorTotals) => item.refunds,
                        cell: (item: DoctorTotals) => money(item.refunds),
                      },
                      {
                        heading: 'Hospital Revenue',
                        value: (item: DoctorTotals) => item.hospital,
                        cell: (item: DoctorTotals) => money(item.hospital),
                      },
                      {
                        heading: 'Doctor Earnings',
                        value: (item: DoctorTotals) => item.earnings,
                        cell: (item: DoctorTotals) => money(item.earnings),
                      },
                    ]),
              ]}
            />
          )}
        </div>
      )}
    </div>
  );
}
