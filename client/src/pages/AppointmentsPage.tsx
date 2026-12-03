import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { GreenDatePicker } from '../components/DateTimePickers.tsx';
import { Icon } from '../components/Icons.tsx';
import { PageSizeControl, SortableColumn } from '../components/ManagementTable.tsx';
import { LoadingScreen, StatusPill, formatDateTime, formatDisplayDate } from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useConfirm } from '../context/ConfirmContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Appointment, Doctor } from '../types/index.ts';

interface ApptsResponse {
  appointments: Appointment[];
  total: number;
  page: number;
  total_pages: number;
  active_sort: string;
  doctor_options: Doctor[];
}

export default function AppointmentsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { confirm } = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();

  const [data, setData] = useState<ApptsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const listRequest = useRef<AbortController>(null);

  // Filters synced to URL search params
  const status = searchParams.get('status') || '';
  const payment = searchParams.get('payment') || '';
  const paymentMethod = searchParams.get('payment_method') || '';
  const visitType = searchParams.get('visit_type') || '';
  const q = searchParams.get('q') || '';
  const datePreset = searchParams.get('date_preset') || '';
  const dateFrom = searchParams.get('date_from') || '';
  const dateTo = searchParams.get('date_to') || '';
  const doctor = searchParams.get('doctor') || '';
  const sort = searchParams.get('sort') || 'date_desc';
  const page = Number(searchParams.get('page') || 1) || 1;
  const size = Math.min(100, Math.max(1, Number(searchParams.get('limit')) || 25));

  const [searchInput, setSearchInput] = useState(q);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkAction, setBulkAction] = useState('');
  const [cancelNotifyOpen, setCancelNotifyOpen] = useState(false);
  const [cancelSubject, setCancelSubject] = useState('Appointment Cancellation Notice');
  const [cancelMessage, setCancelMessage] = useState(
    'Your scheduled consultation has been cancelled by the doctor. Please reschedule or contact reception for a full refund.'
  );
  const [cancelSending, setCancelSending] = useState(false);

  // Quick update modal state (Staff)
  const [quickTarget, setQuickTarget] = useState<Appointment | null>(null);
  const [qVisitType, setQVisitType] = useState<'first' | 'followup' | 'report'>('first');
  const [qFee, setQFee] = useState('');
  const [qFeeManual, setQFeeManual] = useState(false);
  const [qStatus, setQStatus] = useState('confirmed');
  const [qCollectCash, setQCollectCash] = useState(false);
  const [qCancelReason, setQCancelReason] = useState('');
  const [qNotes, setQNotes] = useState('');
  const [qSaving, setQSaving] = useState(false);

  const isPatient = user?.role === 'patient';

  const fetchList = useCallback(() => {
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true);
    setLoadError('');
    setSelectedIds([]);
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (payment) params.set('payment', payment);
    if (paymentMethod) params.set('payment_method', paymentMethod);
    if (visitType) params.set('visit_type', visitType);
    if (q) params.set('q', q);
    if (datePreset) params.set('date_preset', datePreset);
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    if (doctor) params.set('doctor', doctor);
    if (sort) params.set('sort', sort);
    if (isPatient) {
      params.set('limit', 'all');
    } else {
      params.set('page', String(page));
      params.set('limit', String(size));
    }

    api
      .get<ApptsResponse>(`/appointments?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        setData(res.data);
        setSelectedIds([]);
      })
      .catch((err) => { if (!controller.signal.aborted) setLoadError(getApiErrorMessage(err, 'Failed to load appointments.')); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
  }, [status, payment, paymentMethod, visitType, q, datePreset, dateFrom, dateTo, doctor, sort, page, size, isPatient]);

  useEffect(() => {
    fetchList();
    return () => listRequest.current?.abort();
  }, [fetchList]);

  useEffect(() => {
    if (searchParams.get('payment') === 'cancelled') {
      showToast('Online payment gateway session was cancelled or failed.', 'warning');
    }
  }, [searchParams, showToast]);

  const setParam = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams);
      for (const [k, v] of Object.entries(updates)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      if (!('page' in updates)) next.set('page', '1');
      setSearchParams(next, { replace: 'q' in updates });
    },
    [searchParams, setSearchParams]
  );

  // Sync URL ?q -> local input if navigated externally
  useEffect(() => {
    setSearchInput(q);
  }, [q]);

  // Instant live typing search (debounced)
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === q) return;
    const t = window.setTimeout(() => {
      setParam({ q: trimmed || null });
    }, 250);
    return () => window.clearTimeout(t);
  }, [searchInput, q, setParam]);

  const openQuickModal = (ap: Appointment) => {
    setQuickTarget(ap);
    setQVisitType(ap.visit_type);
    setQFee(String(ap.fee));
    setQFeeManual(false);
    setQStatus(ap.status);
    setQCollectCash(false);
    setQCancelReason(ap.cancellation_reason || '');
    setQNotes(ap.notes || '');
  };

  const handleQuickVisitChange = (vt: 'first' | 'followup' | 'report') => {
    setQVisitType(vt);
    if (!qFeeManual && quickTarget) {
      const feeMap = {
        first: quickTarget.doctor.initial_fee,
        followup: quickTarget.doctor.followup_fee,
        report: quickTarget.doctor.report_fee,
      };
      setQFee(String(feeMap[vt]));
    }
  };

  const submitQuickUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTarget) return;
    setQSaving(true);
    try {
      const res = await api.post<{ message: string; appointment: Appointment }>(
        `/appointments/${quickTarget.id}/quick-update`,
        {
          visit_type: qVisitType !== quickTarget.visit_type ? qVisitType : undefined,
          fee: Number(qFee) !== quickTarget.fee ? qFee : undefined,
          status: qStatus,
          cancellation_reason: qStatus === 'cancelled' ? qCancelReason : undefined,
          notes: qNotes,
          collect_cash: qCollectCash,
        }
      );
      showToast(res.data.message || 'Appointment updated.', 'success');
      setQuickTarget(null);
      fetchList();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to save update.'), 'error');
    } finally {
      setQSaving(false);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkAction || selectedIds.length === 0) return;
    if (bulkAction === 'doctor_cancel') {
      setCancelSubject('Appointment Cancellation Notice');
      setCancelMessage(
        'Your scheduled consultation has been cancelled by the doctor. Please reschedule or contact reception for a full refund.'
      );
      setCancelNotifyOpen(true);
      return;
    }
    const labels: Record<string, string> = {
      cash: 'record cash payment',
      completed: 'mark as completed',
      no_show: 'mark as no-show',
      doctor_cancel: 'cancel by doctor & queue full refunds',
    };
    const ok = await confirm({
      title: 'Confirm Bulk Update',
      message: `Apply "${labels[bulkAction] || bulkAction}" to ${selectedIds.length} selected appointment(s)?`,
      confirmText: 'Proceed',
      type: 'warning',
    });
    if (!ok) return;
    try {
      const res = await api.post<{ message: string; updated: number }>('/appointments/bulk', {
        selected: selectedIds,
        action: bulkAction,
      });
      showToast(res.data.message, res.data.updated ? 'success' : 'warning');
      setBulkAction('');
      fetchList();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Bulk update failed.'), 'error');
    }
  };

  const handleConfirmCancelAndNotify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cancelSending || selectedIds.length === 0) return;
    setCancelSending(true);
    try {
      // Send online portal notice & offline SMS notification before cancelling active appointments
      try {
        await api.post('/complaints/patient-message', {
          appointment_ids: selectedIds,
          subject: cancelSubject.trim(),
          message: cancelMessage.trim(),
          send_sms: true,
        });
      } catch {
        // Proceed with cancellation even if no active portal targets matched
      }
      const res = await api.post<{ message: string; updated: number }>('/appointments/bulk', {
        selected: selectedIds,
        action: 'doctor_cancel',
      });
      showToast(
        `${res.data.message} Online & SMS patient notifications sent.`,
        res.data.updated ? 'success' : 'warning'
      );
      setCancelNotifyOpen(false);
      setBulkAction('');
      fetchList();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not cancel selected appointments.'), 'error');
    } finally {
      setCancelSending(false);
    }
  };

  const appts = data?.appointments || [];
  const allChecked = appts.length > 0 && selectedIds.length === appts.length;

  const statusTabs = isPatient
    ? [
        ['', 'All Bookings'],
        ['pending', 'Pending'],
        ['confirmed', 'Confirmed'],
        ['completed', 'Completed'],
        ['cancelled', 'Cancelled'],
      ]
    : [
        ['', 'All'],
        ['pending', 'Pending'],
        ['confirmed', 'Confirmed'],
        ['completed', 'Completed'],
        ['cancelled', 'Cancelled'],
        ['no_show', 'No Show'],
        ['expired', 'Expired'],
      ];

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{isPatient ? 'My Appointments' : 'Appointments'}</h1>
          <p>
            {isPatient
              ? 'Find your appointment time, queue number, and payment status.'
              : user?.role === 'doctor' ? 'Review your consultation list and update visit outcomes.' : 'Find bookings, check visit status, and open appointment details.'}
          </p>
        </div>
        <div className="heading-actions no-print">
          <Link
            className="button button-primary"
            to={isPatient ? '/doctors' : user?.role === 'doctor' ? '/schedules' : '/reception/book'}
          >
            <Icon id="ic-plus" />{' '}
            {isPatient
              ? 'Book Appointment'
              : user?.role === 'doctor'
                ? 'Manage My Slots'
                : 'Register Booking'}
          </Link>
        </div>
      </div>

      {/* Unified Excel Sheet Appointments Container */}
      <div className="excel-sheet-panel">
        <div className="excel-sheet-header-bar no-print">
          <div className="activity-filter-toolbar" style={{ marginBottom: 10 }}>
            <div className="staff-live-search-wrap" style={{ flex: '1 1 280px', maxWidth: 460 }}>
              <Icon id="ic-search" className="icon search-ic" />
              <input
                type="text"
                className="field-control"
                placeholder={
                  isPatient
                    ? 'Type to search reference or doctor...'
                    : 'Type to search ref, patient name, phone, doctor...'
                }
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                autoComplete="off"
              />
              {searchInput && (
                <button
                  type="button"
                  className="staff-live-search-clear"
                  title="Clear search"
                  onClick={() => setSearchInput('')}
                >
                  ✕
                </button>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                marginLeft: 'auto',
                flexWrap: 'wrap',
              }}
            >
              <div className="sheet-indicator">

                <span>
                  {loading ? 'Updating appointments?' : `${data?.total ?? 0} matching appointments`}
                </span>
              </div>
              {!isPatient && (
                <button
                  type="button"
                  className="button button-small button-outline"
                  onClick={() => window.print()}
                >
                  Print List
                </button>
              )}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              alignItems: 'center',
            }}
          >
            <select
              className="field-control activity-select"
              aria-label="Filter by status"
              value={status}
              onChange={(e) => setParam({ status: e.target.value || null })}
            >
              {statusTabs.map(([val, lbl]) => (
                <option key={val || 'all'} value={val}>
                  {val === '' ? 'All statuses' : lbl}
                </option>
              ))}
            </select>

            {!isPatient && (
              <>
                <select
                  className="field-control activity-select"
                  aria-label="Filter by date range"
                  value={dateFrom || dateTo ? 'custom' : datePreset}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    if (nextVal === 'custom') {
                      setParam({ date_preset: 'custom' });
                    } else {
                      setParam({
                        date_preset: nextVal || null,
                        date_from: null,
                        date_to: null,
                      });
                    }
                  }}
                >
                  <option value="">Any Date</option>
                  <option value="today">Today</option>
                  <option value="upcoming">Upcoming</option>
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                  <option value="custom">Custom Date Range</option>
                </select>

                {(datePreset === 'custom' || dateFrom || dateTo) && (
                  <>
                    <div style={{ width: 185 }}>
                      <GreenDatePicker
                        value={dateFrom}
                        onChange={(v) => setParam({ date_from: v || null, date_preset: 'custom' })}
                        placeholder="From Date"
                      />
                    </div>
                    <div style={{ width: 185 }}>
                      <GreenDatePicker
                        value={dateTo}
                        onChange={(v) => setParam({ date_to: v || null, date_preset: 'custom' })}
                        placeholder="To Date"
                      />
                    </div>
                  </>
                )}

                {data?.doctor_options && data.doctor_options.length > 1 && (
                  <select
                    className="field-control activity-select"
                    aria-label="Filter by specialist"
                    value={doctor}
                    onChange={(e) => setParam({ doctor: e.target.value || null })}
                  >
                    <option value="">All Specialists</option>
                    {data.doctor_options.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  className="field-control activity-select"
                  aria-label="Filter by payment status"
                  value={payment}
                  onChange={(e) => setParam({ payment: e.target.value || null })}
                >
                  <option value="">All Payments</option>
                  <option value="unpaid">Unpaid</option>
                  <option value="paid">Paid</option>
                  <option value="refund_pending">Refund Pending</option>
                  <option value="partially_refunded">Partly Refunded</option>
                  <option value="refunded">Refunded</option>
                </select>
                <select className="field-control activity-select" aria-label="Filter by payment method" value={paymentMethod} onChange={(e) => setParam({ payment_method: e.target.value || null })}>
                  <option value="">Any payment method</option><option value="cash">Cash</option><option value="online">Online</option>
                </select>
                <select className="field-control activity-select" aria-label="Filter by visit type" value={visitType} onChange={(e) => setParam({ visit_type: e.target.value || null })}>
                  <option value="">Any visit type</option><option value="first">First visit</option><option value="followup">Follow-up</option><option value="report">Report review</option>
                </select>
              </>
            )}

            <select
              className="field-control activity-select"
              aria-label="Sort appointments"
              value={sort}
              onChange={(e) => setParam({ sort: e.target.value })}
            >
              {sort.includes('.') && <option value={sort}>Column sort</option>}
              <option value="date_desc">Latest to oldest</option>
              <option value="date_asc">Oldest to latest</option>
              <option value="newest">Recently Booked</option>
              <option value="fee_desc">Highest Fee</option>
              <option value="fee_asc">Lowest Fee</option>
            </select>
          </div>
        </div>

        {/* Staff Bulk Bar */}
        {!isPatient && selectedIds.length > 0 && (
          <form
            onSubmit={handleBulkSubmit}
            className="notice notice-info no-print"
            style={{
              margin: '12px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <strong>{selectedIds.length} appointment(s) selected</strong>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <select
                className="field-control"
                style={{ width: 'auto' }}
                value={bulkAction}
                onChange={(e) => setBulkAction(e.target.value)}
                required
              >
                <option value="">Choose bulk action...</option>
                {user?.role !== 'doctor' && <option value="cash">Record cash payment</option>}
                <option value="completed">Mark Completed</option>
                <option value="no_show">Mark Did Not Attend</option>
                {(user?.role === 'doctor' || user?.role === 'admin') && (
                  <option value="doctor_cancel">Cancel by Doctor (Full Refund)</option>
                )}
              </select>
              <button type="submit" className="button button-primary button-small">
                Run Action
              </button>
            </div>
          </form>
        )}

        {/* Excel Sheet Table */}
        {loadError && <p className="form-errors padded-panel" role="alert">{loadError}</p>}
        {loading && !data ? (
          <LoadingScreen label="Loading appointments?" />
        ) : appts.length === 0 ? (
          <div className="empty-state" style={{ padding: 48 }}>
            <h3>No appointments match these filters</h3>
            <p className="muted">Try another search keyword or adjust dropdown filters.</p>
          </div>
        ) : (
          <div className="excel-table-wrap">
            <table className="excel-grid-table">
              <thead>
                <tr>
                  {!isPatient && (
                    <th className="no-print" style={{ width: 38 }}>
                      <input
                        type="checkbox"
                        checked={allChecked}
                        onChange={(e) =>
                          setSelectedIds(e.target.checked ? appts.map((a) => a.id) : [])
                        }
                        aria-label="Select all rows"
                      />
                    </th>
                  )}
                  <SortableColumn name="reference" sort={sort} onChange={(sort) => setParam({ sort })}>Appointment ID</SortableColumn>
                  {!isPatient && <SortableColumn name="patient" sort={sort} onChange={(sort) => setParam({ sort })}>Patient</SortableColumn>}
                  {user?.role !== 'doctor' && <SortableColumn name="doctor" sort={sort} onChange={(sort) => setParam({ sort })}>Doctor</SortableColumn>}
                  <SortableColumn name="date" sort={sort} onChange={(sort) => setParam({ sort })}>Date &amp; Time</SortableColumn>
                  <SortableColumn name="visit" sort={sort} onChange={(sort) => setParam({ sort })}>Visit Type</SortableColumn>
                  <SortableColumn name="payment" sort={sort} onChange={(sort) => setParam({ sort })}>Payment</SortableColumn>
                  <SortableColumn name="status" sort={sort} onChange={(sort) => setParam({ sort })}>Appointment Status</SortableColumn>
                  {user?.role === 'admin' && <th>Details</th>}
                  <th className="no-print">{isPatient ? 'Report Issue' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody>
                {appts.map((ap) => (
                  <tr key={ap.id}>
                    {!isPatient && (
                      <td className="no-print">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(ap.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked
                                ? [...prev, ap.id]
                                : prev.filter((id) => id !== ap.id)
                            )
                          }
                          aria-label={`Select ${ap.reference}`}
                        />
                      </td>
                    )}
                    <td>
                      <Link to={`/appointments/${ap.id}`} style={{ fontWeight: 700, color: 'var(--forest)' }}>
                        {ap.reference}
                      </Link>
                      <div className="muted" style={{ fontSize: '0.78rem' }}>
                        Serial #{ap.serial_number} · {ap.source_display}
                      </div>
                      {user?.role === 'admin' && ap.created_by_name && (
                        <div className="muted" style={{ fontSize: '0.76rem' }}>
                          By {ap.created_by_name}
                        </div>
                      )}
                    </td>
                    {!isPatient && (
                      <td>
                        <strong>{ap.patient_name}</strong>
                        <div className="muted" style={{ fontSize: '0.82rem' }}>
                          {ap.guest_phone}
                          {ap.patient_username ? ` · @${ap.patient_username}` : ' · Walk-in/Guest'}
                        </div>
                        {user?.role === 'admin' && (ap.guest_age !== null || ap.guest_gender) && (
                          <div className="muted" style={{ fontSize: '0.78rem' }}>
                            {[
                              ap.guest_age !== null ? `Age ${ap.guest_age}` : '',
                              ap.guest_gender ? ap.guest_gender : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </td>
                    )}
                    {user?.role !== 'doctor' && <td>
                      <strong>{ap.doctor.name}</strong>
                      <div className="muted" style={{ fontSize: '0.82rem' }}>
                        {ap.doctor.department?.name || 'General Consultation'}
                        {ap.doctor.active_room ? ` · ${ap.doctor.active_room}` : ''}
                      </div>
                    </td>}
                    <td>
                      <strong>{formatDisplayDate(ap.slot.date)}</strong>
                      <div className="muted" style={{ fontSize: '0.82rem' }}>
                        {ap.slot.start_time_12h} – {ap.slot.end_time_12h}
                      </div>
                    </td>
                    <td>{ap.visit_type_display}</td>
                    <td>
                      <strong>BDT {ap.fee.toFixed(2)}</strong>
                      <div className="muted">{ap.payment_method_display}</div>
                      <StatusPill status={ap.payment_status} label={ap.payment_status_display} />
                      {user?.role === 'admin' && (
                        <div className="muted" style={{ fontSize: '0.76rem', marginTop: 4 }}>
                          Dr: {ap.doctor_cut.toFixed(0)} · Hosp: {ap.hospital_cut.toFixed(0)}
                          {ap.refund_request ? ` · Refund BDT ${ap.refund_request.amount.toFixed(0)} (${ap.refund_request.status_display})` : ''}
                        </div>
                      )}
                    </td>
                    <td>
                      <StatusPill status={ap.status} label={ap.status_display} />
                      {user?.role === 'admin' && ap.cancellation_reason && (
                        <div className="muted" style={{ fontSize: '0.78rem', marginTop: 4 }}>
                          Reason: {ap.cancellation_reason}
                        </div>
                      )}
                    </td>
                    {user?.role === 'admin' && (
                      <td style={{ maxWidth: 230, fontSize: '0.82rem' }}>
                        {ap.notes && <div><strong>Note:</strong> {ap.notes}</div>}
                        {ap.refund_request?.reason && (
                          <div className="muted">Refund: {ap.refund_request.reason}</div>
                        )}
                        <div className="muted" style={{ fontSize: '0.76rem' }}>
                          Booked {formatDateTime(ap.created_at)}
                        </div>
                      </td>
                    )}
                    <td className="no-print">
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {user?.role === 'admin' ? (
                          <button
                            type="button"
                            className="button button-small button-outline"
                            onClick={() => openQuickModal(ap)}
                          >
                            Edit
                          </button>
                        ) : (
                          <>
                            {!isPatient && (
                              <button
                                type="button"
                                className="button button-small button-outline"
                                onClick={() => openQuickModal(ap)}
                              >
                                Quick Edit
                              </button>
                            )}
                            {isPatient && <Link className="button button-small button-outline" to={`/complaints/new?appointment=${ap.id}&issue=1`}>Report Issue</Link>}
                            {!isPatient && <Link className="button button-small button-outline" to={`/appointments/${ap.id}`}>Details</Link>}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {data && !isPatient && (
          <div
            className="no-print"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 18px',
              borderTop: '1px solid var(--line)',
            }}
          >
            <PageSizeControl size={size} onChange={(next) => setParam({ limit: String(next) })} />
              <span className="muted">
              Showing page {data.page} of {data.total_pages} ({data.total} total)
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="button button-small button-outline"
                disabled={data.page <= 1}
                onClick={() => setParam({ page: String(data.page - 1) })}
              >
                Previous
              </button>
              <button
                type="button"
                className="button button-small button-outline"
                disabled={data.page >= data.total_pages}
                onClick={() => setParam({ page: String(data.page + 1) })}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Staff Quick Update Modal */}
      {quickTarget && createPortal(
        <div
          className="sm-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuickTarget(null);
          }}
        >
          <div className="panel" style={{ width: '100%', maxWidth: 520, padding: 24 }}>
            <div style={{ marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>{user?.role === 'admin' ? 'Edit Appointment' : 'Quick Update'} — {quickTarget.reference}</h2>
              <p className="muted" style={{ margin: '4px 0 0' }}>
                {quickTarget.patient_name} · {quickTarget.doctor.name}
              </p>
            </div>

            <form onSubmit={submitQuickUpdate} className="form-grid two-col">
              <div className="form-group">
                <label htmlFor="qu-visit">Visit Type</label>
                <select
                  id="qu-visit"
                  disabled={quickTarget.payment_status !== 'unpaid' || user?.role === 'receptionist'}
                  className="field-control"
                  value={qVisitType}
                  onChange={(e) =>
                    handleQuickVisitChange(e.target.value as 'first' | 'followup' | 'report')
                  }
                >
                  <option value="first">First Visit / New</option>
                  <option value="followup">Follow-up Visit</option>
                  <option value="report">Report Review</option>
                </select>
              </div>

              <div className="form-group">
                <label htmlFor="qu-fee">Consultation Fee (BDT)</label>
                <input
                  id="qu-fee"
                  disabled={quickTarget.payment_status !== 'unpaid' || user?.role === 'receptionist'}
                  type="number"
                  min={0}
                  step="1"
                  className="field-control"
                  value={qFee}
                  onChange={(e) => {
                    setQFee(e.target.value);
                    setQFeeManual(true);
                  }}
                />
              </div>

              <div className="form-group full">
                <label htmlFor="qu-status">Appointment Status</label>
                <select
                  id="qu-status"
                  className="field-control"
                  value={qStatus}
                  onChange={(e) => setQStatus(e.target.value)}
                >
                  <option value="pending">Awaiting payment</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="completed">Completed</option>
                  <option value="no_show">Did not attend</option>
                  {(user?.role === 'doctor' || user?.role === 'admin' || qStatus === 'cancelled') && <option value="cancelled">Cancelled</option>}
                </select>
              </div>

              {qStatus === 'cancelled' && (
                <div className="form-group full">
                  <label htmlFor="qu-cancel-reason">Cancellation Reason</label>
                  <input
                    id="qu-cancel-reason"
                    type="text"
                    className="field-control"
                    value={qCancelReason}
                    onChange={(e) => setQCancelReason(e.target.value)}
                    placeholder="Reason for cancellation..."
                  />
                </div>
              )}

              {user?.role !== 'doctor' && quickTarget.accepted_payment_methods.includes('cash') && quickTarget.payment_status === 'unpaid' && qStatus !== 'cancelled' && (
                <div className="form-group full">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={qCollectCash}
                      onChange={(e) => setQCollectCash(e.target.checked)}
                    />
                    Collect cash payment now (BDT {qFee || quickTarget.fee})
                  </label>
                </div>
              )}

              <div className="form-group full">
                <label htmlFor="qu-notes">Appointment note</label>
                <textarea
                  id="qu-notes"
                  rows={2}
                  className="field-control"
                  value={qNotes}
                  onChange={(e) => setQNotes(e.target.value)}
                />
              </div>

              <div className="form-group full" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => setQuickTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="button button-primary" disabled={qSaving}>
                  {qSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Bulk Cancel & Patient Notification Modal */}
      {cancelNotifyOpen &&
        createPortal(
          <div
            className="sm-modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget && !cancelSending) setCancelNotifyOpen(false);
            }}
          >
            <form
              className="sm-modal-panel"
              style={{ maxWidth: 520 }}
              onSubmit={handleConfirmCancelAndNotify}
            >
              <div className="sm-modal-header">
                <div>
                  <p className="eyebrow" style={{ marginBottom: 2 }}>
                    ONLINE &amp; OFFLINE SMS NOTICE
                  </p>
                  <h2 style={{ margin: 0 }}>
                    Cancel &amp; Notify {selectedIds.length} Patient(s)
                  </h2>
                </div>
              </div>
              <div className="sm-modal-body">
                <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
                  <div className="form-group">
                    <label htmlFor="cn-bulk-subj">Subject *</label>
                    <input
                      id="cn-bulk-subj"
                      type="text"
                      maxLength={150}
                      className="field-control"
                      required
                      value={cancelSubject}
                      onChange={(e) => setCancelSubject(e.target.value)}
                    />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label htmlFor="cn-bulk-msg">Short Message (Online Portal &amp; Offline SMS) *</label>
                    <textarea
                      id="cn-bulk-msg"
                      rows={3}
                      className="field-control"
                      required
                      value={cancelMessage}
                      onChange={(e) => setCancelMessage(e.target.value)}
                    />
                  </div>
                </div>
              </div>
              <div className="sm-modal-footer">
                <button
                  type="button"
                  className="button button-outline"
                  disabled={cancelSending}
                  onClick={() => setCancelNotifyOpen(false)}
                >
                  Back
                </button>
                <button type="submit" className="button button-primary" disabled={cancelSending}>
                  {cancelSending ? 'Cancelling & Sending…' : 'Confirm Cancel & Send Notice'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </>
  );
}
