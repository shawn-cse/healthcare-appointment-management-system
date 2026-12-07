import { Icon } from './Icons.tsx';

export function AppointmentReception() {
  return (
    <p className="appointment-reception">
      <Icon id="ic-phone" />
      <span>
        Call reception for appointments <a href="tel:+88096100016211">+88096100016211</a>
      </span>
    </p>
  );
}
