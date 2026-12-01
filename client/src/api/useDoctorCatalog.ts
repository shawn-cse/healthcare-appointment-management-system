import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from './api.ts';
import type { AppointmentSlot, Doctor, WeeklyAvailability } from '../types/index.ts';

interface DoctorCatalog {
  doctor: Doctor;
  upcoming_slots: AppointmentSlot[];
  weekly_schedules: WeeklyAvailability[];
  gateway_enabled: boolean;
}

export function useDoctorCatalog(identifier: string) {
  const [result, setResult] = useState<{ identifier: string; data?: DoctorCatalog; error?: string }>();

  useEffect(() => {
    const controller = new AbortController();
    api.get<DoctorCatalog>(`/catalog/doctors/${encodeURIComponent(identifier)}`, { signal: controller.signal })
      .then(({ data }) => setResult({ identifier, data }))
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ identifier, error: getApiErrorMessage(error, 'Could not load the doctor.') });
      });
    return () => controller.abort();
  }, [identifier]);

  return result?.identifier === identifier ? result : undefined;
}
