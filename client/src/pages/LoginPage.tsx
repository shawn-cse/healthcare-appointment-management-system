import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getApiErrorMessage } from '../api/api.ts';
import { dashboardPath } from '../components/Navigation.tsx';
import { AppointmentReception } from '../components/AppointmentReception.tsx';
import { Icon } from '../components/Icons.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import '../styles/portal-sign-in.css';

export default function LoginPage() {
  const { kind } = useParams<{ kind: string }>();
  const portalKind: 'patient' | 'staff' = kind === 'staff' ? 'staff' : 'patient';
  const [searchParams] = useSearchParams();
  const nextUrl = searchParams.get('next') || '';
  const { state } = useLocation();

  const { user, login } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (kind !== 'patient' && kind !== 'staff') {
    return <Navigate to="/login" replace />;
  }
  if (user) {
    return <Navigate to={nextUrl.startsWith('/') ? nextUrl : dashboardPath(user.role)} state={state} replace />;
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const loggedIn = await login(identifier.trim(), password, portalKind);
      showToast(`Welcome back, ${loggedIn.first_name || loggedIn.username}.`, 'success');
      navigate(nextUrl.startsWith('/') ? nextUrl : dashboardPath(loggedIn.role), { replace: true, state });
    } catch (err) {
      const msg = getApiErrorMessage(
        err,
        'Incorrect login details. Please verify your credentials and try again.'
      );
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const isPatient = portalKind === 'patient';

  return (
    <section className="portal-sign-in" aria-labelledby="portal-sign-in-title">
      <div className="portal-sign-in-shell">
        <Link className="portal-sign-in-back" to="/login">
          <Icon id="ic-arrow" />
          Sign-in options
        </Link>

        <div className="portal-sign-in-card">
          <div className="portal-sign-in-heading">
            <h1 id="portal-sign-in-title">
              <span className="portal-sign-in-icon">
                <Icon id={isPatient ? 'ic-user' : 'ic-stethoscope'} />
              </span>
              {isPatient ? 'Patient sign in' : 'Staff sign in'}
            </h1>
            <p className="portal-sign-in-intro">
              {isPatient
                ? 'View and manage your appointments.'
                : 'Sign in with your Green Hospital staff account.'}
            </p>
          </div>

          {errorMsg && (
            <div className="portal-sign-in-error" role="alert">
              <Icon id="ic-alert" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={onSubmit} className="portal-sign-in-form" aria-busy={submitting}>
            <div>
              <label htmlFor="identifier">
                {isPatient ? 'Phone, username, or email' : 'Username, email, or phone'}
              </label>
              <input
                type="text"
                id="identifier"
                name="identifier"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>

            <div>
              <label htmlFor="password">Password</label>
              <div className="portal-sign-in-password">
                <input
                  type={showPassword ? 'text' : 'password'}
                  id="password"
                  name="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-controls="password"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <button className="portal-sign-in-submit" type="submit" disabled={submitting}>
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="portal-sign-in-support">
            {isPatient ? (
              <>
                <AppointmentReception />
                <p className="portal-sign-in-register">
                  New patient?{' '}
                  <Link to={nextUrl ? `/register?next=${encodeURIComponent(nextUrl)}` : '/register'}>
                    Create an account
                  </Link>
                </p>
              </>
            ) : (
              <p>For staff account help, contact Green Hospital Administration.</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
