import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { LoadingScreen } from '../components/UI.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Doctor } from '../types/index.ts';

type RulesResponse = { doctor: Doctor; is_admin: boolean; gateway_enabled: boolean };
type NumberFieldName = 'initial_fee' | 'followup_fee' | 'followup_within_days' | 'report_fee' |
  'report_within_days' | 'booking_window_hours' | 'payment_deadline_hours' | 'cancel_fee_value';

export default function DoctorRulesPage() {
  const { id } = useParams<{ id: string }>();
  const { showToast } = useToast();
  const [meta, setMeta] = useState<RulesResponse>();
  const [draft, setDraft] = useState<Doctor>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setMeta(undefined);
    setDraft(undefined);
    setError('');
    api.get<RulesResponse>(`/staff/doctor/${id}/rules`, { signal: controller.signal })
      .then(({ data }) => { setMeta(data); setDraft(data.doctor); })
      .catch((err) => {
        if (!controller.signal.aborted) setError(getApiErrorMessage(err, 'Could not load doctor rules.'));
      });
    return () => controller.abort();
  }, [id]);

  if (!meta || !draft) {
    return <><div className="page-heading"><h1>Fees &amp; booking rules</h1></div>
      {error ? <p className="form-errors" role="alert">{error}</p> : <LoadingScreen />}
    </>;
  }

  const saved = meta.doctor;
  const dirty = draft !== saved;
  function update<K extends keyof Doctor>(key: K, value: Doctor[K]) {
    setDraft((current) => current && { ...current, [key]: value });
  }

  function numberField(name: NumberFieldName, label: string, options: { min?: number; max?: number; step?: number; optional?: boolean; hint?: string } = {}) {
    return <label className="form-group">{label}
      <input className="field-control" type="number" min={options.min ?? 0} max={options.max ?? 9_999_999.99}
        step={options.step ?? 1} required={!options.optional} value={Number.isNaN(draft![name]) ? '' : draft![name] ?? ''}
        onChange={(e) => update(name, e.target.value === '' && options.optional ? null : e.target.valueAsNumber)} />
      {options.hint && <small>{options.hint}</small>}
    </label>;
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    setError('');
    if (!draft.accepted_payment_methods.length) {
      setError('Choose at least one payment method.');
      return;
    }
    if (draft.payment_policy === 'within' && draft.booking_window_hours !== null &&
        draft.payment_deadline_hours >= draft.booking_window_hours) {
      setError('The advance booking window must be longer than the payment cutoff.');
      return;
    }
    const fields = [
      'designation', 'qualifications', 'initial_fee', 'followup_fee', 'followup_within_days',
      'report_fee', 'report_within_days', 'is_available', 'booking_window_hours',
      'accepted_payment_methods', 'payment_policy', 'payment_deadline_hours', 'cancel_fee_mode', 'cancel_fee_value',
    ] as const;
    const payload = Object.fromEntries(fields.filter((key) => draft[key] !== saved[key]).map((key) => [key, draft[key]]));
    if (!Object.keys(payload).length) return;
    setSaving(true);
    try {
      const { data } = await api.put<{ doctor: Doctor; message: string }>(`/staff/doctor/${id}/rules`, payload);
      setMeta((current) => current && { ...current, doctor: data.doctor });
      setDraft(data.doctor);
      showToast(data.message, 'success');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save doctor rules.'));
    } finally { setSaving(false); }
  }

  return <>
    <div className="page-heading">
      <div><h1>Fees &amp; booking rules</h1><p>{saved.full_doctor_title}</p></div>
      <div className="heading-actions">
        <Link className="button button-outline" to={`/schedules?doctor=${saved.id}`}>Schedule</Link>
        {meta.is_admin && <Link className="button button-outline" to={`/staff/${saved.user_id}`}>Staff profile</Link>}
      </div>
    </div>

    <form className="panel padded-panel workflow-form" onSubmit={save}>
      <section aria-labelledby="consultation-fees">
        <h2 id="consultation-fees">Consultation fees</h2>
        <div className="form-grid two-col">
          {numberField('initial_fee', 'First visit (BDT)', { step: 0.01 })}
          {numberField('followup_fee', 'Follow-up visit (BDT)', { step: 0.01 })}
          {numberField('report_fee', 'Report review (BDT)', { step: 0.01 })}
          {numberField('followup_within_days', 'Follow-up eligibility (days)', { min: 1, max: 4320, hint: 'Counted from the last completed visit with this doctor.' })}
          {numberField('report_within_days', 'Report review eligibility (days)', { min: 1, max: 4320 })}
        </div>
      </section>
      <section aria-labelledby="booking-payment">
        <h2 id="booking-payment">Booking &amp; payment</h2>
        <div className="form-grid two-col">
          <div className="form-group full workflow-options"><label>
            <input type="checkbox" checked={draft.is_available} onChange={(e) => update('is_available', e.target.checked)} />
            Accept new appointments
          </label></div>
          {numberField('booking_window_hours', 'Advance booking window (hours)', { min: 1, max: 4320, optional: true,
            hint: `Leave blank to keep the standard window of up to ${saved.booking_advance_days} days for online booking.` })}
          <label className="form-group">When payment is due
            <select className="field-control" value={draft.payment_policy} onChange={(e) => {
              const policy = e.target.value as Doctor['payment_policy'];
              update('payment_policy', policy);
              if (policy === 'within' && draft.booking_window_hours === null) update('booking_window_hours', Math.min(4320, draft.booking_advance_days * 24));
            }}>
              <option value="on_day">At the appointment</option><option value="within">Advance payment required</option>
            </select>
          </label>
          <fieldset className="form-group full"><legend>Accepted payment methods</legend>
            <div className="workflow-options">{(['cash', 'online'] as const).map((method) => <label key={method}>
              <input type="checkbox" checked={draft.accepted_payment_methods.includes(method)} onChange={(e) =>
                update('accepted_payment_methods', e.target.checked ? [...draft.accepted_payment_methods, method] : draft.accepted_payment_methods.filter((item) => item !== method))} />
              {method === 'cash' ? 'Reception counter' : 'Online'}
            </label>)}</div>
            {!meta.gateway_enabled && draft.accepted_payment_methods.includes('online') && <small>Online checkout requires a configured payment gateway.</small>}
          </fieldset>
          {draft.payment_policy === 'within' && numberField('payment_deadline_hours',
            draft.booking_window_hours === null ? 'Payment deadline after booking (hours)' : 'Payment cutoff before consultation (hours)',
            { min: 1, max: 4320, hint: 'Unpaid bookings expire at the deadline.' })}
        </div>
      </section>
      <section aria-labelledby="patient-cancellation">
        <h2 id="patient-cancellation">Patient cancellation</h2>
        <div className="form-grid two-col">
          <label className="form-group">Fee type
            <select className="field-control" value={draft.cancel_fee_mode} onChange={(e) => update('cancel_fee_mode', e.target.value as Doctor['cancel_fee_mode'])}>
              <option value="percent">Percentage</option><option value="fixed">Fixed amount</option>
            </select>
          </label>
          {numberField('cancel_fee_value', draft.cancel_fee_mode === 'percent' ? 'Fee (%)' : 'Fee (BDT)',
            { max: draft.cancel_fee_mode === 'percent' ? 100 : undefined, step: 0.01, hint: 'Enter 0 to waive the fee.' })}
        </div>
      </section>
      <section aria-labelledby="doctor-profile">
        <h2 id="doctor-profile">Public profile</h2>
        <div className="form-grid two-col">
          <label className="form-group">Designation
            <input className="field-control" value={draft.designation} onChange={(e) => update('designation', e.target.value)} />
          </label>
          <label className="form-group full">Qualifications
            <textarea rows={3} className="field-control" value={draft.qualifications} onChange={(e) => update('qualifications', e.target.value)} />
          </label>
        </div>
      </section>
      {error && <p className="form-errors" role="alert">{error}</p>}
      <div className="workflow-actions">
        {dirty && <button type="button" className="button button-outline" onClick={() => { setDraft(saved); setError(''); }} disabled={saving}>Reset changes</button>}
        <button type="submit" className="button button-primary" disabled={saving || !dirty}>{saving ? 'Saving?' : 'Save changes'}</button>
      </div>
    </form>
  </>;
}
