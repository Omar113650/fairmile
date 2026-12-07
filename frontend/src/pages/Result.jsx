import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CarCard, DealBadge, ErrorNotice, Icon, RangeBar } from '../components';
import { EMPTY_CAR, loadCar, saveCar, toPayload } from '../carState';
import { api, km, money } from '../lib';
import { PhotoCredit } from './CarDetail';
import { useAuth } from '../auth';

function Factors({ factors }) {
  const items = factors.items.filter(i => Math.abs(i.amount) >= 10);
  const peak = Math.max(...items.map(i => Math.abs(i.amount)), 1);
  return (
    <div>
      {items.map(i => {
        const w = `${(Math.abs(i.amount) / peak) * 50}%`;
        return (
          <div key={i.feature} className="factor" title={`${i.feature}: ${i.amount > 0 ? '+' : '−'}${money(Math.abs(i.amount))}`}>
            <span>{i.feature}</span>
            <div className="track" aria-hidden="true">
              <div className="axis" />
              <div className={`bar ${i.amount >= 0 ? 'up' : 'down'}`} style={{ width: w }} />
            </div>
            <span className="amt num">{i.amount >= 0 ? '+' : '−'}{money(Math.abs(i.amount))}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function Result() {
  const navigate = useNavigate();
  const [car] = useState(loadCar);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [asking, setAsking] = useState('');

  const { user } = useAuth();
  const asked = useRef(false);
  useEffect(() => {
    if (!car.make || !car.model) { navigate('/value', { replace: true }); return; }
    if (asked.current) return; // React's dev double-run would otherwise log the valuation twice
    asked.current = true;
    api('/predict', { method: 'POST', body: JSON.stringify(toPayload(car)) }).then(setResult).catch(setError);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return (
    <main className="wrap section" style={{ display: 'grid', gap: 16, justifyItems: 'start' }}>
      <ErrorNotice error={error}>We couldn’t price this car.</ErrorNotice>
      <Link to="/value?step=1" className="btn btn-outline">Check my answers</Link>
    </main>
  );
  if (!result) return (
    <main>
      <section className="dark result-hero"><div className="wrap"><div><p className="faint">Checking about 15,000 listings…</p><div className="skeleton" style={{ height: 80, width: 320, opacity: .2 }} /></div></div></section>
    </main>
  );

  const ask = Number(asking);
  let verdict = null;
  if (ask > 0) {
    const deal = ask < result.price * 0.4 ? 'check' : ask < result.low ? 'great' : ask > result.high ? 'high' : 'fair';
    const text = deal === 'check' ? 'Too low to be a real asking price' : deal === 'great' ? `${money(result.low - ask)} below the fair range`
      : deal === 'high' ? `${money(ask - result.high)} above the fair range` : 'Inside the fair range';
    verdict = { deal, text };
  }
  const min = Math.min(result.low, ask || Infinity) * 0.85, max = Math.max(result.high, ask || 0) * 1.1;
  const name = `${car.year} ${car.make} ${car.model}`;

  return (
    <main>
      <section className="dark result-hero">
        <div className="wrap">
          <div style={{ display: 'grid', gap: 16 }}>
            <span className="sm faint">{[name, car.mileage ? km(Number(car.mileage)) : null, car.gearbox].filter(Boolean).join(' · ')}</span>
            <div><div className="h3">Worth about</div><div className="display num" style={{ color: 'var(--plate)' }}>{money(result.price)}</div></div>
            <div style={{ maxWidth: 600 }}>
              <RangeBar low={result.low} high={result.high} value={ask > 0 ? ask : null} min={min} max={max} />
              <div className="range-labels"><span className="faint">Fair range</span><b className="num">{money(result.low)} to {money(result.high)}</b></div>
            </div>
          </div>
          <div className="ask-card">
            <span className="title">Got an asking price?</span>
            <span className="sm muted">Type it in and we’ll tell you how it compares.</span>
            <label className="field"><span>Asking price</span>
              <div className="with-unit"><input className="control" inputMode="numeric" placeholder="e.g. 13950" value={asking}
                onChange={e => setAsking(e.target.value.replace(/[^0-9]/g, ''))} /><em>USD</em></div>
            </label>
            <div aria-live="polite" style={{ minHeight: 30, display: 'flex', alignItems: 'center', gap: 10 }}>
              {verdict ? <><DealBadge deal={verdict.deal} /><span className="sm b">{verdict.text}</span></> : <span className="xs muted">The marker on the range bar moves as you type.</span>}
            </div>
          </div>
        </div>
      </section>

      <div className="wrap result-grid">
        <section className="panel" style={{ padding: 24, display: 'grid', gap: 12, alignContent: 'start' }}>
          <h2 className="h3">What moved this price</h2>
          <p className="sm muted" style={{ margin: 0 }}>
            A typical listing is worth about {money(result.factors.base)}. This is how each detail of your car pushed the estimate up or down from there.
          </p>
          <Factors factors={result.factors} />
        </section>
        <section className="panel" style={{ padding: 24, display: 'grid', gap: 12, alignContent: 'start' }}>
          <h2 className="h3">How sure are we?</h2>
          <p className="sm" style={{ margin: 0 }}>When we tested the model on cars it had never seen, it was off by about {money(result.typical_error)} on average. That’s why you get a range, not just one number.</p>
          <hr style={{ border: 0, borderTop: '1px solid var(--line)', width: '100%', margin: 0 }} />
          <p className="sm muted" style={{ margin: 0 }}>Accident history, service records and the car’s condition aren’t in our data, so have it looked at in person.</p>
          {result.valuation_id
            ? <div className="ok-note">Saved to <Link className="link" to="/account?tab=history">your valuations</Link>.</div>
            : !user && <p className="sm" style={{ margin: 0 }}><Link className="link" to="/register?next=/account?tab=history">Create a free account</Link> to keep a history of your valuations.</p>}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
            <Link to="/value?step=1" className="btn btn-outline btn-sm">Edit answers</Link>
            <button className="btn btn-outline btn-sm" onClick={() => { saveCar(EMPTY_CAR); navigate('/value'); }}>Start over</button>
          </div>
          {result.image && <><div className="detail-photo" style={{ backgroundImage: `url(${result.image})`, marginTop: 8 }} /><PhotoCredit credit={result.image_credit} /></>}
        </section>
      </div>

      <section className="wrap" style={{ paddingBottom: 72 }}>
        <div className="section-head">
          <h2 className="h2">Similar cars for sale</h2>
          <Link className="link" to={`/browse?make=${encodeURIComponent(car.make)}&model=${encodeURIComponent(car.model)}`}>See all {result.similar_total || ''} in Browse <Icon name="arrow" size={16} /></Link>
        </div>
        {result.similar.length ? <div className="grid-4">{result.similar.map(c => <CarCard key={c.id} car={c} />)}</div>
          : <p className="muted">No {car.make} {car.model} from around {car.year} is listed right now.</p>}
      </section>
    </main>
  );
}
