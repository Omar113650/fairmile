import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { TOKEN_KEY, api } from './lib';

const AuthContext = createContext(null);

/**
 * Keeps who is signed in and which cars they saved.
 * The token lives in localStorage so a refresh keeps you signed in; the server checks it on every call.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [savedIds, setSavedIds] = useState(() => new Set());

  const clear = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
    setSavedIds(new Set());
  }, []);

  const loadSaved = useCallback(() => {
    api('/me/saved/ids').then(ids => setSavedIds(new Set(ids))).catch(() => {});
  }, []);

  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) { setReady(true); return; }
    api('/auth/me')
      .then(u => { setUser(u); loadSaved(); })
      .catch(clear)
      .finally(() => setReady(true));
  }, [clear, loadSaved]);

  useEffect(() => {
    window.addEventListener('fairmile:signed-out', clear);
    return () => window.removeEventListener('fairmile:signed-out', clear);
  }, [clear]);

  const startSession = useCallback(({ token, user: u }) => {
    localStorage.setItem(TOKEN_KEY, token);
    setUser(u);
    loadSaved();
    return u;
  }, [loadSaved]);

  const value = useMemo(() => ({
    user, ready, savedIds,
    isAdmin: user?.role === 'admin',
    login: (email, password) => api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }).then(startSession),
    register: (name, email, password) => api('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) }).then(startSession),
    startSession,
    setUser,
    logout: clear,
    async toggleSave(id) {
      const has = savedIds.has(id);
      setSavedIds(s => { const n = new Set(s); has ? n.delete(id) : n.add(id); return n; });
      try {
        await api(`/me/saved/${id}`, { method: has ? 'DELETE' : 'PUT' });
      } catch (e) {
        setSavedIds(s => { const n = new Set(s); has ? n.add(id) : n.delete(id); return n; });
        throw e;
      }
    },
  }), [user, ready, savedIds, startSession, clear]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

/** Wraps pages that need an account. `admin` also requires the admin role. */
export function RequireAuth({ admin = false, children }) {
  const { user, ready, isAdmin } = useAuth();
  const location = useLocation();
  if (!ready) return <main className="wrap section"><div className="skeleton" style={{ height: 320 }} /></main>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (admin && !isAdmin) {
    return (
      <main className="wrap section" style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
        <h1 className="h1">Admins only.</h1>
        <p className="muted" style={{ margin: 0 }}>Your account doesn’t have access to this page.</p>
      </main>
    );
  }
  return children;
}

/** Heart button for saving a car. Sends signed-out users to sign in first, then back here. */
export function SaveButton({ carId, variant = 'icon' }) {
  const { user, savedIds, toggleSave } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const saved = savedIds.has(carId);
  const onClick = async e => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) { navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`); return; }
    setBusy(true);
    try { await toggleSave(carId); } finally { setBusy(false); }
  };
  const label = saved ? 'Remove from saved' : 'Save this car';
  if (variant === 'full') {
    return (
      <button type="button" className={`btn btn-outline save-full${saved ? ' on' : ''}`} onClick={onClick} disabled={busy} aria-pressed={saved}>
        <Heart filled={saved} /> {saved ? 'Saved' : 'Save car'}
      </button>
    );
  }
  return (
    <button type="button" className={`save-btn${saved ? ' on' : ''}`} onClick={onClick} disabled={busy} aria-pressed={saved} aria-label={label} title={label}>
      <Heart filled={saved} />
    </button>
  );
}

function Heart({ filled }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
    </svg>
  );
}
