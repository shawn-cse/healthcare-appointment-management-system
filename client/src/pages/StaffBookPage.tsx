import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { BookingRules, VisitField } from '../components/BookingFields.tsx';
import { GreenDatePicker } from '../components/DateTimePickers.tsx';
import { LoadingScreen, hospitalDate } from '../components/UI.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Department, Doctor } from '../types/index.ts';

interface SlotOption {
  id: number;
  label: string;
  remaining: number;
  capacity: number;
}

interface MatchedPatient {
  id: number;
  name: string;
  username?: string;
  age?: number | null;
  gender?: string;
  phone_verified?: boolean;
}

export default function StaffBookPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [doctorSearch, setDoctorSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [gatewayEnabled, setGatewayEnabled] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [slotError, setSlotError] = useState('');

  const [doctorId, setDoctorId] = useState(searchParams.get('doctor') || '');
  const [date, setDate] = useState(() => searchParams.get('date') || hospitalDate());
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotId, setSlotId] = useState('');
  const requestedSlot = doctorId === searchParams.get('doctor') && date === searchParams.get('date')
    ? searchParams.get('slot') : null;

  const [phone, setPhone] = useState('');
  const [matchedPatient, setMatchedPatient] = useState<MatchedPatient | null>(null);
  const [lookupChecked, setLookupChecked] = useState(false);
  const [identityVerified, setIdentityVerified] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('');
  const [visitType, setVisitType] = useState<'first' | 'followup' | 'report'>('first');
  const [source, setSource] = useState<'desk' | 'phone' | 'web'>('desk');
  const [paymentChoice, setPaymentChoice] = useState<'' | 'cash' | 'later' | 'online'>('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api.get<{ doctors: Doctor[]; gateway_enabled: boolean }>('/catalog/schedules?bookable=1', { signal: controller.signal })
      .then(({ data }) => { setDoctors(data.doctors); setGatewayEnabled(data.gateway_enabled); })
      .catch((err) => { if (!controller.signal.aborted) setLoadError(getApiErrorMessage(err, 'Could not load doctors.')); })
      .finally(() => { if (!controller.signal.aborted) setLoadingDocs(false); });
    return () => controller.abort();
  }, []);

  const departments = useMemo(() => {
    const map = new Map<number, Department>();
    for (const d of doctors) {
      if (d.department) map.set(d.department.id, d.department);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [doctors]);

  const filteredDoctors = useMemo(() => {
    const terms = doctorSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return doctors.filter((doctor) => {
      const keywords = `${doctor.full_doctor_title} ${doctor.department?.name || ''} ${doctor.active_room}`.toLowerCase();
      return (!department || String(doctor.department_id) === department) && terms.every((term) => keywords.includes(term));
    });
  }, [doctors, doctorSearch, department]);

  useEffect(() => {
    setSlots([]);
    setSlotId('');
    setSlotError('');
    if (!doctorId || !date) { setSlotsLoading(false); return; }
    const controller = new AbortController();
    setSlotsLoading(true);
    api.get<{ slots: SlotOption[] }>('/slots', { params: { doctor: doctorId, date }, signal: controller.signal })
      .then(({ data }) => {
        setSlots(data.slots);
        const selected = data.slots.find((slot) => String(slot.id) === requestedSlot)
          ?? (data.slots.length === 1 ? data.slots[0] : undefined);
        setSlotId(selected ? String(selected.id) : '');
      })
      .catch((err) => {
        if (!controller.signal.aborted) setSlotError(getApiErrorMessage(err, 'Could not load consultation times.'));
      })
      .finally(() => { if (!controller.signal.aborted) setSlotsLoading(false); });
    return () => controller.abort();
  }, [doctorId, date, requestedSlot]);

  useEffect(() => {
    const clean = phone.trim();
    if (!/^\d{10,15}$/.test(clean.replace(/[\s\-+]/g, ''))) return;
    const controller = new AbortController();
    setLookingUp(true);
    const timer = window.setTimeout(() => {
      api.get<{ patient: MatchedPatient | null }>('/patients/lookup', { params: { phone: clean }, signal: controller.signal })
        .then(({ data }) => setMatchedPatient(data.patient))
        .then(() => setLookupChecked(true))
        .catch(() => undefined)
        .finally(() => { if (!controller.signal.aborted) setLookingUp(false); });
    }, 260);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [phone]);

  const selectedDoc = doctors.find((d) => String(d.id) === doctorId) || null;
  const cashAllowed = selectedDoc?.accepted_payment_methods.includes('cash') ?? false;
  const onlineAllowed = gatewayEnabled && Boolean(selectedDoc?.accepted_payment_methods.includes('online') && identityVerified && matchedPatient);
  useEffect(() => {
    setPaymentChoice((current) => {
      if ((current === 'cash' || current === 'later') && cashAllowed) return current;
      if (current === 'online' && onlineAllowed) return current;
      return cashAllowed ? 'later' : onlineAllowed ? 'online' : '';
    });
  }, [cashAllowed, onlineAllowed]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || lookingUp || !paymentChoice || slotsLoading) return;
    if (!slotId) {
      showToast('Please select an open consultation slot.', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const linkPatientId = matchedPatient && identityVerified ? matchedPatient.id : undefined;
      const res = await api.post<{ appointment: { id: number; reference: string }; message: string }>(
        '/appointments',
        {
          slot_id: Number(slotId),
          patient_id: linkPatientId,
          identity_verified: linkPatientId ? true : undefined,
          name: name.trim(),
          phone: phone.trim(),
          age: Number(age),
          gender,
          payment_method: paymentChoice === 'online' ? 'online' : 'cash',
          visit_type: visitType,
          source,
          payment_choice: paymentChoice,
          notes: notes.trim(),
        }
      );
      showToast(res.data.message || `Appointment ${res.data.appointment.reference} booked.`, 'success');
      navigate(`/appointments/${res.data.appointment.id}`);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not complete reservation.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingDocs) {
    return (
      <>
        <LoadingScreen />
      </>
    );
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Register booking</h1><p>Book a consultation for a patient at the front desk or by phone.</p>
        </div>
        <div className="heading-actions">
          <Link className="button button-outline" to="/appointments">
            View appointments
          </Link>
        </div>
      </div>

      {loadError && <p role="alert" className="form-errors">{loadError}</p>}
      {!selectedDoc ? (
        <section className="panel padded-panel workflow-form">
          <div className="form-grid two-col">
            <label className="form-group">Search doctors
              <input className="field-control" type="search" value={doctorSearch} placeholder="Name, department, or room"
                onChange={(e) => setDoctorSearch(e.target.value)} />
            </label>
            <label className="form-group">Department
              <select className="field-control" value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">All departments</option>
                {departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <div className="form-group full">
              <label htmlFor="sb-doctor">Doctor</label>
              <select id="sb-doctor" className="field-control" value="" disabled={!filteredDoctors.length} onChange={(e) => setDoctorId(e.target.value)}>
                <option value="">{filteredDoctors.length ? 'Select a doctor' : 'No doctors match'}</option>
                {filteredDoctors.map((doctor) => <option key={doctor.id} value={doctor.id}>
                  {doctor.full_doctor_title}{doctor.department ? ` ? ${doctor.department.name}` : ''}
                </option>)}
              </select>
            </div>
          </div>
        </section>
      ) : (
        <>
          <div className="panel desk-doctor-heading" style={{ padding: '16px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <span className="dept-tag">{selectedDoc.department?.name || 'General Consultation'}</span>
              <h2 style={{ margin: '6px 0 2px', fontSize: 19 }}>{selectedDoc.full_doctor_title}</h2>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                {selectedDoc.designation}
                {selectedDoc.active_room ? ` · ${selectedDoc.active_room}` : ''}
                {selectedDoc.assigned_receptionist_name ? ` · Receptionist: ${selectedDoc.assigned_receptionist_name}` : ''}
              </p>
            </div>
            <button type="button" className="button button-outline button-sm" onClick={() => setDoctorId('')}>
              Change Doctor
            </button>
          </div>

          <form onSubmit={handleSubmit} className="panel padded-panel workflow-form">
            <section>
              <h2>Consultation time</h2>
              <div className="form-grid two-col">
                <div className="form-group">
                  <label htmlFor="sb-date">Consultation Date</label>
                  <GreenDatePicker
                    id="sb-date"
                    value={date}
                    onChange={setDate}
                    minToday
                    required
                    placeholder="Select date?"
                  />
                  {selectedDoc.assigned_days_display.length > 0 && <small>Consultation days: {selectedDoc.assigned_days_display.join(', ')}</small>}
                </div>

                <div className="form-group">
                  <label htmlFor="sb-slot">Available Time Slot</label>
                  <select
                    id="sb-slot"
                    className="field-control"
                    value={slotId}
                    onChange={(e) => setSlotId(e.target.value)}
                    disabled={slotsLoading || slots.length === 0}
                    required
                  >
                    {slotsLoading ? (
                      <option value="">Checking slots...</option>
                    ) : slots.length === 0 ? (
                      <option value="">No open slots on this date</option>
                    ) : (
                      [<option key="blank" value="">Select a time</option>, ...slots.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label} ({s.remaining}/{s.capacity} left)
                        </option>
                      ))]
                    )}
                  </select>
                </div>
              </div>

              {slotError && <p className="form-errors" role="alert">{slotError}</p>}
            </section>
            <section>
              <h2>Patient details</h2>
              <div className="form-grid two-col">
                <div className="form-group">
                  <label htmlFor="sb-phone">Patient phone *</label>
                  <input
                    id="sb-phone"
                    type="tel"
                    className="field-control"
                    value={phone}
                    onChange={(e) => {
                      if (identityVerified) { setName(''); setAge(''); setGender(''); }
                      setMatchedPatient(null);
                      setLookupChecked(false);
                      setLookingUp(false);
                      setIdentityVerified(false);
                      setVisitType('first');
                      setPhone(e.target.value);
                    }}
                    placeholder="01XXXXXXXXX"
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="sb-name">Patient name *</label>
                  <input
                    id="sb-name"
                    type="text"
                    className="field-control"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full legal name"
                    required
                  />
                </div>

                {matchedPatient && (
                  <div className="form-group full">
                    <div className="notice notice-success">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                        <div>
                          <strong>Account found:</strong> {matchedPatient.name}
                          {matchedPatient.username ? ` (@${matchedPatient.username})` : ''} — details auto-filled.
                        </div>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 700 }}>
                          <input
                            type="checkbox"
                            checked={identityVerified}
                            onChange={(e) => {
                              const selected = e.target.checked;
                              setIdentityVerified(selected);
                              if (selected) {
                                setName(matchedPatient.name);
                                setAge(matchedPatient.age != null ? String(matchedPatient.age) : '');
                                setGender(matchedPatient.gender || '');
                              } else {
                                setVisitType('first');
                                setName('');
                                setAge('');
                                setGender('');
                              }
                            }}
                          />
                          Identity verified. Link this booking.
                        </label>
                      </div>
                    </div>
                  </div>
                )}

                {lookupChecked && !matchedPatient && (
                  <div className="form-group full">
                    <div className="notice notice-info">
                      No account matched this phone number. Continue with a guest booking.
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <label htmlFor="sb-age">Age *</label>
                  <input
                    id="sb-age"
                    className="field-control"
                    type="number"
                    min={0}
                    max={130}
                    required
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="sb-gender">Gender *</label>
                  <select
                    id="sb-gender"
                    className="field-control"
                    required
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                  >
                    <option value="">Select gender</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="sb-source">Booking Channel</label>
                  <select
                    id="sb-source"
                    className="field-control"
                    value={source}
                    onChange={(e) => setSource(e.target.value as 'desk' | 'phone' | 'web')}
                  >
                    <option value="desk">Reception Desk (Walk-in)</option>
                    <option value="phone">Telephone Request</option>
                    <option value="web">Assisted Portal</option>
                  </select>
                </div>

              </div>
            </section>
            <section>
              <h2>Visit &amp; payment</h2>
              <div className="form-grid two-col">
                <VisitField value={visitType} onChange={setVisitType} previousVisitAllowed={identityVerified} />

                <div className="form-group">
                  <label htmlFor="sb-payment">Payment method</label>
                  <select
                    id="sb-payment"
                    className="field-control"
                    value={paymentChoice}
                    onChange={(e) => setPaymentChoice(e.target.value as '' | 'cash' | 'later' | 'online')}
                  >
                    {!paymentChoice && <option value="">No available payment method</option>}
                    {cashAllowed && (
                      <option value="later">Pay at reception later</option>
                    )}
                    {cashAllowed && (
                      <option value="cash">Collect at reception now</option>
                    )}
                    {onlineAllowed && (
                      <option value="online">Patient pays online in the portal</option>
                    )}
                  </select>
                  {!paymentChoice && <small>{gatewayEnabled ? 'Verify and link a patient account for online payment.' : 'Online payment is unavailable at this installation.'}</small>}
                </div>
                <BookingRules doctor={selectedDoc} visit={visitType} />
                <div className="form-group full">
                  <label htmlFor="sb-notes">Booking notes</label>
                  <textarea
                    id="sb-notes"
                    rows={3}
                    className="field-control"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Reason for consultation, referral notes, or special instructions..."
                  />
                </div>
              </div>
            </section>
            <div className="workflow-actions">
              <button type="submit" className="button button-primary" disabled={submitting || lookingUp || slotsLoading || !slotId || !paymentChoice}>
                {submitting ? 'Registering?' : paymentChoice === 'cash' ? 'Book & record cash' : 'Create appointment'}
              </button>
            </div>
          </form>
        </>
      )}
    </>
  );
}
