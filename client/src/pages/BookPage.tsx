import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { BookingRules, VisitField, type PaymentMethod, type VisitType } from '../components/BookingFields.tsx';
import { ReturnLink } from '../components/Navigation.tsx';
import { LoadingScreen, formatLongDate } from '../components/UI.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { AppointmentSlot, Doctor } from '../types/index.ts';

type SlotData = { slot: AppointmentSlot; doctor: Doctor; gateway_enabled: boolean; eligible_visit_types: VisitType[] };

export default function BookPage() {
  const { slotId } = useParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [data, setData] = useState<SlotData>();
  const [visit, setVisit] = useState<VisitType>('first');
  const [payment, setPayment] = useState<PaymentMethod | ''>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setData(undefined);
    setVisit('first');
    api.get<SlotData>(`/catalog/slots/${slotId}`, { signal: controller.signal }).then(({ data }) => {
      setData(data);
      setPayment(data.doctor.accepted_payment_methods.find((method) => method === 'cash' || data.gateway_enabled) || '');
    }).catch((err) => {
      if (!controller.signal.aborted) setError(getApiErrorMessage(err, 'This consultation time is currently unavailable.'));
    });
    return () => controller.abort();
  }, [slotId]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!data || !payment || saving) return;
    setError('');
    setSaving(true);
    try {
      const response = await api.post<{ appointment: { id: number; reference: string }; message: string }>('/appointments', { slot_id: data.slot.id, visit_type: visit, payment_method: payment });
      const apptId = response.data.appointment.id;
      const apptRef = response.data.appointment.reference || apptId;
      if (payment === 'online' && data.gateway_enabled) {
        try {
          const gw = await api.post<{ gateway_url: string }>(`/appointments/${apptId}/pay-online`);
          if (gw.data.gateway_url) {
            window.location.href = gw.data.gateway_url;
            return;
          }
        } catch (gwErr) {
          showToast(getApiErrorMessage(gwErr, 'Appointment reserved, but online checkout could not start yet. You can retry payment below.'), 'warning');
          navigate(`/appointments/${apptRef}`);
          return;
        }
      }
      showToast(response.data.message, 'success');
      navigate(`/appointments/${apptRef}`);
    } catch (err) { setError(getApiErrorMessage(err, 'Could not book this appointment.')); }
    finally { setSaving(false); }
  }

  return <><div className="page-heading"><h1>Book Appointment</h1>
    <ReturnLink className="button button-outline" to={data ? `/doctors/${data.doctor.profile_slug}/booking?date=${data.slot.date}` : '/doctors'}>Choose another time</ReturnLink>
  </div>
    {error && <p role="alert" className="form-errors">{error}</p>}
    {!data ? !error && <LoadingScreen /> : <form className="panel padded-panel workflow-form" onSubmit={submit}>
      <div className="form-group full"><h2>{data.doctor.full_doctor_title}</h2><p>{data.doctor.department?.name} · {formatLongDate(data.slot.date)} · {data.slot.start_time_12h}–{data.slot.end_time_12h}</p>
        {data.slot.visible_remaining !== undefined && <p>{data.slot.visible_capacity} places · {data.slot.visible_booked} booked · {data.slot.visible_remaining} remaining</p>}
        {data.slot.next_consultation_time_12h && <p>Next available time <strong>{data.slot.next_consultation_time_12h}</strong>. Your appointment slip shows the time assigned when you book.</p>}
      </div>
      <VisitField value={visit} onChange={setVisit} eligible={data.eligible_visit_types} />
      <label className="form-group">Payment method<select className="field-control" required value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod)}>
        <option value="" disabled>Select payment method</option>
        {data.doctor.accepted_payment_methods.map((method) => <option key={method} value={method} disabled={method === 'online' && !data.gateway_enabled}>
          {method === 'cash' ? 'Reception counter' : data.gateway_enabled ? 'Pay online' : 'Online (unavailable)'}
        </option>)}
      </select></label>
      <BookingRules doctor={data.doctor} visit={visit} />
      <button className="button button-primary" disabled={saving || !payment}>{saving ? 'Processing…' : payment === 'online' && data.gateway_enabled ? 'Confirm & Pay Online' : 'Confirm appointment'}</button>
    </form>}
  </>;
}
