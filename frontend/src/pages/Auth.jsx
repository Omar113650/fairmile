import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { Icon } from '../components';

/** Only follow `next` to a page on this site, never to another domain. */
function safeNext(next) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/account';
}

function PasswordField({ value, onChange, autoComplete, label = 'Password', hint }) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">
      <span>{label}</span>
      <div className="pw-wrap">
        <input className="control" type={show ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)}
          autoComplete={autoComplete} required />
        <button type="button" className="pw-toggle" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint && <small className="xs muted">{hint}</small>}
    </label>
  );
}

export { PasswordField };

export default function AuthPage({ mode }) {
  const { user, ready, login, register } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isLogin = mode === 'login';
  const set = k => v => setForm(f => ({ ...f, [k]: v }));

  if (ready && user) return <Navigate to={next} replace />;

  const submit = async e => {
    e.preventDefault();
    setError('');
    if (!isLogin && !(/[A-Za-z]/.test(form.password) && /\d/.test(form.password) && form.password.length >= 8)) {
      setError('Use at least 8 characters with a letter and a number.');
      return;
    }
    setBusy(true);
    try {
      if (isLogin) await login(form.email, form.password);
      else await register(form.name, form.email, form.password);
      navigate(next, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const otherLink = `${isLogin ? '/register' : '/login'}${params.get('next') ? `?next=${encodeURIComponent(params.get('next'))}` : ''}`;
  return (
    <main className="auth-page">
      <div className="wrap auth-grid">
        <section className="auth-pitch">
          <span className="plate">FM·26</span>
          <h1 className="h1">{isLogin ? 'Welcome back.' : 'Keep track of the cars you like.'}</h1>
          <ul className="auth-perks">
            <li><Icon name="check" /> Save listings and compare them later</li>
            <li><Icon name="check" /> Every valuation you run is kept in your history</li>
            <li><Icon name="check" /> Free, and you can delete your data any time</li>
          </ul>
        </section>
        <form className="panel auth-card" onSubmit={submit} noValidate>
          <h2 className="h3">{isLogin ? 'Sign in' : 'Create an account'}</h2>
          {!isLogin && (
            <label className="field">
              <span>Your name</span>
              <input className="control" value={form.name} onChange={e => set('name')(e.target.value)} autoComplete="name" required minLength={2} />
            </label>
          )}
          <label className="field">
            <span>Email</span>
            <input className="control" type="email" value={form.email} onChange={e => set('email')(e.target.value)} autoComplete="email" required />
          </label>
          <PasswordField value={form.password} onChange={set('password')} autoComplete={isLogin ? 'current-password' : 'new-password'}
            hint={isLogin ? null : 'At least 8 characters, with a letter and a number.'} />
          {error && <div className="notice" role="alert">{error}</div>}
          <button className="btn btn-primary" disabled={busy}>{busy ? 'One moment…' : isLogin ? 'Sign in' : 'Create account'}</button>
          <p className="sm muted" style={{ margin: 0 }}>
            {isLogin ? 'New to Fairmile? ' : 'Already have an account? '}
            <Link className="link" to={otherLink}>{isLogin ? 'Create an account' : 'Sign in'}</Link>
          </p>
        </form>
      </div>
    </main>
  );
}
