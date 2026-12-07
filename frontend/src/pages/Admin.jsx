import { useEffect, useState } from 'react';
import { useAuth } from '../auth';
import { ErrorNotice, Icon } from '../components';
import { api, money, number } from '../lib';

const when = t => (t ? new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

function Kpi({ label, value, note }) {
  return (
    <div className="panel kpi">
      <span className="sm muted">{label}</span>
      <span className="h2 num">{value}</span>
      {note && <span className="xs muted">{note}</span>}
    </div>
  );
}

export default function Admin() {
  const { user: me } = useAuth();
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);
  const [rowError, setRowError] = useState('');
  const [query, setQuery] = useState('');

  const load = () => Promise.all([api('/admin/overview'), api('/admin/users')])
    .then(([o, u]) => { setOverview(o); setUsers(u); })
    .catch(setError);
  useEffect(() => { load(); }, []);

  const update = async (u, change) => {
    setRowError('');
    try {
      const fresh = await api(`/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify(change) });
      setUsers(list => list.map(x => (x.id === u.id ? { ...x, ...fresh } : x)));
      api('/admin/overview').then(setOverview).catch(() => {});
    } catch (e) { setRowError(e.message); }
  };
  const remove = async u => {
    if (!window.confirm(`Delete ${u.name} (${u.email})? Their saved cars and valuations are deleted too. This can’t be undone.`)) return;
    setRowError('');
    try {
      await api(`/admin/users/${u.id}`, { method: 'DELETE' });
      setUsers(list => list.filter(x => x.id !== u.id));
      api('/admin/overview').then(setOverview).catch(() => {});
    } catch (e) { setRowError(e.message); }
  };

  if (error) return <main className="wrap section"><ErrorNotice error={error}>We couldn’t load the admin data.</ErrorNotice></main>;
  if (!overview || !users) return <main className="wrap section"><div className="skeleton" style={{ height: 420 }} /></main>;

  const q = query.trim().toLowerCase();
  const shown = q ? users.filter(u => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)) : users;

  return (
    <main className="wrap section" style={{ display: 'grid', gap: 28, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <p className="sm muted" style={{ margin: '0 0 6px', display: 'flex', gap: 8, alignItems: 'center' }}><Icon name="shield" size={16} /> Admin</p>
          <h1 className="h1">People and activity</h1>
        </div>
      </div>

      <div className="kpis">
        <Kpi label="Accounts" value={number(overview.users)} note={`${overview.new_this_week} new this week`} />
        <Kpi label="Admins" value={number(overview.admins)} />
        <Kpi label="Valuations run" value={number(overview.valuations)} note={`${overview.valuations_this_week} this week`} />
        <Kpi label="Cars saved" value={number(overview.saved)} />
      </div>

      <section className="panel">
        <div style={{ padding: '20px 20px 12px', display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'end' }}>
          <div>
            <h2 className="h3">Accounts</h2>
            <p className="sm muted" style={{ margin: 0 }}>Changing a role or disabling an account signs that person out straight away.</p>
          </div>
          <label className="field" style={{ width: 260 }}>
            <span className="visually-hidden">Search accounts</span>
            <input className="control" placeholder="Search name or email" value={query} onChange={e => setQuery(e.target.value)} style={{ height: 42 }} />
          </label>
        </div>
        {rowError && <div className="notice" role="alert" style={{ margin: '0 20px 12px' }}>{rowError}</div>}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Saved</th><th>Valuations</th><th>Joined</th><th>Last sign-in</th><th><span className="visually-hidden">Actions</span></th></tr>
            </thead>
            <tbody>
              {shown.map(u => {
                const self = u.id === me.id;
                return (
                  <tr key={u.id}>
                    <td className="b">{u.name}{self && <span className="xs muted"> (you)</span>}</td>
                    <td>{u.email}</td>
                    <td>
                      <select className="control" value={u.role} disabled={self} aria-label={`Role for ${u.name}`}
                        onChange={e => update(u, { role: e.target.value })}>
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td>
                      <span className={`badge ${u.active ? 'badge-great' : 'role-off'}`}>{u.active ? 'Active' : 'Disabled'}</span>
                    </td>
                    <td className="num">{u.saved}</td>
                    <td className="num">{u.valuations}</td>
                    <td className="sm muted">{when(u.created_at)}</td>
                    <td className="sm muted">{when(u.last_login)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {!self && (
                        <>
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => update(u, { active: !u.active })}>
                            {u.active ? 'Disable' : 'Enable'}
                          </button>{' '}
                          <button type="button" className="icon-btn" style={{ display: 'inline-grid', verticalAlign: 'middle' }}
                            onClick={() => remove(u)} aria-label={`Delete ${u.name}`} title="Delete account"><Icon name="trash" /></button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!shown.length && <tr><td colSpan={9} className="muted">No accounts match “{query}”.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div style={{ padding: '20px 20px 8px' }}>
          <h2 className="h3">Latest valuations</h2>
        </div>
        {overview.recent.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Car</th><th>Estimate</th><th>By</th><th>When</th></tr></thead>
              <tbody>
                {overview.recent.map(v => (
                  <tr key={v.id}>
                    <td className="b">{v.car.year} {v.car.make} {v.car.model}</td>
                    <td className="num">{money(v.price)}</td>
                    <td>{v.user} <span className="xs muted">{v.email}</span></td>
                    <td className="sm muted">{when(v.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted" style={{ padding: '0 20px 20px', margin: 0 }}>Nobody has run a valuation while signed in yet.</p>}
      </section>
    </main>
  );
}
