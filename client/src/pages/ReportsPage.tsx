import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { ManagementTable } from '../components/ManagementTable.tsx';
import { LoadingScreen, StatusPill, formatDateTime, formatDisplayDate, hospitalDate } from '../components/UI.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Appointment, Doctor } from '../types/index.ts';

const views = [['appointments', 'Appointments'], ['by-doctor', 'Volume by doctor'],
  ['transactions', 'Collections & refunds'], ['shares', 'Revenue by doctor']] as const;
type DoctorTotals = { id: number; doctor: string; department: string; appointments: number; gross: number; refunds: number; hospital: number; earnings: number };
const money = (value: number) => 'BDT ' + value.toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type Transaction = { id: number; appointment_id: number; reference: string; kind: string; doctor_id: number; doctor: string; department: string; method_display: string; processed_at: string; amount: number; hospital: number; doctor_earnings: number };
type ReportsData = {
  report: { total: number; completed: number; cancelled: number; collected: number; refunded: number; net: number; hospital_cut: number; doctor_cut: number };
  appointments: Appointment[]; transactions: Transaction[]; doctors: Doctor[]; from_date: string; to_date: string;
};

export default function ReportsPage() {
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<ReportsData>();
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const requestedView = params.get('view');
  const view = requestedView === 'collections' || requestedView === 'refunds' ? 'transactions'
    : requestedView && ['revenue', 'earnings', 'commission'].includes(requestedView) ? 'shares'
    : views.find(([key]) => key === requestedView)?.[0] ?? 'appointments';
  const transactionKind = params.get('kind') ?? (requestedView === 'collections' ? 'charge' : requestedView === 'refunds' ? 'refund' : '');
  const filters = new URLSearchParams(params);
  filters.delete('view');
  filters.delete('kind');
  const query = filters.toString();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setLoading(true);
    api.get<ReportsData>(`/reports?${query}`, { signal: controller.signal })
      .then(({ data }) => setData(data))
      .catch((err) => {
        if (!controller.signal.aborted) setError(getApiErrorMessage(err, 'Unable to load reports.'));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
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
  function preset(value: string) {
    if (!value) return;
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      const now = new Date();
      next.set('from', hospitalDate(new Date(+now - (Number(value) - 1) * 86400_000)));
      next.set('to', hospitalDate(now));
      return next;
    });
  }
  async function exportExcel() {
    setExporting(true);
    try {
      const { data } = await api.get<Blob>(`/reports/excel?${query}`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'green-hospital-report.xlsx'; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { showToast(getApiErrorMessage(err, 'Excel export failed.'), 'error'); }
    finally { setExporting(false); }
  }

  const summary: [string, number][] = data ? (
    view === 'transactions'
      ? [['Collected', data.report.collected], ['Refunded', data.report.refunded], ['Net collections', data.report.net]]
      : [['Net collections', data.report.net], ['Hospital share', data.report.hospital_cut], ['Doctor earnings', data.report.doctor_cut]]
  ) : [];
  const totals = new Map<number, DoctorTotals>();
  for (const item of data?.appointments || []) {
    const id = item.doctor.id;
    const row = totals.get(id) ?? { id, doctor: item.doctor.name, department: item.doctor.department?.name || '', appointments: 0, gross: 0, refunds: 0, hospital: 0, earnings: 0 };
    row.appointments += 1;
    totals.set(id, row);
  }
  for (const item of data?.transactions || []) {
    const id = item.doctor_id;
    const row = totals.get(id) ?? { id, doctor: item.doctor, department: item.department, appointments: 0, gross: 0, refunds: 0, hospital: 0, earnings: 0 };
    row.gross += item.kind === 'charge' ? item.amount : 0;
    row.refunds += item.kind === 'refund' ? item.amount : 0;
    row.hospital += item.hospital;
    row.earnings += item.doctor_earnings;
    totals.set(id, row);
  }
  const appointmentView = view === 'appointments' || view === 'by-doctor';
  const from = params.get('from') || data?.from_date || '';
  const to = params.get('to') || data?.to_date || '';
  const selectedDepartment = params.get('department') || '';

  return <>
    <div className="page-heading">
      <div><h1>Reports &amp; analytics</h1><p>Review consultation volume and reconcile settled payments.</p></div>
      <button className="button button-outline" type="button" onClick={() => void exportExcel()} disabled={exporting || loading || !!error || !data}>{exporting ? 'Preparing Excel?' : 'Export workbook'}</button>
    </div>
    <nav className="filter-tabs" aria-label="Report view">
      {views.map(([key, label]) => <button key={key} className={`filter-tab ${view === key ? 'active' : ''}`}
        type="button" aria-pressed={view === key} onClick={() => filter('view', key)}>{label}</button>)}
    </nav>
    <form key={`${from}:${to}`} className="panel padded-panel workflow-toolbar" onSubmit={(e) => {
      e.preventDefault();
      const draft = new FormData(e.currentTarget);
      setParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set('from', String(draft.get('from')));
        next.set('to', String(draft.get('to')));
        return next;
      });
    }}>
      <label>From <input className="field-control" name="from" type="date" required defaultValue={from} /></label>
      <label>To <input className="field-control" name="to" type="date" required defaultValue={to} /></label>
      <button type="submit" className="button button-outline">Apply dates</button>
      <select className="field-control" aria-label="Date presets" value="" onChange={(e) => preset(e.target.value)}>
        <option value="">Date presets</option><option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="365">Last year</option>
      </select>
      <select className="field-control" aria-label="Department" value={selectedDepartment} onChange={(e) => {
        const next = new URLSearchParams(params);
        if (e.target.value) next.set('department', e.target.value);
        else next.delete('department');
        next.delete('doctor');
        setParams(next);
      }}>
        <option value="">All departments</option>{[...new Map(data?.doctors.flatMap((d) => d.department ? [[d.department.id, d.department.name] as const] : []))].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <select className="field-control" aria-label="Doctor" value={params.get('doctor') || ''} onChange={(e) => filter('doctor', e.target.value)}>
        <option value="">All doctors</option>{data?.doctors.filter((doctor) => !selectedDepartment || String(doctor.department?.id) === selectedDepartment).map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
      </select>
    </form>
    <p className="workspace-refresh" role="status">{loading && data ? 'Updating report?' : ''}</p>
    <p className="workflow-note">{appointmentView ? 'Dates refer to scheduled consultations.' : 'Dates refer to when payments or refunds were settled.'}</p>
    {error && <p className="form-errors" role="alert">{error}</p>}
    {!data ? !error && <LoadingScreen /> : <div aria-busy={loading}>
      <div className="metric-grid three-metrics">
        {(appointmentView
          ? [['Appointments', data.report.total], ['Completed', data.report.completed], ['Cancelled', data.report.cancelled]]
          : summary.map(([label, value]) => [label, money(value)]))
          .map(([label, value]) => <div className="metric-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}
      </div>
      {view === 'appointments' ? <ManagementTable rows={data.appointments} rowKey={(item) => item.id} dateColumn={3} columns={[
        { heading: 'Appointment', value: (a) => a.reference, cell: (a) => <Link to={`/appointments/${a.id}`}>{a.reference}</Link> },
        { heading: 'Doctor', value: (a) => a.doctor.name }, { heading: 'Patient', value: (a) => a.patient_name },
        { heading: 'Consultation date', value: (a) => a.slot.date, cell: (a) => formatDisplayDate(a.slot.date) },
        { heading: 'Visit type', value: (a) => a.visit_type_display }, { heading: 'Status', value: (a) => a.status_display, cell: (a) => <StatusPill status={a.status} label={a.status_display} /> },
      ]} /> : view === 'transactions' ? <ManagementTable key={view} rows={data.transactions.filter((item) => !transactionKind || item.kind === transactionKind)}
        rowKey={(item) => item.id} dateColumn={5}
        filters={<select className="field-control" aria-label="Transaction type" value={transactionKind} onChange={(e) => {
          const next = new URLSearchParams(params);
          next.set('view', 'transactions');
          if (e.target.value) next.set('kind', e.target.value);
          else next.delete('kind');
          setParams(next);
        }}><option value="">All transactions</option><option value="charge">Payments</option><option value="refund">Refunds</option></select>} columns={[
        { heading: 'Transaction', value: (item) => item.id, cell: (item) => <Link to={`/appointments/${item.appointment_id}?transaction=${item.id}`}>{item.id}</Link> },
        { heading: 'Appointment', value: (item) => item.reference }, { heading: 'Doctor', value: (item) => item.doctor },
        { heading: 'Type', value: (item) => item.kind === 'refund' ? 'Refund' : 'Payment' },
        { heading: 'Method', value: (item) => item.method_display }, { heading: 'Transaction date', value: (item) => item.processed_at, cell: (item) => formatDateTime(item.processed_at) },
        { heading: 'Amount', value: (item) => item.amount, cell: (item) => money(item.amount) },
      ]} /> : <ManagementTable key={view} rows={[...totals.values()].filter((row) => view === 'by-doctor' ? row.appointments > 0 : row.gross !== 0 || row.refunds !== 0)} rowKey={(item) => item.id} dateColumn={view === 'by-doctor' ? 2 : 4} columns={[
        { heading: 'Doctor', value: (item) => item.doctor }, { heading: 'Department', value: (item) => item.department },
        ...(view === 'by-doctor' ? [{ heading: 'Appointments', value: (item: DoctorTotals) => item.appointments }] : [
          { heading: 'Gross collections', value: (item: DoctorTotals) => item.gross, cell: (item: DoctorTotals) => money(item.gross) },
          { heading: 'Refunds', value: (item: DoctorTotals) => item.refunds, cell: (item: DoctorTotals) => money(item.refunds) },
          { heading: 'Hospital revenue', value: (item: DoctorTotals) => item.hospital, cell: (item: DoctorTotals) => money(item.hospital) },
          { heading: 'Doctor earnings', value: (item: DoctorTotals) => item.earnings, cell: (item: DoctorTotals) => money(item.earnings) },
        ]),
      ]} />}
    </div>}
  </>;
}
