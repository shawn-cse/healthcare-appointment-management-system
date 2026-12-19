import { useState, type FormEvent } from 'react';
import api, { getApiErrorMessage } from '../api/api.ts';
import { useConfirm } from '../context/ConfirmContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Appointment, UserRole } from '../types/index.ts';

export function AppointmentEditor({ appointment, role, started, disabled, setBusy, onSaved }: {
  appointment: Appointment;
  role: Exclude<UserRole, 'patient'>;
  started: boolean;
  disabled: boolean;
  setBusy: (value: boolean) => void;
  onSaved: (appointment: Appointment) => void;
}) {
  const { showToast } = useToast();
  const { confirm } = useConfirm();
  const [visit, setVisit] = useState(appointment.visit_type);
  const [fee, setFee] = useState(String(appointment.fee));
  const [feeEdited, setFeeEdited] = useState(false);
  const [status, setStatus] = useState(appointment.status);
  const [notes, setNotes] = useState(appointment.notes);
  const [reason, setReason] = useState('');
  const [cash, setCash] = useState(false);

  const active = ['pending', 'confirmed'].includes(appointment.status);
  const canAdjustFee = active && appointment.payment_status === 'unpaid' && role !== 'receptionist';
  const canCollect = !['cancelled', 'expired'].includes(appointment.status) && role !== 'doctor' && appointment.accepted_payment_methods.includes('cash') &&
    appointment.payment_status === 'unpaid' && (!appointment.payment_due_at || Date.parse(appointment.payment_due_at) > Date.now());
  const collecting = canCollect && cash && status !== 'cancelled';
  const statusReady = started && (appointment.status === 'confirmed' || (appointment.status === 'pending' && collecting));
  const canCancel = active && !started && role !== 'receptionist';
  const dirty = visit !== appointment.visit_type || Number(fee) !== appointment.fee || status !== appointment.status ||
    notes !== appointment.notes || collecting;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !dirty) return;
    setBusy(true);
    try {
      if (collecting || status === 'cancelled' && status !== appointment.status) {
        const accepted = await confirm(collecting ? {
          title: 'Record cash payment',
          message: `Confirm cash collection of BDT ${Number(fee).toFixed(2)} for ${appointment.reference}.`,
          confirmText: 'Record cash and save',
        } : {
          title: 'Cancel on behalf of the doctor',
          message: `Cancel ${appointment.reference} and apply the doctor-initiated refund rules?`,
          confirmText: 'Cancel appointment', type: 'danger',
        });
        if (!accepted) return;
      }
      const { data } = await api.post<{ appointment: Appointment; message: string }>(`/appointments/${appointment.id}/quick-update`, {
        expected_updated_at: appointment.updated_at,
        visit_type: canAdjustFee && visit !== appointment.visit_type ? visit : undefined,
        fee: canAdjustFee && Number(fee) !== appointment.fee ? fee : undefined,
        status: status !== appointment.status ? status : undefined,
        cancellation_reason: status === 'cancelled' ? reason : undefined,
        notes: notes !== appointment.notes ? notes : undefined,
        collect_cash: collecting,
      });
      onSaved(data.appointment);
      showToast(data.message, 'success');
    } catch (error) {
      showToast(getApiErrorMessage(error, 'Could not save the appointment.'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return <form className="form-grid appointment-editor" onSubmit={save}>
    <h3>Edit appointment</h3>
    <label className="form-group">Visit type
      <select className="field-control" value={visit} disabled={disabled || !canAdjustFee} onChange={(event) => {
        const next = event.target.value as Appointment['visit_type'];
        setVisit(next);
        if (!feeEdited) {
          const { initial_fee, followup_fee, report_fee } = appointment.doctor;
          setFee(String(next === appointment.visit_type ? appointment.fee : { first: initial_fee, followup: followup_fee, report: report_fee }[next]));
        }
      }}>
        <option value="first">First visit / new patient</option>
        <option value="followup">Follow-up visit</option>
        <option value="report">Report review</option>
      </select>
    </label>
    <label className="form-group">Consultation fee (BDT)
      <input className="field-control" type="number" step="0.01" min={0} max={9999999.99} required value={fee}
        disabled={disabled || !canAdjustFee} onChange={(event) => { setFee(event.target.value); setFeeEdited(true); }} />
    </label>
    <label className="form-group">Appointment status
      <select className="field-control" value={status} disabled={disabled || (!statusReady && !canCancel)}
        onChange={(event) => setStatus(event.target.value as Appointment['status'])}>
        <option value={appointment.status}>{appointment.status_display}</option>
        {statusReady && (collecting || appointment.payment_status === 'paid') && <option value="completed">Completed</option>}
        {statusReady && <option value="no_show">Did not attend</option>}
        {canCancel && <option value="cancelled">Cancelled by doctor</option>}
      </select>
    </label>
    {status === 'cancelled' && status !== appointment.status && <label className="form-group">Cancellation reason
      <input className="field-control" value={reason} disabled={disabled} onChange={(event) => setReason(event.target.value)} />
    </label>}
    {canCollect && status !== 'cancelled' && <label className="appointment-editor-option">
      <input type="checkbox" checked={cash} disabled={disabled} onChange={(event) => {
        setCash(event.target.checked);
        if (!event.target.checked && (appointment.status === 'pending' || (status === 'completed' && appointment.payment_status !== 'paid'))) {
          setStatus(appointment.status);
        }
      }} /> Record cash payment (BDT {fee})
    </label>}
    <label className="form-group">Appointment note
      <textarea className="field-control" rows={3} value={notes} disabled={disabled} onChange={(event) => setNotes(event.target.value)} />
    </label>
    <button type="submit" className="button button-primary" disabled={disabled || !dirty}>Save changes</button>
  </form>;
}
