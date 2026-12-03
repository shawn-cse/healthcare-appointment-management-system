import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { GreenDatePicker } from '../components/DateTimePickers.tsx';
import { Icon } from '../components/Icons.tsx';
import { SortableColumn } from '../components/ManagementTable.tsx';
import { LoadingScreen } from '../components/UI.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { User } from '../types/index.ts';

interface PatientRow extends User {
  appointments_count: number;
}

interface PatientsListResponse {
  patients: PatientRow[];
  counts: { all: number; active: number; inactive: number };
}

function calculateAgeFromDob(dobStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dobStr || '').trim());
  if (!match) return '';
  const birthYear = Number(match[1]);
  const birthMonth = Number(match[2]) - 1;
  const birthDay = Number(match[3]);
  const today = new Date();
  let age = today.getFullYear() - birthYear;
  const m = today.getMonth() - birthMonth;
  if (m < 0 || (m === 0 && today.getDate() < birthDay)) {
    age -= 1;
  }
  return age >= 0 ? `${age} years` : '';
}

export default function PatientsPage() {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = searchParams.get('status') || '';
  const q = searchParams.get('q') || '';
  const sort = searchParams.get('sort') || 'name.asc';

  const [searchInput, setSearchInput] = useState(q);
  const [data, setData] = useState<PatientsListResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Create / Edit Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [nid, setNid] = useState('');
  const [address, setAddress] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [loginAllowed, setLoginAllowed] = useState(true);
  const [password, setPassword] = useState('');

  const [usernameCheck, setUsernameCheck] = useState<{ valid: boolean; message: string } | null>(null);
  const [emailCheck, setEmailCheck] = useState<{ valid: boolean; message: string } | null>(null);
  const [phoneCheck, setPhoneCheck] = useState<{ valid: boolean; message: string } | null>(null);

  const loadPatients = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    if (q) params.set('q', q);
    if (sort) params.set('sort', sort);

    api
      .get<PatientsListResponse>(`/patients?${params.toString()}`)
      .then((res) => setData(res.data))
      .catch((err) => showToast(getApiErrorMessage(err, 'Could not load patients.'), 'error'))
      .finally(() => setLoading(false));
  }, [statusFilter, q, sort, showToast]);

  useEffect(() => {
    loadPatients();
  }, [loadPatients]);

  useEffect(() => {
    setSearchInput(q);
  }, [q]);

  useEffect(() => {
    const val = searchInput.trim();
    if (val === q) return;
    const timer = window.setTimeout(() => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (val) next.set('q', val);
          else next.delete('q');
          return next;
        },
        { replace: true }
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, q, setSearchParams]);

  useEffect(() => {
    if (!editorOpen) return;
    const clean = username.trim();
    if (!clean) {
      setUsernameCheck(null);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .get<{ valid: boolean; message: string }>(
          `/auth/check-username?username=${encodeURIComponent(clean)}&exclude_id=${editId || ''}`
        )
        .then((res) => setUsernameCheck({ valid: res.data.valid, message: res.data.message }))
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [username, editId, editorOpen]);

  useEffect(() => {
    if (!editorOpen) return;
    const clean = email.trim();
    if (!clean) {
      setEmailCheck(null);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .get<{ valid: boolean; message: string }>(
          `/auth/check-email?email=${encodeURIComponent(clean)}&exclude_id=${editId || ''}`
        )
        .then((res) => setEmailCheck({ valid: res.data.valid, message: res.data.message }))
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [email, editId, editorOpen]);

  useEffect(() => {
    if (!editorOpen) return;
    const clean = phone.trim().replace(/[\s\-+]/g, '');
    if (!/^\d{10,15}$/.test(clean)) {
      setPhoneCheck(null);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .get<{ patient: { id: number; name: string } | null }>(
          `/patients/lookup?phone=${encodeURIComponent(phone.trim())}`
        )
        .then((res) => {
          const found = res.data.patient;
          if (found && found.id !== editId) {
            setPhoneCheck({
              valid: false,
              message: 'Account already exists with this phone number',
            });
          } else {
            setPhoneCheck({ valid: true, message: 'Available' });
          }
        })
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [phone, editId, editorOpen]);

  const setFilter = (key: string, value: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
  };

  const openCreate = () => {
    setEditId(null);
    setName('');
    setUsername('');
    setPhone('');
    setEmail('');
    setDob('');
    setGender('');
    setNid('');
    setAddress('');
    setIsActive(true);
    setLoginAllowed(true);
    setPassword('');
    setUsernameCheck(null);
    setEmailCheck(null);
    setEditorOpen(true);
  };

  const openEdit = (p: PatientRow) => {
    setEditId(p.id);
    setName(p.display_name || '');
    setUsername(p.username || '');
    setPhone(p.phone || '');
    setEmail(p.email || '');
    setDob(p.dob || '');
    setGender(p.gender || '');
    setNid(p.nid || '');
    setAddress(p.address || '');
    setIsActive(p.is_active);
    setLoginAllowed(p.login_allowed);
    setPassword('');
    setUsernameCheck(null);
    setEmailCheck(null);
    setPhoneCheck(null);
    setEditorOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (usernameCheck && !usernameCheck.valid) {
      showToast(usernameCheck.message, 'error');
      return;
    }
    if (phoneCheck && !phoneCheck.valid) {
      showToast(phoneCheck.message, 'error');
      return;
    }
    if (emailCheck && !emailCheck.valid) {
      showToast(emailCheck.message, 'error');
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        username: username.trim(),
        phone: phone.trim(),
        email: email.trim(),
        dob: dob || '',
        gender,
        nid: nid.trim(),
        address: address.trim(),
        is_active: isActive,
        login_allowed: loginAllowed,
      };
      if (password) payload.new_password = password;

      const res = editId
        ? await api.put<{ message: string }>(`/patients/${editId}`, payload)
        : await api.post<{ message: string }>('/patients', payload);
      showToast(res.data.message, 'success');
      setEditorOpen(false);
      loadPatients();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not save patient.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const patients = data?.patients || [];

  return (
    <>
      <div className="staff-directory-page">
        <div className="page-heading">
          <div>
            <h1>Patients</h1>
            <p>Manage registered patient accounts, contact details, and portal access.</p>
          </div>
          <div className="heading-actions">
            <button type="button" className="button button-primary" onClick={openCreate}>
              <Icon id="ic-plus" /> Add Patient
            </button>
          </div>
        </div>

        <section className="panel management-table">
          <div className="management-table-tools">
            <input
              type="search"
              className="field-control"
              aria-label="Search patients"
              placeholder="Search by name, phone, username, email, NID..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            <span className="muted" style={{ fontSize: 13 }}>
              {loading ? 'Loading…' : `${patients.length} patient(s)`}
            </span>
          </div>

          {loading && !data ? (
            <LoadingScreen />
          ) : (
            <div className="excel-table-wrap" aria-busy={loading}>
              <table className="excel-grid-table">
                <thead>
                  <tr>
                    <SortableColumn name="name" sort={sort} onChange={(v) => setFilter('sort', v)}>
                      Patient
                    </SortableColumn>
                    <SortableColumn name="contact" sort={sort} onChange={(v) => setFilter('sort', v)}>
                      Phone &amp; Email
                    </SortableColumn>
                    <th>Age &amp; Gender</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {patients.length === 0 ? (
                    <tr>
                      <td colSpan={4}>No patients match these filters.</td>
                    </tr>
                  ) : (
                    patients.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <strong>{p.display_name}</strong>
                          <br />
                          <small>@{p.username}</small>
                        </td>
                        <td>
                          <span>{p.phone || '—'}</span>
                          {p.email && (
                            <>
                              <br />
                              <small>{p.email}</small>
                            </>
                          )}
                        </td>
                        <td>
                          <span>{p.age !== null ? `${p.age} yrs` : '—'}</span>
                          {p.gender && (
                            <>
                              <br />
                              <small style={{ textTransform: 'capitalize' }}>{p.gender}</small>
                            </>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="button button-small button-outline"
                            onClick={() => openEdit(p)}
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {editorOpen &&
        createPortal(
          <div
            className="sm-modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditorOpen(false);
            }}
          >
            <form className="sm-modal-panel" style={{ maxWidth: 640 }} onSubmit={handleSave}>
              <div className="sm-modal-header">
                <div>
                  <p className="eyebrow" style={{ marginBottom: 2 }}>
                    PATIENT MANAGEMENT
                  </p>
                  <h2 style={{ margin: 0 }}>
                    {editId ? `Edit Patient: ${name || username}` : 'Add New Patient'}
                  </h2>
                </div>
              </div>

              <div className="sm-modal-body">
                <div className="form-grid two-col">
                  <div className="form-group">
                    <label htmlFor="pt-name">Full Name *</label>
                    <input
                      id="pt-name"
                      type="text"
                      className="field-control"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="pt-username">
                      Username *{' '}
                      {usernameCheck && (
                        <small style={{ color: usernameCheck.valid ? 'var(--forest)' : 'var(--red)' }}>
                          ({usernameCheck.message})
                        </small>
                      )}
                    </label>
                    <input
                      id="pt-username"
                      type="text"
                      className="field-control"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="pt-phone">
                      Phone Number *{' '}
                      {phoneCheck && (
                        <small style={{ color: phoneCheck.valid ? 'var(--forest)' : 'var(--red)' }}>
                          ({phoneCheck.message})
                        </small>
                      )}
                    </label>
                    <input
                      id="pt-phone"
                      type="tel"
                      className="field-control"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="pt-email">
                      Email (Optional){' '}
                      {emailCheck && (
                        <small style={{ color: emailCheck.valid ? 'var(--forest)' : 'var(--red)' }}>
                          ({emailCheck.message})
                        </small>
                      )}
                    </label>
                    <input
                      id="pt-email"
                      type="email"
                      className="field-control"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="pt-dob">Date of Birth</label>
                    <GreenDatePicker id="pt-dob" value={dob} onChange={setDob} isDob />
                  </div>

                  <div className="form-group">
                    <label htmlFor="pt-age">Age</label>
                    <input
                      id="pt-age"
                      type="text"
                      className="field-control"
                      value={calculateAgeFromDob(dob)}
                      placeholder="Calculated from Date of Birth"
                      readOnly
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="pt-gender">Gender</label>
                    <select
                      id="pt-gender"
                      className="field-control"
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
                    <label htmlFor="pt-nid">NID</label>
                    <input
                      id="pt-nid"
                      type="text"
                      className="field-control"
                      value={nid}
                      onChange={(e) => setNid(e.target.value)}
                    />
                  </div>

                  <div className="form-group full">
                    <label htmlFor="pt-addr">Address</label>
                    <input
                      id="pt-addr"
                      type="text"
                      className="field-control"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                    />
                  </div>

                  <div className="form-group full">
                    <label htmlFor="pt-pass">
                      {editId ? 'New Password (leave blank to keep current)' : 'Password *'}
                    </label>
                    <input
                      id="pt-pass"
                      type="password"
                      className="field-control"
                      required={!editId}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>

                  <div className="form-group">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={isActive}
                        onChange={(e) => setIsActive(e.target.checked)}
                      />
                      Active Account
                    </label>
                  </div>

                  <div className="form-group">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={loginAllowed}
                        onChange={(e) => setLoginAllowed(e.target.checked)}
                      />
                      Allow Portal Sign-In
                    </label>
                  </div>
                </div>
              </div>

              <div className="sm-modal-footer">
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => setEditorOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="button button-primary" disabled={saving}>
                  {saving ? 'Saving…' : editId ? 'Save Changes' : 'Create Patient'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </>
  );
}
