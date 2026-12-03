import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { formatLongDate } from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Appointment } from '../types/index.ts';

interface RecipientPerson {
  id: number;
  name: string;
  username?: string;
  role: string;
  role_display?: string;
  department?: string;
}

interface PatientTarget {
  appointment_id: number;
  reference: string;
  date: string;
  time: string;
  patient_id: number | null;
  patient_name: string;
  phone: string;
  status: string;
}

interface PatientBroadcastResult {
  online_count: number;
  total_appointments: number;
  offline_recipients: Array<{ name: string; phone: string; reference: string; date: string }>;
  sms_text: string;
  sms_sent_count: number;
  message: string;
}

export default function ComplaintNewPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const isPatient = user?.role === 'patient';
  const isDoctor = user?.role === 'doctor';
  const canMessagePatients = !isPatient && (isDoctor || user?.role === 'receptionist' || user?.role === 'admin');
  const issueMode = searchParams.get('issue') === '1';
  const activeTab = canMessagePatients && searchParams.get('mode') === 'patient' ? 'patient' : 'staff';

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [category, setCategory] = useState(issueMode ? 'other_issue' : 'support');
  const [appointmentId, setAppointmentId] = useState(searchParams.get('appointment') || '');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Searchable Staff / Admin Recipients
  const [recipients, setRecipients] = useState<RecipientPerson[]>([]);
  const [recipientSearch, setRecipientSearch] = useState('');
  const [recipient, setRecipient] = useState('');

  // Patient Online + Offline SMS Broadcast
  const [patientTargets, setPatientTargets] = useState<PatientTarget[]>([]);
  const [targetDate, setTargetDate] = useState('');
  const [selectedApptIds, setSelectedApptIds] = useState<number[]>([]);
  const [patientSubject, setPatientSubject] = useState('');
  const [patientMessage, setPatientMessage] = useState('');
  const [sendingPatients, setSendingPatients] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState<PatientBroadcastResult | null>(null);

  useEffect(() => {
    if (!isPatient) {
      api
        .get<{ recipients: RecipientPerson[] }>('/complaints/recipients')
        .then(({ data }) => setRecipients(data.recipients || []))
        .catch(() => {});
    }
  }, [isPatient]);

  useEffect(() => {
    if (!canMessagePatients || activeTab !== 'patient') return;
    api
      .get<{ targets: PatientTarget[] }>('/complaints/patient-targets')
      .then(({ data }) => {
        const list = data.targets || [];
        setPatientTargets(list);
        setSelectedApptIds(list.map((t) => t.appointment_id));
      })
      .catch(() => {});
  }, [canMessagePatients, activeTab]);

  useEffect(() => {
    if (!isPatient) return;
    api
      .get<{ patient_appointments: Appointment[] }>('/complaints')
      .then((res) => setAppointments(res.data.patient_appointments || []))
      .catch(() => {});
  }, [isPatient]);

  const filteredRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    if (!q) return recipients;
    return recipients.filter((person) => {
      const hay = [person.name, person.username, person.department, person.role_display, person.role]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [recipients, recipientSearch]);

  const selectedRecipientObj = useMemo(
    () => recipients.find((p) => String(p.id) === recipient) || null,
    [recipients, recipient]
  );

  const targetDates = useMemo(
    () => [...new Set(patientTargets.map((t) => t.date))],
    [patientTargets]
  );

  const visibleTargets = useMemo(
    () => (targetDate ? patientTargets.filter((t) => t.date === targetDate) : patientTargets),
    [patientTargets, targetDate]
  );

  const handleDateFilterChange = (nextDate: string) => {
    setTargetDate(nextDate);
    const matching = nextDate ? patientTargets.filter((t) => t.date === nextDate) : patientTargets;
    setSelectedApptIds(matching.map((t) => t.appointment_id));
  };

  const toggleAppt = (id: number) => {
    setSelectedApptIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const switchTab = (mode: 'staff' | 'patient') => {
    setBroadcastResult(null);
    const next = new URLSearchParams(searchParams);
    if (mode === 'patient') next.set('mode', 'patient');
    else next.delete('mode');
    setSearchParams(next, { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPatient && !recipient) {
      showToast('Please select a recipient.', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('subject', subject.trim());
      formData.append('category', category);
      formData.append('message', message.trim());
      if (recipient) formData.append('recipient_id', recipient);
      if (isPatient && appointmentId) {
        formData.append('appointment_id', appointmentId);
      }
      if (attachment) {
        formData.append('attachment', attachment);
      }

      const res = await api.post<{ message: string }>('/complaints', formData);
      showToast(res.data.message || 'Message sent.', 'success');
      navigate('/complaints');
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to send message.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePatientBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApptIds.length) {
      showToast('Select at least one patient appointment.', 'error');
      return;
    }
    setSendingPatients(true);
    try {
      const { data } = await api.post<PatientBroadcastResult>('/complaints/patient-message', {
        appointment_ids: selectedApptIds,
        date: targetDate || undefined,
        subject: patientSubject.trim(),
        message: patientMessage.trim(),
        send_sms: true,
      });
      setBroadcastResult(data);
      showToast(data.message, 'success');
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not send patient message.'), 'error');
    } finally {
      setSendingPatients(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied to clipboard.`, 'success');
    } catch {
      showToast('Copy failed. Please select and copy manually.', 'error');
    }
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {isDoctor ? 'DOCTOR SUPPORT & MESSAGES' : 'SUPPORT & MESSAGES'}
          </p>
          <h1>
            {issueMode
              ? 'Report Issue'
              : isPatient
                ? 'Complaint & Support'
                : isDoctor
                  ? 'Doctor Support & Messages'
                  : 'New Support Request'}
          </h1>
          <p>
            {isPatient
              ? 'Support inquiries linked to an appointment go to your doctor; formal complaints and unlinked inquiries go to administration.'
              : 'Send a message to administration/staff or notify patients online and via offline SMS text.'}
          </p>
        </div>
        <div className="heading-actions">
          <Link className="button button-outline" to="/complaints">
            ← Back to {isDoctor ? 'Doctor Support' : isPatient ? 'Complaint & Support' : 'Tickets'}
          </Link>
        </div>
      </div>

      {canMessagePatients && (
        <div className="msg-mode-tabs" role="tablist" aria-label="Message type">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'staff'}
            className={`msg-mode-tab${activeTab === 'staff' ? ' is-active' : ''}`}
            onClick={() => switchTab('staff')}
          >
            <Icon id="ic-users" /> Message Staff / Administration
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'patient'}
            className={`msg-mode-tab${activeTab === 'patient' ? ' is-active' : ''}`}
            onClick={() => switchTab('patient')}
          >
            <Icon id="ic-chat" /> Message Patients (Online &amp; Offline Text)
          </button>
        </div>
      )}

      {activeTab === 'staff' ? (
        <div className="panel" style={{ padding: 24 }}>
          <form onSubmit={handleSubmit} className="form-grid" style={{ gap: '16px 20px' }}>
            {!isPatient && (
              <div className="form-group full recipient-picker">
                <label htmlFor="recipient-search">Recipient (Search by name, department, or username)</label>
                <input
                  id="recipient-search"
                  type="search"
                  className="field-control"
                  placeholder="Search staff, receptionist, or administration..."
                  value={recipientSearch}
                  onChange={(e) => setRecipientSearch(e.target.value)}
                />
                <div className="recipient-list" role="listbox" aria-label="Eligible recipients">
                  {filteredRecipients.map((person) => {
                    const isSelected = String(person.id) === recipient;
                    const deptLabel = person.role !== 'receptionist' ? person.department : '';
                    return (
                      <button
                        key={person.id}
                        type="button"
                        className={`recipient-option${isSelected ? ' is-selected' : ''}`}
                        onClick={() => setRecipient(String(person.id))}
                      >
                        <div>
                          <strong>{person.name}</strong>
                          <small>
                            {deptLabel ? `${deptLabel} · ` : ''}
                            {person.username ? `@${person.username}` : ''}
                          </small>
                        </div>
                        <span className="recipient-role-tag">
                          {person.role_display || person.role}
                        </span>
                      </button>
                    );
                  })}
                  {filteredRecipients.length === 0 && (
                    <p className="recipient-empty">No matching staff or administration found.</p>
                  )}
                </div>
                {selectedRecipientObj && (
                  <p className="recipient-selected-note">
                    Selected: <strong>{selectedRecipientObj.name}</strong>
                    {selectedRecipientObj.role !== 'receptionist' && selectedRecipientObj.department
                      ? ` · ${selectedRecipientObj.department}`
                      : ''}
                    {selectedRecipientObj.username ? ` (@${selectedRecipientObj.username})` : ''}
                  </p>
                )}
              </div>
            )}

            {isPatient && (
              <div className="form-group">
                <label htmlFor="cn-appt">Related Appointment</label>
                <select
                  id="cn-appt"
                  required={issueMode}
                  disabled={issueMode && !!appointmentId}
                  className="field-control"
                  value={appointmentId}
                  onChange={(e) => setAppointmentId(e.target.value)}
                >
                  <option value="">Not linked to an appointment</option>
                  {appointments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.reference} — {a.doctor.name} ({a.slot.date})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="form-group">
              <label htmlFor="cn-cat">Category</label>
              <select
                id="cn-cat"
                className="field-control"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {issueMode ? (
                  <>
                    <option value="cancel_appointment">Cancel Appointment</option>
                    <option value="reschedule">Adjust Date &amp; Time</option>
                    <option value="adjust_visit">Adjust Consultation Fee or Visit Type</option>
                    <option value="payment_issue">Payment Issue</option>
                    <option value="refund_request">Refund Request</option>
                    <option value="other_issue">Other Issue</option>
                  </>
                ) : !isPatient ? (
                  <>
                    <option value="support">General Support</option>
                    <option value="assistance">Assistance Request</option>
                    <option value="internal_complaint">Internal Complaint</option>
                    <option value="admin_request">Administrative Request</option>
                    <option value="technical">Technical Issue</option>
                    <option value="important_message">Important Message</option>
                  </>
                ) : (
                  <>
                    <option value="support">Support &amp; General Inquiry</option>
                    <option value="formal_complaint">Formal Complaint</option>
                  </>
                )}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="cn-subj">Subject *</label>
              <input
                id="cn-subj"
                type="text"
                maxLength={150}
                className="field-control"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of your message or request"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="cn-file">Supporting Document / Screenshot</label>
              <input
                id="cn-file"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                className="field-control"
                onChange={(e) => setAttachment(e.target.files?.[0] || null)}
              />
            </div>

            <div className="form-group full">
              <label htmlFor="cn-msg">Message *</label>
              <textarea
                id="cn-msg"
                rows={4}
                className="field-control"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write your message or support details..."
                required
              />
            </div>

            <div className="form-group full" style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <Link className="button button-outline" to="/complaints">
                Cancel
              </Link>
              <button type="submit" className="button button-primary" disabled={submitting}>
                {submitting ? 'Sending...' : 'Send Message'}
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="panel" style={{ padding: 24 }}>
          <form onSubmit={handlePatientBroadcast} className="form-grid" style={{ gap: '16px 20px' }}>
            <div className="form-group">
              <label htmlFor="pt-date-filter">Filter by Appointment Date</label>
              <select
                id="pt-date-filter"
                className="field-control"
                value={targetDate}
                onChange={(e) => handleDateFilterChange(e.target.value)}
              >
                <option value="">All Upcoming Dates ({patientTargets.length})</option>
                {targetDates.map((d) => (
                  <option key={d} value={d}>
                    {formatLongDate(d)}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>Quick Message Templates</label>
              <div className="pt-template-row">
                <button
                  type="button"
                  className="button button-small button-outline"
                  onClick={() => {
                    setPatientSubject('Appointment Cancellation Notice');
                    setPatientMessage(
                      'Your scheduled consultation has been cancelled due to an unavoidable schedule change. Please reschedule your slot or contact reception for a full refund.'
                    );
                  }}
                >
                  Appointment Cancelled
                </button>
                <button
                  type="button"
                  className="button button-small button-outline"
                  onClick={() => {
                    setPatientSubject('Chamber Schedule Update');
                    setPatientMessage(
                      'Please note there is a slight time adjustment for your upcoming consultation. Contact reception if you need to reschedule.'
                    );
                  }}
                >
                  Schedule Update
                </button>
              </div>
            </div>

            <div className="form-group full">
              <div className="pt-target-head">
                <label>Select Patients ({selectedApptIds.length} of {visibleTargets.length} selected)</label>
                <div className="pt-target-actions">
                  <button
                    type="button"
                    className="quick-clear-link"
                    onClick={() => setSelectedApptIds(visibleTargets.map((t) => t.appointment_id))}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    className="quick-clear-link"
                    onClick={() => setSelectedApptIds([])}
                  >
                    Clear
                  </button>
                </div>
              </div>
              {visibleTargets.length > 0 ? (
                <div className="pt-target-list">
                  {visibleTargets.map((t) => (
                    <label key={t.appointment_id} className="pt-target-item">
                      <input
                        type="checkbox"
                        checked={selectedApptIds.includes(t.appointment_id)}
                        onChange={() => toggleAppt(t.appointment_id)}
                      />
                      <div>
                        <strong>{t.patient_name}</strong>
                        <small>
                          {t.reference} · {t.date} {t.time}
                          {t.phone ? ` · ${t.phone}` : ''}
                        </small>
                      </div>
                      <span className="recipient-role-tag">
                        {t.patient_id ? 'Online + SMS' : 'Offline SMS'}
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="recipient-empty">No upcoming active appointments found.</p>
              )}
            </div>

            <div className="form-group full">
              <label htmlFor="pt-subj">Subject *</label>
              <input
                id="pt-subj"
                type="text"
                maxLength={150}
                className="field-control"
                value={patientSubject}
                onChange={(e) => setPatientSubject(e.target.value)}
                placeholder="e.g. Appointment Cancellation Notice"
                required
              />
            </div>

            <div className="form-group full">
              <label htmlFor="pt-msg">Message (Sent to Patient Portal &amp; Offline SMS) *</label>
              <textarea
                id="pt-msg"
                rows={4}
                className="field-control"
                value={patientMessage}
                onChange={(e) => setPatientMessage(e.target.value)}
                placeholder="Write the notice for your patients..."
                required
              />
            </div>

            <div className="form-group full" style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <Link className="button button-outline" to="/complaints">
                Cancel
              </Link>
              <button
                type="submit"
                className="button button-primary"
                disabled={sendingPatients || selectedApptIds.length === 0}
              >
                {sendingPatients ? 'Sending...' : `Send to ${selectedApptIds.length} Patient(s)`}
              </button>
            </div>
          </form>

          {broadcastResult && (
            <div className="pt-broadcast-result">
              <h3>Online &amp; Offline Text Summary</h3>
              <p>
                Delivered <strong>{broadcastResult.online_count}</strong> online portal notice(s)
                and prepared offline SMS text for{' '}
                <strong>{broadcastResult.offline_recipients.length}</strong> phone number(s).
              </p>

              <div className="pt-sms-box">
                <div className="pt-sms-box-head">
                  <strong>Offline SMS Text</strong>
                  <div className="pt-target-actions">
                    <button
                      type="button"
                      className="button button-small button-outline"
                      onClick={() => void copyText(broadcastResult.sms_text, 'SMS text')}
                    >
                      Copy SMS Text
                    </button>
                    {broadcastResult.offline_recipients.length > 0 && (
                      <button
                        type="button"
                        className="button button-small button-outline"
                        onClick={() =>
                          void copyText(
                            broadcastResult.offline_recipients.map((r) => r.phone).join(', '),
                            'Phone numbers'
                          )
                        }
                      >
                        Copy All Numbers
                      </button>
                    )}
                  </div>
                </div>
                <p className="pt-sms-preview">{broadcastResult.sms_text}</p>
              </div>

              {broadcastResult.offline_recipients.length > 0 && (
                <ul className="pt-offline-phones">
                  {broadcastResult.offline_recipients.map((r) => (
                    <li key={`${r.phone}-${r.reference}`}>
                      <span>
                        <strong>{r.name}</strong> ({r.reference}) — {r.phone}
                      </span>
                      <a
                        className="button button-small button-outline"
                        href={`sms:${r.phone}?body=${encodeURIComponent(broadcastResult.sms_text)}`}
                      >
                        Open SMS
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
