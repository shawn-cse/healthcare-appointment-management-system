import { useId } from 'react';

export interface SessionCapacity {
  booking_mode: 'default' | 'unlimited' | 'limited';
  minutes_per_patient: number | null;
  capacity: number;
}

export const defaultSessionCapacity: SessionCapacity = { booking_mode: 'default', minutes_per_patient: null, capacity: 30 };

export function sessionLength(start: string, end: string) {
  const toMinutes = (value: string) => {
    const [hours, minutes] = value.split(':').map(Number);
    return hours * 60 + minutes;
  };
  return toMinutes(end) - toMinutes(start);
}

export function formatMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [hours ? `${hours} hr` : '', remainder || !hours ? `${remainder} min` : ''].filter(Boolean).join(' ');
}

export function SessionCapacityFields({ value, start, end, onChange, onExtend }: {
  value: SessionCapacity;
  start: string;
  end: string;
  onChange: (value: SessionCapacity) => void;
  onExtend: (end: string) => void;
}) {
  const summaryId = useId();
  const minutes = value.minutes_per_patient;
  const valid = minutes !== null && Number.isInteger(minutes) && minutes >= 5 && minutes <= 60
    && Number.isInteger(value.capacity) && value.capacity >= 1 && value.capacity <= 100;
  const required = valid ? minutes * value.capacity : 0;
  const window = sessionLength(start, end);
  const extra = required - window;
  const requiredEnd = 1440 - sessionLength(start, '24:00') + required;
  const canExtend = Number.isFinite(requiredEnd) && requiredEnd < 1440;
  const newEnd = `${String(Math.floor(requiredEnd / 60)).padStart(2, '0')}:${String(requiredEnd % 60).padStart(2, '0')}`;

  return <div className="session-capacity-fields">
    <label className="form-group">Booking mode
      <select className="field-control" value={value.booking_mode} onChange={(event) => {
        const booking_mode = event.target.value as SessionCapacity['booking_mode'];
        onChange({ ...value, booking_mode, minutes_per_patient: booking_mode === 'limited' ? value.minutes_per_patient ?? 5 : value.minutes_per_patient });
      }}>
        <option value="default">Default schedule</option>
        <option value="unlimited">Unlimited patients</option>
        <option value="limited">Limited patients with appointment times</option>
      </select>
    </label>
    {value.booking_mode === 'limited' && <>
      <div className="form-grid two-col">
        <label className="form-group">Maximum patients
          <input className="field-control" type="number" min={1} max={100} step={1} required value={value.capacity || ''}
            aria-describedby={summaryId} onChange={(event) => onChange({ ...value, capacity: Number(event.target.value) })} />
        </label>
        <label className="form-group">Minutes per patient
          <input className="field-control" type="number" min={5} max={60} step={1} required value={minutes || ''}
            aria-describedby={summaryId} onChange={(event) => onChange({ ...value, minutes_per_patient: Number(event.target.value) })} />
        </label>
      </div>
      <div className="session-capacity-summary" id={summaryId} aria-live="polite">
        {valid && <p>{formatMinutes(required)} required{window > 0 ? ` · ${formatMinutes(window)} scheduled · ${Math.floor(window / minutes)} fit at this visit length` : ''}</p>}
        {valid && extra > 0 && <p className="session-capacity-overflow">{formatMinutes(extra)} more needed.
          {!canExtend && ' Choose an earlier start or reduce the patient limit or visit length to finish before midnight.'}</p>}
        {valid && extra > 0 && canExtend && <button className="button button-outline button-small" type="button" onClick={() => onExtend(newEnd)}>
          Extend session by {formatMinutes(extra)}
        </button>}
      </div>
    </>}
  </div>;
}
