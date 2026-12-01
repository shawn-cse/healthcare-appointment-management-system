const hospitalTimeZone = 'Asia/Dhaka';

export function LoadingScreen({ label = 'Loading?' }: { label?: string }) {
  return <div className="loading-screen" role="status">
    <span className="loading-spinner" aria-hidden="true" />
    <span>{label}</span>
  </div>;
}

export function StatusPill({ status, label }: { status: string; label?: string }) {
  return <span className={`status status-${status}`}>{label || status.replace(/_/g, ' ')}</span>;
}

export function formatDisplayDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatLongDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: hospitalTimeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function hospitalDate(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: hospitalTimeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}
