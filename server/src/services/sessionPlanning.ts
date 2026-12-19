import { HttpError } from '../middleware/error.js';
import { localStartUtc } from '../utils/dateTime.js';

export interface PatientPlan {
  minutesPerPatient: number | null;
  unlimited: boolean;
  capacity: number;
}

export function validatePatientPlan(start: Date, end: Date, plan: PatientPlan): PatientPlan {
  const values = { minutesPerPatient: plan.minutesPerPatient, unlimited: plan.unlimited, capacity: plan.capacity };
  if (plan.minutesPerPatient === null) return values;
  if (!Number.isInteger(plan.minutesPerPatient) || plan.minutesPerPatient < 5 || plan.minutesPerPatient > 60) {
    throw new HttpError(400, 'Enter between 5 and 60 minutes per patient.');
  }
  if (!Number.isInteger(plan.capacity) || plan.capacity < 1 || plan.capacity > 100) {
    throw new HttpError(400, 'Enter between 1 and 100 patients per session.');
  }
  const required = plan.capacity * plan.minutesPerPatient;
  if (required * 60_000 > +end - +start) {
    throw new HttpError(400, `${plan.capacity} patients require ${required} minutes. Extend the session or change the patient limit or visit length.`);
  }
  return values;
}

export function patientPlanFromInput(input: Record<string, unknown>, existing: PatientPlan): PatientPlan {
  if (input.booking_mode === 'unlimited' || input.booking_mode === 'default') {
    return { ...existing, minutesPerPatient: null, unlimited: input.booking_mode === 'unlimited' };
  }
  if (input.booking_mode !== undefined && input.booking_mode !== 'limited') throw new HttpError(400, 'Select a valid booking mode.');
  if (input.minutes_per_patient === undefined && input.booking_mode === undefined) return existing;
  if (input.minutes_per_patient === null && input.booking_mode === undefined) return { ...existing, minutesPerPatient: null, unlimited: false };
  if (typeof input.minutes_per_patient !== 'number' || (input.capacity !== undefined && typeof input.capacity !== 'number')) {
    throw new HttpError(400, 'Enter numeric visit length and patient limit.');
  }
  return {
    minutesPerPatient: input.minutes_per_patient,
    unlimited: false,
    capacity: input.capacity ?? (existing.minutesPerPatient === null ? 30 : existing.capacity),
  };
}

type SlotPlan = PatientPlan & { startTime: Date; endTime: Date };
type ReservedVisit = { serialNumber: number; consultationTime: Date | null; consultationMinutes: number | null };

export function sessionAvailability(slot: SlotPlan, reserved: number, visits: ReservedVisit[] = []) {
  if (slot.unlimited) return { remaining: null, next: null };
  const remaining = Math.max(0, slot.capacity - reserved);
  if (!slot.minutesPerPatient || remaining === 0) return { remaining, next: null };

  const interval = slot.minutesPerPatient * 60_000;
  const limit = Math.min(slot.capacity, Math.floor((+slot.endTime - +slot.startTime) / interval));
  const occupied = new Set<number>();
  for (const visit of visits) {
    if (!visit.consultationTime) {
      occupied.add(visit.serialNumber - 1);
      continue;
    }
    const start = +visit.consultationTime - +slot.startTime;
    const end = start + (visit.consultationMinutes ?? slot.minutesPerPatient) * 60_000;
    for (let index = Math.max(0, Math.floor(start / interval)); index < Math.min(limit, Math.ceil(end / interval)); index++) {
      occupied.add(index);
    }
  }
  let next: { serialNumber: number; consultationTime: Date; consultationMinutes: number } | null = null;
  let vacancies = 0;
  for (let index = 0; index < limit; index++) {
    if (occupied.has(index)) continue;
    vacancies++;
    next ??= {
      serialNumber: index + 1,
      consultationTime: new Date(+slot.startTime + index * interval),
      consultationMinutes: slot.minutesPerPatient,
    };
  }
  return { remaining: Math.min(remaining, vacancies), next };
}

export function appointmentStart(appointment: { consultationTime: Date | null; slot: { date: Date; startTime: Date } }) {
  return localStartUtc(appointment.slot.date, appointment.consultationTime ?? appointment.slot.startTime);
}
