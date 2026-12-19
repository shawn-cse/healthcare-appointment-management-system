import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { AttachmentLink } from '../components/AttachmentLink.tsx';
import { ManagementTable } from '../components/ManagementTable.tsx';
import { LoadingScreen, StatusPill, formatDateTime } from '../components/UI.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { Complaint } from '../types/index.ts';

export default function ComplaintsPage() {
  const { user } = useAuth();
  const [tickets, setTickets] = useState<Complaint[]>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [direction, setDirection] = useState('');
  useEffect(() => {
    api
      .get<{ complaints: Complaint[] }>('/complaints')
      .then(({ data }) => setTickets(data.complaints))
      .catch((err) => setError(getApiErrorMessage(err, 'Could not load complaints.')));
  }, []);

  const isStaff = user?.role === 'doctor' || user?.role === 'receptionist';

  const filteredTickets =
    !tickets || user?.role === 'patient'
      ? tickets || []
      : tickets.filter((item) => {
          if (status && item.status !== status) return false;
          if (category && item.category !== category) return false;
          if (direction === 'received' && item.recipient_id !== user?.id) return false;
          if (direction === 'sent' && item.patient?.id !== user?.id) return false;
          return true;
        });

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Complaint &amp; Support</h1>
          <p>Ask for support or submit a formal complaint.</p>
        </div>
        {user?.role === 'patient' && (
          <div className="heading-actions">
            <Link to="/complaints/new" className="button button-primary">
              New Request
            </Link>
          </div>
        )}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !tickets ? (
        <LoadingScreen />
      ) : (
        <ManagementTable
          rows={filteredTickets}
          rowKey={(item) => item.id}
          dateColumn={isStaff ? 5 : 4}
          showSortSelect={user?.role !== 'patient'}
          paginate={user?.role !== 'patient'}
          filters={
            user?.role === 'patient' ? undefined : (
              <>
                <select
                  className="field-control"
                  aria-label="Direction"
                  value={direction}
                  onChange={(e) => setDirection(e.target.value)}
                >
                  <option value="">All (Sent &amp; Received)</option>
                  <option value="received">Received (Inbox)</option>
                  <option value="sent">Sent</option>
                </select>
                <select
                  className="field-control"
                  aria-label="Status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">All statuses</option>
                  {[...new Map(tickets.map((item) => [item.status, item.status_display]))].map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    )
                  )}
                </select>
                <select
                  className="field-control"
                  aria-label="Category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">All categories</option>
                  {[...new Map(tickets.map((item) => [item.category, item.category_display]))].map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    )
                  )}
                </select>
              </>
            )
          }
          columns={[
            {
              heading: 'ID',
              value: (item) => item.display_code,
              cell: (item) => <Link to={`/complaints/${item.id}`}>{item.display_code}</Link>,
            },
            ...(isStaff
              ? [
                  {
                    heading: 'From / To',
                    value: (item: Complaint) =>
                      item.recipient_id === user?.id
                        ? `From ${item.patient?.name || ''}`
                        : `To ${item.recipient_name || 'Administration'}`,
                    cell: (item: Complaint) => {
                      const isReceived = item.recipient_id === user?.id;
                      return isReceived ? (
                        <span>
                          <small className="muted">From: </small>
                          <strong>{item.patient?.name}</strong>
                        </span>
                      ) : (
                        <span>
                          <small className="muted">To: </small>
                          <strong>{item.recipient_name || 'Administration'}</strong>
                        </span>
                      );
                    },
                  },
                ]
              : []),
            {
              heading: 'Appointment ID',
              value: (item) => item.appointment?.reference || '',
              cell: (item) =>
                item.appointment ? (
                  <Link to={`/appointments/${item.appointment.reference}`}>
                    {item.appointment.reference}
                  </Link>
                ) : (
                  '—'
                ),
            },
            { heading: 'Subject', value: (item) => item.subject },
            { heading: 'Category', value: (item) => item.category_display },
            {
              heading: 'Date',
              value: (item) => item.created_at,
              cell: (item) => formatDateTime(item.created_at),
            },
            {
              heading: 'Status',
              value: (item) => item.status_display,
              cell: (item) => <StatusPill status={item.status} label={item.status_display} />,
            },
          ]}
        />
      )}
    </>
  );
}

