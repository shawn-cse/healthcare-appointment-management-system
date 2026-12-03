import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { GreenDatePicker } from '../components/DateTimePickers.tsx';
import { Icon } from '../components/Icons.tsx';
import { PageSizeControl, SortableColumn } from '../components/ManagementTable.tsx';
import { LoadingScreen, formatDateTime } from '../components/UI.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { AuditEvent } from '../types/index.ts';

type AuditResponse = { events: AuditEvent[]; total: number; page: number; total_pages: number };
const categories = [
  ['bookings', 'Appointments'], ['finance', 'Payments & refunds'], ['schedules', 'Schedules'],
  ['account', 'Accounts'], ['management', 'Hospital settings'], ['complaints', 'Complaints & support'],
  ['reports', 'Report exports'],
];
const actors = [['admin', 'Administrator'], ['doctor', 'Doctor'], ['receptionist', 'Receptionist'], ['patient', 'Patient'], ['system', 'System']];
const headings = [['date', 'Time'], ['action', 'Activity'], ['actor', 'By'], ['target', 'Record'], ['detail', 'Details']];

export default function AuditLogPage() {
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<AuditResponse>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const q = params.get('q') || '';
  const date = params.get('date') || '';
  const size = Math.min(100, Math.max(1, Math.trunc(Number(params.get('limit'))) || 25));
  const sort = params.get('sort') || 'date.desc';
  const [search, setSearch] = useState(q);
  const query = params.toString();

  useEffect(() => { setSearch(q); }, [q]);
  useEffect(() => {
    const value = search.trim();
    if (value === q) return;
    const timer = window.setTimeout(() => {
      setParams((previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set('q', value);
        else next.delete('q');
        next.delete('page');
        return next;
      }, { replace: true });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q, search, setParams]);

  useEffect(() => {
    const controller = new AbortController();
    const request = new URLSearchParams(query);
    request.set('limit', String(size));
    setLoading(true);
    setError('');
    api.get<AuditResponse>(`/audit?${request}`, { signal: controller.signal })
      .then(({ data }) => setData(data))
      .catch((err) => {
        if (!controller.signal.aborted) setError(getApiErrorMessage(err, 'Could not load activity.'));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, size]);

  function filter(key: string, value: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (key !== 'page') next.delete('page');
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const filters = new URLSearchParams(query);
      filters.delete('page');
      filters.delete('limit');
      const { data } = await api.get<Blob>(`/audit/csv?${filters}`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'green-hospital-activity.csv';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not export activity.'), 'error');
    } finally { setExporting(false); }
  }

  return <>
    <div className="page-heading">
      <div><h1>Activity log</h1><p>Search who changed a record and when.</p></div>
    </div>
    <section className="panel management-table">
      <div className="management-table-tools">
        <input className="field-control" type="search" aria-label="Search activity" placeholder="Search activity" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="field-control" aria-label="Activity category" value={params.get('category') || ''} onChange={(e) => filter('category', e.target.value)}>
          <option value="">All categories</option>
          {categories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select className="field-control" aria-label="Actor role" value={params.get('actor') || ''} onChange={(e) => filter('actor', e.target.value)}>
          <option value="">Everyone</option>
          {actors.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select className="field-control" aria-label="Activity date range" value={date} onChange={(e) => filter('date', e.target.value)}>
          <option value="">All dates</option><option value="today">Today</option>
          <option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="custom">Custom dates</option>
        </select>
        {date === 'custom' && (
          <div className="audit-custom-dates">
            <label className="audit-date-field" htmlFor="audit-date-from">
              <span>From</span>
              <GreenDatePicker
                id="audit-date-from"
                value={params.get('from') || ''}
                onChange={(val) => filter('from', val)}
                placeholder="Select start date"
                maxToday
              />
            </label>
            <label className="audit-date-field" htmlFor="audit-date-to">
              <span>To</span>
              <GreenDatePicker
                id="audit-date-to"
                value={params.get('to') || ''}
                onChange={(val) => filter('to', val)}
                placeholder="Select end date"
                maxToday
              />
            </label>
          </div>
        )}
      </div>
      {error && <p className="form-errors padded-panel" role="alert">{error}</p>}
      {loading && !data ? <LoadingScreen /> : data && <>
        <div className="management-table-tools audit-status-bar">
          <span role="status">{loading ? 'Updating activity…' : `${data.total} matching events`}</span>
          <button
            type="button"
            className="button button-outline button-sm"
            onClick={() => void exportCsv()}
            disabled={exporting || loading || !data?.total}
          >
            <Icon id="ic-download" /> {exporting ? 'Exporting…' : 'Export as CSV'}
          </button>
        </div>
        <div className="excel-table-wrap" aria-busy={loading}>
          <table className="excel-grid-table">
            <thead><tr>{headings.map(([key, label]) => <SortableColumn key={key} name={key} sort={sort} onChange={(value) => filter('sort', value)}>{label}</SortableColumn>)}</tr></thead>
            <tbody>{data.events.length ? data.events.map((event) => <tr key={event.id}>
              <td>{formatDateTime(event.created_at)}</td>
              <td><strong>{event.action_label}</strong><br /><small>{event.action_category}</small></td>
              <td>{event.actor_info.name}<br /><small>{event.actor_info.role}</small></td>
              <td>{event.formatted_target.is_appointment
                ? <Link to={`/appointments?q=${encodeURIComponent(event.formatted_target.ref)}`}>{event.formatted_target.label}</Link>
                : event.formatted_target.label}</td>
              <td>{event.clean_detail}</td>
            </tr>) : <tr><td colSpan={headings.length}>No activity matches these filters.</td></tr>}</tbody>
          </table>
        </div>
        <div className="management-table-tools">
          <PageSizeControl size={size} onChange={(value) => filter('limit', String(value))} />
          <span>Page {data.page} of {data.total_pages}</span>
          <button type="button" className="button button-small button-outline" disabled={loading || data.page <= 1} onClick={() => filter('page', String(data.page - 1))}>Previous</button>
          <button type="button" className="button button-small button-outline" disabled={loading || data.page >= data.total_pages} onClick={() => filter('page', String(data.page + 1))}>Next</button>
        </div>
      </>}
    </section>
  </>;
}
