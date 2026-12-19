import { HttpError } from '../middleware/error.js';

export interface PatientPlan {
  minutesPerPatient: number | null;
  capacity: number;
}

export function validatePatientPlan(start: Date, end: Date, plan: PatientPlan): PatientPlan {
  const values = { minutesPerPatient: plan.minutesPerPatient, capacity: plan.capacity };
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
  if (input.minutes_per_patient === undefined) return existing;
  if (input.minutes_per_patient === null) return { ...existing, minutesPerPatient: null };
  if (typeof input.minutes_per_patient !== 'number' || (input.capacity !== undefined && typeof input.capacity !== 'number')) {
    throw new HttpError(400, 'Enter numeric visit length and patient limit.');
  }
  return {
    minutesPerPatient: input.minutes_per_patient,
    capacity: input.capacity ?? (existing.minutesPerPatient === null ? 30 : existing.capacity),
  };
}
