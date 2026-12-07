import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { SaveButton, useAuth } from './auth';
import { DEAL, engine, km, money } from './lib';

const PATHS = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
  x: <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>,
  left: <path d="m15 6-6 6 6 6" />,
  right: <path d="m9 6 6 6-6 6" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 8h.01" /></>,
  check: <path d="m5 12 5 5L20 7" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
  out: <><path d="M15 4h4v16h-4" /><path d="M10 17l5-5-5-5" /><path d="M15 12H3" /></>,
  shield: <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" />,
  trash: <><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13" /><path d="M9 7V4h6v3" /></>,
  sliders: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
};
export function Icon({ name, size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
      {PATHS[name]}
    </svg>
  );
}

export function Logo() {
  return <Link to="/" className="logo" aria-label="Fairmile home"><span className="plate">FM·26</span>Fairmile</Link>;
}

export function Nav() {
  const { user, isAdmin, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const menu = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = e => { if (!menu.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const initials = user?.name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <header className="nav">
      <div className="wrap">
        <Logo />
        <nav className="nav-links" aria-label="Main">
          <NavLink to="/browse">Browse market</NavLink>
          <NavLink to="/value">Value your car</NavLink>
          <NavLink to="/dashboard">Market data</NavLink>
        </nav>
        <div className="nav-end">
          {user ? (
            <div className="account-menu" ref={menu}>
              <button type="button" className="avatar-btn" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="menu">
                <span className="avatar">{initials}</span>
                <span className="avatar-name">{user.name.split(' ')[0]}</span>
              </button>
              {open && (
                <div className="menu" role="menu" onClick={() => setOpen(false)}>
                  <div className="menu-head"><b>{user.name}</b><span className="xs muted">{user.email}</span></div>
                  <Link role="menuitem" to="/account"><Icon name="user" size={16} /> My account</Link>
                  <Link role="menuitem" to="/account?tab=saved"><Icon name="check" size={16} /> Saved cars</Link>
                  {isAdmin && <Link role="menuitem" to="/admin"><Icon name="shield" size={16} /> Admin</Link>}
                  <button role="menuitem" type="button" onClick={() => { logout(); navigate('/'); }}><Icon name="out" size={16} /> Sign out</button>
                </div>
              )}
            </div>
          ) : (
            <Link to="/login" className="nav-signin">Sign in</Link>
          )}
          <Link to="/value" className="btn btn-dark">Value my car <Icon name="arrow" /></Link>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <div className="footer-top">
          <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
            <Logo />
            <p style={{ maxWidth: 340, margin: 0 }}>A fair number for every used car. Built by three students who got tired of guessing.</p>
          </div>
          <div><h4>Buy</h4><ul><li><Link to="/browse">Browse market</Link></li><li><Link to="/browse?deal=great">Great deals</Link></li><li><Link to="/browse?category=Sedan">Sedans</Link></li><li><Link to="/browse?category=Jeep">Jeeps</Link></li></ul></div>
          <div><h4>Sell</h4><ul><li><Link to="/value">Value your car</Link></li><li><Link to="/account">My account</Link></li></ul></div>
          <div><h4>Data</h4><ul><li><Link to="/dashboard">Market data</Link></li><li><a href="https://www.kaggle.com/datasets/deepcontractor/car-price-prediction-challenge" target="_blank" rel="noreferrer">Kaggle dataset</a></li></ul></div>
        </div>
        <div className="footer-bottom">
          <span>Estimates only, not an offer to buy. Prices come from a model trained on about 19,000 listings.</span>
          <span>Omar Ayman · Omar Ashraf · Omar Abdullah</span>
        </div>
      </div>
    </footer>
  );
}

export function DealBadge({ deal }) {
  const d = DEAL[deal];
  return d ? <span className={`badge ${d.cls}`}>{d.label}</span> : null;
}

export function CarCard({ car }) {
  const exact = car.image_credit?.exact;
  return (
    <article className="card">
      <div className="card-photo" style={{ backgroundImage: car.image ? `url(${car.image})` : undefined }}>
        {car.image && !exact && <span className="tag-note">Photo: {car.image_credit.shows.replace(' | ', ' ')}</span>}
        <SaveButton carId={car.id} />
      </div>
      <div className="card-body">
        <DealBadge deal={car.deal} />
        <h3 className="title"><Link to={`/cars/${car.id}`} className="card-link">{car.title}</Link></h3>
        <span className="sm muted">{[engine(car.engine, car.turbo), car.fuel, car.gearbox].filter(Boolean).join(' · ')}</span>
        <span className="sm muted">{km(car.mileage)}</span>
        <div className="card-gap" />
        <div className="card-foot">
          <span className="price num">{money(car.price)}</span>
          <span className="xs muted num">Fair value {money(car.fair_value)}</span>
        </div>
      </div>
    </article>
  );
}

export function CardSkeletons({ n = 4 }) {
  return Array.from({ length: n }, (_, i) => <div key={i} className="skeleton" style={{ height: 380 }} />);
}

export function Select({ label, value, onChange, children, placeholder, invalid, ...rest }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select className={`control${value === '' || value == null ? ' empty' : ''}${invalid ? ' invalid' : ''}`} value={value ?? ''} onChange={e => onChange(e.target.value)} {...rest}>
        {placeholder && <option value="">{placeholder}</option>}
        {children}
      </select>
    </label>
  );
}

export function Chips({ label, options, value, onChange, multi = false, counts }) {
  const isOn = o => (multi ? value.includes(o) : value === o);
  const toggle = o => onChange(multi ? (isOn(o) ? value.filter(v => v !== o) : [...value, o]) : o);
  return (
    <div className="field" role="group" aria-label={label}>
      {label && <span>{label}</span>}
      <div className="chips">
        {options.map(o => {
          const val = typeof o === 'object' ? o.value : o;
          const text = typeof o === 'object' ? o.label : o;
          return (
            <button type="button" key={val} className={`chip${isOn(val) ? ' on' : ''}`} aria-pressed={isOn(val)} onClick={() => toggle(val)}>
              {text}{counts && counts[val] != null && <small>{counts[val]}</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function RangeBar({ low, high, value, min, max, light }) {
  const pos = v => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
  return (
    <div className={`range-bar${light ? ' light' : ''}`} role="img" aria-label={`Fair range ${money(low)} to ${money(high)}${value ? `, marker at ${money(value)}` : ''}`}>
      <div className="fill" style={{ left: pos(low), width: `calc(${pos(high)} - ${pos(low)})` }} />
      {value != null && <div className="mark" style={{ left: pos(value) }} />}
    </div>
  );
}

export function ErrorNotice({ error, children }) {
  return <div className="notice" role="alert">{children || 'Something went wrong.'} {error?.message && <span>({error.message})</span>}</div>;
}
