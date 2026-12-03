import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { ManagementTable } from '../components/ManagementTable.tsx';
import { LoadingScreen, StatusPill } from '../components/UI.tsx';
import { useConfirm } from '../context/ConfirmContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import type { Department } from '../types/index.ts';

export default function DepartmentsPage() {
  const { showToast } = useToast();
  const { confirm } = useConfirm();
  const [changingId, setChangingId] = useState<number>();

  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const loadDepts = useCallback(() => {
    setLoading(true);
    api
      .get<{ departments: Department[] }>('/catalog/departments?all=1')
      .then((res) => setDepartments(res.data.departments || []))
      .catch((err) => showToast(getApiErrorMessage(err, 'Failed to load departments.'), 'error'))
      .finally(() => setLoading(false));
  }, [showToast]);

  useEffect(() => {
    loadDepts();
  }, [loadDepts]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (d: Department) => {
    setEditing(d);
    setName(d.name);
    setDescription(d.description);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
      };
      const res = editing
        ? await api.put<{ message: string }>(`/catalog/departments/${editing.id}`, payload)
        : await api.post<{ message: string }>('/catalog/departments', payload);
      showToast(res.data.message, 'success');
      setModalOpen(false);
      loadDepts();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not save department.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  async function toggleDepartment(department: Department) {
    if (department.is_active && !await confirm({
      title: 'Deactivate department',
      message: `${department.name} will stop accepting new bookings. Departments with open appointments must remain active.`,
      confirmText: 'Deactivate', type: 'warning',
    })) return;
    setChangingId(department.id);
    try {
      const { data } = await api.post<{ department: Department; message: string }>(`/catalog/departments/${department.id}/toggle`);
      setDepartments((current) => current.map((item) => item.id === department.id ? { ...item, ...data.department, doctor_count: item.doctor_count } : item));
      setEditing((current) => (current && current.id === department.id ? { ...current, ...data.department } : current));
      showToast(data.message, 'success');
    } catch (err) { showToast(getApiErrorMessage(err, 'Could not change department status.'), 'error'); }
    finally { setChangingId(undefined); }
  }

  return (
    <>
      <div className="staff-directory-page">
        <div className="page-heading">
          <div>
            <h1>Departments</h1>
            <p>
              Manage clinical specialties and their booking availability.
            </p>
          </div>
          <div className="heading-actions">
            <button type="button" className="button button-primary" onClick={openCreate}>
              <Icon id="ic-plus" /> Add Department
            </button>
          </div>
        </div>

        {loading && !departments.length ? <LoadingScreen /> : <ManagementTable rows={departments} rowKey={(d) => d.id} showSortSelect={false} paginate={false} columns={[
            { heading: 'Department name', value: (d) => `${d.name} ${d.description}`, cell: (d) => d.name },
            { heading: 'Doctors', value: (d) => d.doctor_count || 0 },
            { heading: 'Status', value: (d) => d.is_active ? 'Active' : 'Inactive',
              cell: (d) => <StatusPill status={d.is_active ? 'confirmed' : 'cancelled'} label={d.is_active ? 'Active' : 'Inactive'} /> },
            { heading: 'Actions', value: () => '', cell: (d) => (
              <button className="button button-small button-outline" type="button" onClick={() => openEdit(d)}>Edit</button>
            ) },
          ]} />}
      </div>

      {modalOpen && createPortal(
        <div
          className="sm-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <form
            className="sm-modal-panel"
            style={{ maxWidth: 480 }}
            onSubmit={handleSave}
          >
            <div className="sm-modal-header">
              <div>
                <p className="eyebrow" style={{ marginBottom: 2 }}>
                  DEPARTMENT DETAILS
                </p>
                <h2 style={{ margin: 0 }}>
                  {editing ? `Edit ${editing.name}` : 'Add Department'}
                </h2>
              </div>
            </div>

            <div className="sm-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
                <div className="form-group">
                  <label htmlFor="dp-name">Department Name *</label>
                  <input
                    id="dp-name"
                    type="text"
                    className="field-control"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Cardiology"
                    required
                  />
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="dp-desc">Description (Optional)</label>
                  <textarea
                    id="dp-desc"
                    rows={3}
                    className="field-control"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Clinical overview shown to patients..."
                  />
                </div>
              </div>
            </div>

            <div className="sm-modal-footer" style={{ justifyContent: editing ? 'space-between' : 'flex-end' }}>
              {editing && (
                <button
                  type="button"
                  className="button button-outline"
                  disabled={changingId !== undefined || saving}
                  onClick={() => void toggleDepartment(editing)}
                >
                  {changingId === editing.id
                    ? 'Updating…'
                    : editing.is_active
                      ? 'Deactivate'
                      : 'Activate'}
                </button>
              )}
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="button button-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Department'}
                </button>
              </div>
            </div>
          </form>
        </div>,
        document.body
      )}
    </>
  );
}