export function ComplaintDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [ticket, setTicket] = useState<Complaint>();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  useEffect(() => {
    api
      .get<{ complaint: Complaint }>(`/complaints/${id}`)
      .then(({ data }) => setTicket(data.complaint))
      .catch((err) => setError(getApiErrorMessage(err, 'Could not load the complaint.')));
  }, [id]);
  async function reply(event: React.FormEvent) {
    event.preventDefault();
    if (!ticket) return;
    setSaving(true);
    try {
      const { data } = await api.post<{ complaint: Complaint }>(`/complaints/${ticket.id}/reply`, {
        message: draft,
      });
      setTicket(data.complaint);
      setDraft('');
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not send the reply.'));
    } finally {
      setSaving(false);
    }
  }
  const canReply =
    user?.role === 'patient' ||
    user?.role === 'admin' ||
    user?.role === 'doctor' ||
    user?.role === 'receptionist' ||
    !ticket?.appointment;

  const canUpdateStatus =
    Boolean(ticket) &&
    (user?.role === 'admin' ||
      ((user?.role === 'doctor' || user?.role === 'receptionist') &&
        ticket?.recipient_id === user?.id));

  async function updateStatus(nextStatus: 'submitted' | 'reviewing' | 'resolved') {
    if (!ticket) return;
    setStatusSaving(true);
    try {
      const { data } = await api.put<{ complaint: Complaint }>(`/complaints/${ticket.id}`, {
        status: nextStatus,
      });
      setTicket(data.complaint);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not update status.'));
    } finally {
      setStatusSaving(false);
    }
  }

  return (
    <>
      <div className="page-heading">
        <h1>{ticket?.subject || 'Message & Support Details'}</h1>
        <Link to="/complaints" className="button button-outline">
          Back to support
        </Link>
      </div>
      {error && <p role="alert">{error}</p>}
      {!ticket ? (
        !error && <LoadingScreen />
      ) : (
        <section className="panel padded-panel">
          <p>
            {ticket.display_code} · {ticket.category_display} · {formatDateTime(ticket.created_at)}{' '}
            <StatusPill status={ticket.status} label={ticket.status_display} />
          </p>
          {canUpdateStatus && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <label htmlFor="cd-status" style={{ fontSize: 13, fontWeight: 700 }}>
                Status:
              </label>
              <select
                id="cd-status"
                className="field-control"
                style={{ maxWidth: 200 }}
                disabled={statusSaving}
                value={
                  ticket.status === 'submitted' || ticket.status === 'reviewing'
                    ? ticket.status
                    : 'resolved'
                }
                onChange={(e) =>
                  void updateStatus(e.target.value as 'submitted' | 'reviewing' | 'resolved')
                }
              >
                <option value="submitted">Submitted</option>
                <option value="reviewing">Under Review</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
          )}
          {ticket.patient && (
            <p className="muted" style={{ marginTop: -8 }}>
              From: <strong>{ticket.patient.name}</strong>
              {ticket.recipient_name ? (
                <>
                  {' '}
                  · To: <strong>{ticket.recipient_name}</strong>
                </>
              ) : null}
            </p>
          )}
          {ticket.appointment && user?.is_active && (
            <p>
              Appointment{' '}
              <Link to={`/appointments/${ticket.appointment.reference}`}>
                {ticket.appointment.reference}
              </Link>
            </p>
          )}
          <p className="preserve-lines">{ticket.message}</p>
          {ticket.attachment && (
            <AttachmentLink
              path={ticket.attachment}
              filename={ticket.attachment_name || 'Original attachment'}
            />
          )}
          {ticket.admin_attachment && (
            <AttachmentLink
              path={ticket.admin_attachment}
              filename={ticket.admin_attachment_name || 'Response attachment'}
            />
          )}
          <h2>Conversation</h2>
          {!ticket.messages.some((message) => message.message === ticket.response) &&
            ticket.response && <p className="preserve-lines">{ticket.response}</p>}
          {ticket.messages.map((message) => (
            <article key={message.id}>
              <strong>{message.author_name}</strong>{' '}
              <small>{formatDateTime(message.created_at)}</small>
              <p className="preserve-lines">{message.message}</p>
            </article>
          ))}
          {canReply && (
            <form onSubmit={reply} className="form-grid">
              <label className="form-group">
                Reply
                <textarea
                  className="field-control"
                  required
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
              </label>
              <button className="button button-primary" disabled={saving || !draft.trim()}>
                Send reply
              </button>
            </form>
          )}
        </section>
      )}
    </>
  );
}
