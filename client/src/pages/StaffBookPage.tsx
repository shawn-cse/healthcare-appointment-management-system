import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { BookingRules, VisitField } from '../components/BookingFields.tsx';
import { GreenDatePicker } from '../components/DateTimePickers.tsx';
import { LoadingScreen, hospitalDate } from '../components/UI.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Doctor } from '../types/index.ts';
import DoctorsPage from './DoctorsPage.tsx';

interface SlotOption {
  id: number;
  label: string;
  visible_remaining?: number;
  next_consultation_time_12h?: string | null;
}

interface MatchedPatient {
  id: number;
  name: string;
  username?: string;
  age?: number | null;
  gender?: string;
  address?: string;
  phone_verified?: boolean;
}

export default function StaffBookPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const paramDoctor = searchParams.get('doctor') || '';
  const paramDate = searchParams.get('date') || '';
  const paramSlot = searchParams.get('slot') || '';
  const hasSlotSelection = Boolean(paramDoctor && paramSlot);

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [gatewayEnabled, setGatewayEnabled] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [slotError, setSlotError] = useState('');

  const [doctorId, setDoctorId] = useState(paramDoctor);
  const [date, setDate] = useState(() => paramDate || hospitalDate());
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotId, setSlotId] = useState(paramSlot);

  const [phone, setPhone] = useState('');
  const [matchedPatient, setMatchedPatient] = useState<MatchedPatient | null>(null);
  const [lookupChecked, setLookupChecked] = useState(false);
  const [identityVerified, setIdentityVerified] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('');
  const [address, setAddress] = useState('');
  const [visitType, setVisitType] = useState<'first' | 'followup' | 'report'>('first');
  const [source, setSource] = useState<'desk' | 'doctor' | 'phone'>('desk');
  const [paymentChoice, setPaymentChoice] = useState<'' | 'cash' | 'later' | 'online'>('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setDoctorId(paramDoctor);
    if (paramDate) setDate(paramDate);
    setSlotId(paramSlot);
  }, [paramDoctor, paramDate, paramSlot]);

  useEffect(() => {
    if (!hasSlotSelection) {
      setLoadingDocs(false);
      return;
    }
    const controller = new AbortController();
    setLoadingDocs(true);
    api
      .get<{ doctors: Doctor[]; gateway_enabled: boolean }>('/catalog/schedules?bookable=1', {
        signal: controller.signal,
      })
      .then(({ data }) => {
        setDoctors(data.doctors);
        setGatewayEnabled(data.gateway_enabled);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLoadError(getApiErrorMessage(err, 'Could not load doctors.'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDocs(false);
      });
    return () => controller.abort();
  }, [hasSlotSelection]);

  useEffect(() => {
    if (!hasSlotSelection || !doctorId || !date) {
      setSlots([]);
      setSlotsLoading(false);
      return;
    }
    const controller = new AbortController();
    setSlotsLoading(true);
    setSlotError('');
    api
      .get<{ slots: SlotOption[] }>('/slots', {
        params: { doctor: doctorId, date },
        signal: controller.signal,
      })
      .then(({ data }) => {
        setSlots(data.slots);
        const selected =
          data.slots.find((slot) => String(slot.id) === paramSlot) ??
          (data.slots.length === 1 ? data.slots[0] : undefined);
        setSlotId(selected ? String(selected.id) : '');
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setSlotError(getApiErrorMessage(err, 'Could not load consultation times.'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setSlotsLoading(false);
      });
    return () => controller.abort();
  }, [hasSlotSelection, doctorId, date, paramSlot]);

  useEffect(() => {
    const clean = phone.trim();
    if (!/^\d{10,15}$/.test(clean.replace(/[\s\-+]/g, ''))) return;
    const controller = new AbortController();
    setLookingUp(true);
    const timer = window.setTimeout(() => {
      api
        .get<{ patient: MatchedPatient | null }>('/patients/lookup', {
          params: { phone: clean },
          signal: controller.signal,
        })
        .then(({ data }) => {
          const found = data.patient;
          setMatchedPatient(found);
          setLookupChecked(true);
          if (found) {
            setIdentityVerified(true);
            setName(found.name);
            setAge(found.age != null ? String(found.age) : '');
            setGender(found.gender || '');
            setAddress(found.address || '');
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) setLookingUp(false);
        });
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [phone]);

  const selectedDoc = doctors.find((d) => String(d.id) === doctorId) || null;
  const cashAllowed = selectedDoc?.accepted_payment_methods.includes('cash') ?? false;
  const onlineAllowed =
    gatewayEnabled &&
    Boolean(selectedDoc?.accepted_payment_methods.includes('online') && identityVerified && matchedPatient);

  useEffect(() => {
    setPaymentChoice((current) => {
      if ((current === 'cash' || current === 'later') && cashAllowed) return current;
      if (current === 'online' && onlineAllowed) return current;
      return cashAllowed ? 'later' : onlineAllowed ? 'online' : '';
    });
  }, [cashAllowed, onlineAllowed]);

  // Step 1: When opened from sidebar ("Register booking"), show the Find Doctors directory
  if (!hasSlotSelection) {
    return <DoctorsPage />;
  }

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
      const combinedNotes = [
        address.trim() ? `Address: ${address.trim()}` : '',
        notes.trim(),
      ]
        .filter(Boolean)
        .join('\n');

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
          notes: combinedNotes,
        }
      );
      showToast(res.data.message || `Appointment ${res.data.appointment.reference} booked.`, 'success');
      navigate(`/appointments/${res.data.appointment.reference || res.data.appointment.id}`);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not complete reservation.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingDocs) {
    return <LoadingScreen />;
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Register Booking</h1>
          <p>Enter patient details to complete this consultation booking.</p>
        </div>
        <div className="heading-actions">
          <Link
            className="button button-outline"
            to={selectedDoc ? `/doctors/${selectedDoc.profile_slug}` : '/reception/book'}
          >
            ← Choose Another Slot
          </Link>
        </div>
      </div>

      {loadError && (
        <p role="alert" className="form-errors">
          {loadError}
        </p>
      )}

      {!selectedDoc ? (
        <div className="panel padded-panel">
          <p>Selected doctor was not found.</p>
          <Link className="button button-primary button-sm" to="/reception/book">
            Browse Doctors
          </Link>
        </div>
      ) : (
        <>
          <div
            className="panel desk-doctor-heading"
            style={{
              padding: '16px 20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div>
              <span className="dept-tag">{selectedDoc.department?.name || 'General Consultation'}</span>
              <h2 style={{ margin: '6px 0 2px', fontSize: 19 }}>{selectedDoc.full_doctor_title}</h2>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                {selectedDoc.designation}
                {selectedDoc.active_room ? ` · ${selectedDoc.active_room}` : ''}
                {selectedDoc.assigned_receptionist_name
                  ? ` · Receptionist: ${selectedDoc.assigned_receptionist_name}`
                  : ''}
              </p>
            </div>
            <Link className="button button-outline button-sm" to="/reception/book">
              Change Doctor
            </Link>
          </div>

          <form onSubmit={handleSubmit} className="panel padded-panel workflow-form">
            <section>
              <h2>Consultation Time</h2>
              <div className="form-grid two-col">
                <div className="form-group">
                  <label htmlFor="sb-date">Consultation Date</label>
                  <GreenDatePicker
                    id="sb-date"
                    value={date}
                    onChange={setDate}
                    minToday
                    required
                    placeholder="Select date"
                  />
                  {selectedDoc.assigned_days_display.length > 0 && (
                    <small>Consultation days: {selectedDoc.assigned_days_display.join(', ')}</small>
                  )}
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
                      [
                        <option key="blank" value="">
                          Select a time
                        </option>,
                        ...slots.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}{s.next_consultation_time_12h ? ` · Next ${s.next_consultation_time_12h} · ${s.visible_remaining} remaining` : ''}
                          </option>
                        )),
                      ]
                    )}
                  </select>
                </div>
              </div>

              {slotError && (
                <p className="form-errors" role="alert">
                  {slotError}
                </p>
              )}
            </section>

            <section>
              <h2>Patient Details</h2>
              <div className="form-grid two-col">
                <div className="form-group">
                  <label htmlFor="sb-phone">Patient Phone *</label>
                  <input
                    id="sb-phone"
                    type="tel"
                    className="field-control"
                    value={phone}
                    onChange={(e) => {
                      if (identityVerified) {
                        setName('');
                        setAge('');
                        setGender('');
                        setAddress('');
                      }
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
                  <label htmlFor="sb-name">Patient Name *</label>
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
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div>
                          <strong>Account found:</strong> {matchedPatient.name}
                          {matchedPatient.username ? ` (@${matchedPatient.username})` : ''} — details
                          filled and linked automatically.
                        </div>
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            cursor: 'pointer',
                            fontWeight: 700,
                          }}
                        >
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
                                setAddress(matchedPatient.address || '');
                              } else {
                                setVisitType('first');
                                setName('');
                                setAge('');
                                setGender('');
                                setAddress('');
                              }
                            }}
                          />
                          Link to patient account
                        </label>
                      </div>
                    </div>
                  </div>
                )}

                {lookupChecked && !matchedPatient && (
                  <div className="form-group full">
                    <div className="notice notice-info">
                      No account found for this phone number. Booking as a guest — it will link
                      automatically if the patient registers later with this number.
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <label htmlFor="sb-age">Patient Age *</label>
                  <input
                    id="sb-age"
                    className="field-control"
                    type="number"
                    min={0}
                    max={130}
                    required
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    placeholder="e.g. 32"
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="sb-gender">Patient Gender *</label>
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

                <div className="form-group full">
                  <label htmlFor="sb-address">Patient Address</label>
                  <input
                    id="sb-address"
                    type="text"
                    className="field-control"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="House, road, area, city..."
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="sb-source">Booking Channel</label>
                  <select
                    id="sb-source"
                    className="field-control"
                    value={source}
                    onChange={(e) => setSource(e.target.value as 'desk' | 'doctor' | 'phone')}
                  >
                    <option value="desk">Via Reception (Walk-in)</option>
                    <option value="doctor">Via Doctor</option>
                    <option value="phone">Requested Phone Call (Reception)</option>
                  </select>
                </div>
              </div>
            </section>

            <section>
              <h2>Visit &amp; Payment</h2>
              <div className="form-grid two-col">
                <VisitField
                  value={visitType}
                  onChange={setVisitType}
                  previousVisitAllowed={identityVerified}
                />

                <div className="form-group">
                  <label htmlFor="sb-payment">Payment Method</label>
                  <select
                    id="sb-payment"
                    className="field-control"
                    value={paymentChoice}
                    onChange={(e) =>
                      setPaymentChoice(e.target.value as '' | 'cash' | 'later' | 'online')
                    }
                  >
                    {!paymentChoice && <option value="">No available payment method</option>}
                    {cashAllowed && <option value="later">Pay at reception later</option>}
                    {cashAllowed && <option value="cash">Collect at reception now</option>}
                    {onlineAllowed && (
                      <option value="online">Patient pays online in the portal</option>
                    )}
                  </select>
                  {!paymentChoice && (
                    <small>
                      {gatewayEnabled
                        ? 'Link a patient account for online payment.'
                        : 'Online payment is unavailable.'}
                    </small>
                  )}
                </div>
                <BookingRules doctor={selectedDoc} visit={visitType} />
                <div className="form-group full">
                  <label htmlFor="sb-notes">Booking Notes</label>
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
              <button
                type="submit"
                className="button button-primary"
                disabled={submitting || lookingUp || slotsLoading || !slotId || !paymentChoice}
              >
                {submitting
                  ? 'Registering…'
                  : paymentChoice === 'cash'
                    ? 'Book & Record Cash'
                    : 'Create Appointment'}
              </button>
            </div>
          </form>
        </>
      )}
    </>
  );
}
