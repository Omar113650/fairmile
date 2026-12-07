import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { saveCar } from '../carState';
import { CarCard, CardSkeletons, ErrorNotice, Icon } from '../components';
import { api, km, money, useApi } from '../lib';
import { PasswordField } from './Auth';

const when = t => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function SavedCars() {
  const { savedIds } = useAuth();
  // Refetch when the saved set changes, so un-saving a card here removes it.
  const { data, error } = useApi(`/me/saved?v=${savedIds.size}`);
  if (error) return <ErrorNotice error={error}>We couldn’t load your saved cars.</ErrorNotice>;
  if (!data) return <div className="grid-4"><CardSkeletons n={4} /></div>;
  const cars = data.filter(c => savedIds.has(c.id));
  if (!cars.length) {
    return (
      <div className="panel empty-state" style={{ padding: 32, display: 'grid', gap: 12, justifyItems: 'start' }}>
        <h3 className="h3">No saved cars yet</h3>
        <p className="muted" style={{ margin: 0 }}>Tap the heart on any listing to keep it here.</p>
        <Link to="/browse" className="btn btn-dark">Browse the market <Icon name="arrow" /></Link>
      </div>
    );
  }
  return <div className="grid-4">{cars.map(c => <CarCard key={c.id} car={c} />)}</div>;
}

function History() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  useEffect(() => { api('/me/valuations').then(setRows).catch(setError); }, []);
  if (error) return <ErrorNotice error={error}>We couldn’t load your history.</ErrorNotice>;
  if (!rows) return <div className="skeleton" style={{ height: 240 }} />;
  if (!rows.length) {
    return (
      <div className="panel" style={{ padding: 32, display: 'grid', gap: 12, justifyItems: 'start' }}>
        <h3 className="h3">No valuations yet</h3>
        <p className="muted" style={{ margin: 0 }}>Price a car while signed in and it will show up here.</p>
        <Link to="/value" className="btn btn-primary">Value a car <Icon name="arrow" /></Link>
      </div>
    );
  }
  const remove = async id => {
    await api(`/me/valuations/${id}`, { method: 'DELETE' });
    setRows(r => r.filter(x => x.id !== id));
  };
  const reopen = car => {
    saveCar(Object.fromEntries(Object.entries(car).map(([k, v]) => [k, v == null ? '' : typeof v === 'number' ? String(v) : v])));
    navigate('/value/result');
  };
  return (
    <div className="history">
      {rows.map(r => (
        <div key={r.id} className="panel history-row">
          <div className="thumb" style={{ backgroundImage: r.image ? `url(${r.image})` : undefined }} />
          <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
            <button type="button" className="text-btn title" style={{ textAlign: 'left' }} onClick={() => reopen(r.car)}>
              {r.car.year} {r.car.make} {r.car.model}
            </button>
            <span className="sm muted">{[km(r.car.mileage), r.car.fuel, r.car.gearbox].join(' · ')}</span>
            <span className="xs faint">{when(r.created_at)}</span>
          </div>
          <div className="hide-sm" style={{ textAlign: 'right' }}>
            <div className="price num">{money(r.price)}</div>
            <div className="xs muted num">{money(r.low)} – {money(r.high)}</div>
          </div>
          <button type="button" className="icon-btn" onClick={() => remove(r.id)} aria-label={`Delete valuation of ${r.car.make} ${r.car.model}`} title="Delete">
            <Icon name="trash" />
          </button>
        </div>
      ))}
    </div>
  );
}

function Settings() {
  const { user, setUser, startSession, logout } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(user.name);
  const [nameMsg, setNameMsg] = useState(null);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [pwMsg, setPwMsg] = useState(null);

  const saveName = async e => {
    e.preventDefault();
    try { setUser(await api('/auth/me', { method: 'PATCH', body: JSON.stringify({ name }) })); setNameMsg({ ok: 'Name updated.' }); }
    catch (err) { setNameMsg({ error: err.message }); }
  };
  const savePw = async e => {
    e.preventDefault();
    try {
      startSession(await api('/auth/password', { method: 'POST', body: JSON.stringify({ current: pw.current, new: pw.next }) }));
      setPw({ current: '', next: '' });
      setPwMsg({ ok: 'Password changed. Other devices have been signed out.' });
    } catch (err) { setPwMsg({ error: err.message }); }
  };
  const signOutEverywhere = async () => {
    await api('/auth/logout-all', { method: 'POST' });
    logout();
    navigate('/login');
  };

  return (
    <div className="settings">
      <form className="panel" onSubmit={saveName}>
        <h3 className="h3">Profile</h3>
        <label className="field"><span>Email</span><input className="control" value={user.email} disabled /></label>
        <label className="field"><span>Name</span><input className="control" value={name} onChange={e => setName(e.target.value)} minLength={2} required /></label>
        {nameMsg?.ok && <div className="ok-note">{nameMsg.ok}</div>}
        {nameMsg?.error && <div className="notice">{nameMsg.error}</div>}
        <div><button className="btn btn-dark btn-sm">Save name</button></div>
        <p className="xs muted" style={{ margin: 0 }}>Member since {when(user.created_at)} · {user.role === 'admin' ? 'Admin' : 'Member'}</p>
      </form>
      <form className="panel" onSubmit={savePw}>
        <h3 className="h3">Password</h3>
        <PasswordField label="Current password" value={pw.current} onChange={v => setPw(p => ({ ...p, current: v }))} autoComplete="current-password" />
        <PasswordField label="New password" value={pw.next} onChange={v => setPw(p => ({ ...p, next: v }))} autoComplete="new-password"
          hint="At least 8 characters, with a letter and a number." />
        {pwMsg?.ok && <div className="ok-note">{pwMsg.ok}</div>}
        {pwMsg?.error && <div className="notice">{pwMsg.error}</div>}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <button className="btn btn-dark btn-sm">Change password</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={signOutEverywhere}>Sign out everywhere</button>
        </div>
      </form>
    </div>
  );
}

const TABS = [['saved', 'Saved cars'], ['history', 'Valuations'], ['settings', 'Settings']];

export default function Account() {
  const { user, savedIds } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(t => t[0] === params.get('tab')) ? params.get('tab') : 'saved';
  return (
    <main className="wrap section">
      <div className="page-head">
        <div>
          <p className="sm muted" style={{ margin: '0 0 6px' }}>My account</p>
          <h1 className="h1">Hi, {user.name.split(' ')[0]}.</h1>
        </div>
        <Link to="/value" className="btn btn-primary">Value a car <Icon name="arrow" /></Link>
      </div>
      <div className="page-tabs" role="tablist">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'on' : ''}
            onClick={() => setParams({ tab: key }, { replace: true })}>
            {label}{key === 'saved' && <small>{savedIds.size}</small>}
          </button>
        ))}
      </div>
      {tab === 'saved' && <SavedCars />}
      {tab === 'history' && <History />}
      {tab === 'settings' && <Settings />}
    </main>
  );
}
