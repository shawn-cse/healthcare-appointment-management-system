import { useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { formatLongDate } from '../components/UI.tsx';
import { useToast } from '../context/ToastContext.tsx';

interface TargetAppt {
  appointment_id: number;
  reference: string;
  date: string;
  time: string;
  patient_id: number | null;
  patient_name: string;
  phone: string;
  status: string;
}

interface SmsRecipient {
  phone: string;
  name: string;
  appointment_id?: number;
  source: string;
}

interface BulkSmsResult {
  total: number;
  sent: number;
  failed: number;
  success_rate: number;
  online_count: number;
  results: Array<{ phone: string; name: string; status: 'sent' | 'failed' }>;
  message: string;
}

export default function BulkSmsPage() {
  const { showToast } = useToast();

  const [targets, setTargets] = useState<TargetAppt[]>([]);
  const [includeCancelled, setIncludeCancelled] = useState(true);
  const [dateFilter, setDateFilter] = useState('');
  const [selectedAppts, setSelectedAppts] = useState<number[]>([]);

  const [manualInput, setManualInput] = useState('');
  const [csvRecipients, setCsvRecipients] = useState<SmsRecipient[]>([]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sendOnline, setSendOnline] = useState(true);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<BulkSmsResult | null>(null);

  useEffect(() => {
    api
      .get<{ targets: TargetAppt[] }>(
        `/complaints/patient-targets?include_cancelled=${includeCancelled ? '1' : '0'}`
      )
      .then(({ data }) => {
        setTargets(data.targets || []);
      })
      .catch(() => {});
  }, [includeCancelled]);

  const dates = useMemo(() => [...new Set(targets.map((t) => t.date))], [targets]);
  const visibleTargets = useMemo(
    () => (dateFilter ? targets.filter((t) => t.date === dateFilter) : targets),
    [targets, dateFilter]
  );

  const manualRecipients = useMemo<SmsRecipient[]>(() => {
    const tokens = manualInput
      .split(/[\n,;]+/)
      .map((t) => t.trim())
      .filter((t) => /^\+?\d{10,15}$/.test(t.replace(/[\s\-()]/g, '')));
    return tokens.map((phone) => ({ phone, name: 'Recipient', source: 'Manual' }));
  }, [manualInput]);

  const appointmentRecipients = useMemo<SmsRecipient[]>(() => {
    return targets
      .filter((t) => selectedAppts.includes(t.appointment_id) && t.phone)
      .map((t) => ({
        phone: t.phone,
        name: t.patient_name,
        appointment_id: t.appointment_id,
        source: `${t.reference} (${t.status})`,
      }));
  }, [targets, selectedAppts]);

  const combinedRecipients = useMemo(() => {
    const seen = new Set<string>();
    const list: SmsRecipient[] = [];
    for (const item of [...appointmentRecipients, ...csvRecipients, ...manualRecipients]) {
      const key = item.phone.replace(/[\s\-()]/g, '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push(item);
    }
    return list;
  }, [appointmentRecipients, csvRecipients, manualRecipients]);

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed: SmsRecipient[] = [];
    for (const line of lines) {
      const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
      const phoneCol = cols.find((c) => /^\+?\d{10,15}$/.test(c.replace(/[\s\-()]/g, '')));
      if (!phoneCol) continue;
      const nameCol = cols.find((c) => c !== phoneCol && /[a-zA-Z]/.test(c)) || 'Patient';
      parsed.push({ phone: phoneCol, name: nameCol, source: 'CSV Import' });
    }
    setCsvRecipients(parsed);
    showToast(`Loaded ${parsed.length} valid phone number(s) from CSV.`, 'success');
    e.target.value = '';
  };

  const exportRecipientsCsv = () => {
    if (!combinedRecipients.length) {
      showToast('Select or add recipients first to export.', 'warning');
      return;
    }
    const rows = [
      ['Name', 'Phone', 'Source'],
      ...combinedRecipients.map((r) => [r.name, r.phone, r.source]),
    ];
    const csv = rows
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'green-hospital-sms-recipients.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const toggleAppt = (id: number) => {
    setSelectedAppts((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!combinedRecipients.length) {
      showToast('Select appointments, import a CSV, or enter phone numbers.', 'warning');
      return;
    }
    setSending(true);
    try {
      const { data } = await api.post<BulkSmsResult>('/complaints/bulk-sms', {
        recipients: combinedRecipients.map((r) => ({
          phone: r.phone,
          name: r.name,
          appointment_id: r.appointment_id,
        })),
        subject: subject.trim(),
        message: message.trim(),
        send_online: sendOnline,
      });
      setResult(data);
      showToast(data.message, 'success');
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to send bulk SMS.'), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bulk-sms-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">PATIENT COMMUNICATIONS</p>
          <h1>Bulk SMS</h1>
          <p>
            Send SMS and portal notices to patients from appointments, CSV files, or manual phone
            numbers.
          </p>
        </div>
        <div className="heading-actions">
          <button
            type="button"
            className="button button-outline button-sm"
            onClick={exportRecipientsCsv}
            disabled={combinedRecipients.length === 0}
          >
            <Icon id="ic-download" /> Export Recipients CSV
          </button>
        </div>
      </div>

      <div className="pd-grid">
        {/* Left: Recipient Sources */}
        <section className="panel pd-panel">
          <div className="panel-header">
            <div>
              <h2>1. Select Recipients ({combinedRecipients.length} ready)</h2>
              <p>Choose from appointments, import a CSV file, or type phone numbers</p>
            </div>
          </div>

          <div className="form-grid" style={{ gap: 16 }}>
            <div className="form-group">
              <label htmlFor="bsms-csv">Import CSV File (Phone &amp; Name columns)</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  id="bsms-csv"
                  type="file"
                  accept=".csv,text/csv"
                  className="field-control"
                  onChange={handleCsvUpload}
                />
                {csvRecipients.length > 0 && (
                  <button
                    type="button"
                    className="quick-clear-link"
                    onClick={() => setCsvRecipients([])}
                  >
                    Clear CSV ({csvRecipients.length})
                  </button>
                )}
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="bsms-manual">Add Phone Numbers Manually</label>
              <textarea
                id="bsms-manual"
                rows={2}
                className="field-control"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Enter numbers separated by comma or new line (e.g. 01711000001, 01811000002)"
              />
            </div>

            <div className="form-group">
              <div className="pt-target-head">
                <label htmlFor="bsms-date">From Appointments</label>
                <div className="pt-target-actions">
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                    <input
                      type="checkbox"
                      checked={includeCancelled}
                      onChange={(e) => setIncludeCancelled(e.target.checked)}
                    />
                    Include cancelled
                  </label>
                  <button
                    type="button"
                    className="quick-clear-link"
                    onClick={() => setSelectedAppts(visibleTargets.map((t) => t.appointment_id))}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    className="quick-clear-link"
                    onClick={() => setSelectedAppts([])}
                  >
                    Clear
                  </button>
                </div>
              </div>

              <select
                id="bsms-date"
                className="field-control"
                style={{ marginBottom: 8 }}
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
              >
                <option value="">All Upcoming Dates ({targets.length})</option>
                {dates.map((d) => (
                  <option key={d} value={d}>
                    {formatLongDate(d)}
                  </option>
                ))}
              </select>

              {visibleTargets.length > 0 ? (
                <div className="pt-target-list">
                  {visibleTargets.map((t) => (
                    <label key={t.appointment_id} className="pt-target-item">
                      <input
                        type="checkbox"
                        checked={selectedAppts.includes(t.appointment_id)}
                        onChange={() => toggleAppt(t.appointment_id)}
                      />
                      <div>
                        <strong>{t.patient_name}</strong>
                        <small>
                          {t.reference} · {t.date} {t.time} · {t.phone || 'No phone'}
                        </small>
                      </div>
                      <span className="recipient-role-tag">{t.status}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="recipient-empty">No appointments found.</p>
              )}
            </div>
          </div>
        </section>

        {/* Right: Compose & Send + Success Rate */}
        <div className="pd-side">
          <section className="panel pd-panel">
            <div className="panel-header">
              <div>
                <h2>2. Compose &amp; Send SMS</h2>
                <p>Use a quick template or write a custom message</p>
              </div>
            </div>

            <form onSubmit={handleSend} className="form-grid" style={{ gap: 14 }}>
              <div className="pt-template-row">
                <button
                  type="button"
                  className="button button-small button-outline"
                  onClick={() => {
                    setSubject('Appointment Cancellation Notice');
                    setMessage(
                      'Your scheduled appointment has been cancelled. Please reschedule online or contact reception for assistance.'
                    );
                  }}
                >
                  Cancellation Notice
                </button>
                <button
                  type="button"
                  className="button button-small button-outline"
                  onClick={() => {
                    setSubject('Schedule Update');
                    setMessage(
                      'Your consultation time has been adjusted. Please check your appointment details or call our helpline.'
                    );
                  }}
                >
                  Schedule Update
                </button>
                <button
                  type="button"
                  className="button button-small button-outline"
                  onClick={() => {
                    setSubject('Appointment Reminder');
                    setMessage(
                      'Reminder: You have an upcoming consultation at Green Hospital. Please arrive 15 minutes before your slot.'
                    );
                  }}
                >
                  Reminder
                </button>
              </div>

              <div className="form-group">
                <label htmlFor="bsms-subj">Subject (Optional)</label>
                <input
                  id="bsms-subj"
                  type="text"
                  maxLength={150}
                  className="field-control"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Appointment Cancellation Notice"
                />
              </div>

              <div className="form-group">
                <label htmlFor="bsms-msg">SMS Message *</label>
                <textarea
                  id="bsms-msg"
                  rows={4}
                  className="field-control"
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write the SMS message to send..."
                />
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={sendOnline}
                  onChange={(e) => setSendOnline(e.target.checked)}
                />
                Also send online portal notice to matched patient accounts
              </label>

              <button
                type="submit"
                className="button button-primary"
                disabled={sending || combinedRecipients.length === 0}
              >
                {sending
                  ? 'Sending Bulk SMS…'
                  : `Send Bulk SMS to ${combinedRecipients.length} Recipient(s)`}
              </button>
            </form>
          </section>

          {result && (
            <section className="panel pd-panel" aria-live="polite">
              <div className="panel-header">
                <div>
                  <h2>Delivery Result</h2>
                  <p>Bulk SMS dispatch summary</p>
                </div>
              </div>

              <div className="reports-kpi-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                <div className="metric-card">
                  <span>Success Rate</span>
                  <strong>{result.success_rate}%</strong>
                </div>
                <div className="metric-card">
                  <span>SMS Sent</span>
                  <strong>
                    {result.sent}/{result.total}
                  </strong>
                </div>
                <div className="metric-card">
                  <span>Online Notices</span>
                  <strong>{result.online_count}</strong>
                </div>
              </div>

              <div className="excel-table-wrap" style={{ marginTop: 12, maxHeight: 220 }}>
                <table className="excel-grid-table">
                  <thead>
                    <tr>
                      <th>Recipient</th>
                      <th>Phone</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.results.map((r) => (
                      <tr key={r.phone}>
                        <td>{r.name}</td>
                        <td>{r.phone}</td>
                        <td>
                          <span
                            className={`status ${
                              r.status === 'sent' ? 'status-confirmed' : 'status-cancelled'
                            }`}
                          >
                            {r.status === 'sent' ? 'Sent' : 'Failed'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
