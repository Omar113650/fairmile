import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CarCard, CardSkeletons, DealBadge, Icon, RangeBar, Select } from '../components';
import { EMPTY_CAR, saveCar } from '../carState';
import { money, useApi, useOptions } from '../lib';

const STYLES = [
  ['Sedan', '/img/sedan.jpg'], ['Jeep', '/img/jeep.jpg'], ['Hatchback', '/img/hatchback.jpg'], ['Coupe', '/img/coupe.jpg'],
];

function SearchPanel() {
  const { options } = useOptions();
  const navigate = useNavigate();
  const [tab, setTab] = useState('value');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [mileage, setMileage] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const models = options?.makes.find(m => m.name === make)?.models || [];
  const years = options ? Array.from({ length: options.years[1] - options.years[0] + 1 }, (_, i) => options.years[1] - i) : [];

  function submit(e) {
    e.preventDefault();
    if (tab === 'value') {
      saveCar({ ...EMPTY_CAR, make, model, year, mileage });
      navigate('/value');
    } else {
      const p = new URLSearchParams();
      if (make) p.set('make', make);
      if (model) p.set('model', model);
      if (year) p.set('year_min', year);
      if (maxPrice) p.set('price_max', maxPrice);
      navigate('/browse?' + p);
    }
  }

  return (
    <div className="search-panel">
      <form className="wrap panel" onSubmit={submit}>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'value'} className={tab === 'value' ? 'on' : ''} onClick={() => setTab('value')}>Value your car</button>
          <button type="button" role="tab" aria-selected={tab === 'browse'} className={tab === 'browse' ? 'on' : ''} onClick={() => setTab('browse')}>Browse market</button>
        </div>
        <div className="search-row">
          <Select label="Manufacturer" value={make} onChange={v => { setMake(v); setModel(''); }} placeholder="Any make">
            {options?.makes.map(m => <option key={m.name} value={m.name}>{m.name}</option>)}
          </Select>
          <Select label="Model" value={model} onChange={setModel} placeholder={make ? 'Any model' : 'Pick a make first'} disabled={!make}>
            {models.map(m => <option key={m.name} value={m.name}>{m.name}</option>)}
          </Select>
          <Select label={tab === 'value' ? 'Production year' : 'From year'} value={year} onChange={setYear} placeholder="Year">
            {years.map(y => <option key={y}>{y}</option>)}
          </Select>
          {tab === 'value' ? (
            <label className="field"><span>Mileage</span>
              <div className="with-unit"><input className="control" inputMode="numeric" placeholder="e.g. 120000" value={mileage} onChange={e => setMileage(e.target.value.replace(/[^0-9]/g, ''))} /><em>km</em></div>
            </label>
          ) : (
            <Select label="Max price" value={maxPrice} onChange={setMaxPrice} placeholder="No limit">
              {[5000, 10000, 15000, 20000, 30000, 50000].map(p => <option key={p} value={p}>{money(p)}</option>)}
            </Select>
          )}
          <button className="btn btn-primary" type="submit">{tab === 'value' ? 'Get my price' : 'Show cars'} <Icon name="arrow" /></button>
        </div>
      </form>
    </div>
  );
}

function CompareExample() {
  const pick = useApi('/cars?deal=high&year_min=2014&price_min=12000&sort=year_desc&size=1');
  const id = pick.data?.items[0]?.id;
  const { data } = useApi(id ? `/cars/${id}` : null);
  if (!data) return <div className="compare skeleton" style={{ minHeight: 300 }} />;
  const over = data.price - data.range.high;
  const min = Math.min(data.range.low, data.price) * 0.9, max = Math.max(data.range.high, data.price) * 1.05;
  return (
    <Link to={`/cars/${data.id}`} className="compare" aria-label={`Example: ${data.title}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <span className="title">{data.title}</span><DealBadge deal={data.deal} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
        <div><div className="xs faint">Asking price</div><div className="h2 num">{money(data.price)}</div></div>
        <div><div className="xs faint">Worth about</div><div className="h2 num" style={{ color: 'var(--plate)' }}>{money(data.fair_value)}</div></div>
      </div>
      <div>
        <RangeBar low={data.range.low} high={data.range.high} value={data.price} min={min} max={max} />
        <div className="range-labels faint"><span>{money(data.range.low)}</span><span>Fair range</span><span>{money(data.range.high)}</span></div>
      </div>
      <p className="sm" style={{ margin: 0 }}>{money(over)} above the top of the fair range. Worth a conversation before you pay.</p>
    </Link>
  );
}

export default function Home() {
  const deals = useApi('/cars?deal=great&year_min=2012&sort=year_desc&size=4');
  return (
    <main>
      <div className="hero-wrap">
        <section className="hero">
          <div className="wrap">
            <h1 className="display">What’s that car<br />really worth?</h1>
            <p>Check any used car against about 19,000 real listings before you pay, or before you put a price on your own.</p>
          </div>
        </section>
        <SearchPanel />
      </div>

      <section className="wrap" style={{ padding: '40px 0 28px' }}>
        <div className="section-head">
          <h2 className="h2">Shop by body style</h2>
          <Link to="/browse" className="link">All body styles</Link>
        </div>
        <div className="grid-4">
          {STYLES.map(([name, img]) => (
            <Link key={name} to={`/browse?category=${name}`} className="tile" style={{ backgroundImage: `url(${img})` }}>
              <span className="h3">{name}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="wrap" style={{ padding: '44px 0 72px' }}>
        <div className="section-head">
          <div><h2 className="h2">Priced under what they’re worth</h2><p className="sm muted" style={{ margin: '4px 0 0' }}>Listings our model values above their asking price.</p></div>
          <Link to="/browse?deal=great" className="link">See every deal</Link>
        </div>
        <div className="grid-4">
          {deals.data ? deals.data.items.map(c => <CarCard key={c.id} car={c} />) : <CardSkeletons />}
        </div>
      </section>

      <section className="dark section">
        <div className="wrap how">
          <div>
            <h2 className="h1">Three short steps.<br />One honest number.</h2>
            <ol className="steps-list">
              {['Tell us the make, model and year.', 'Add mileage, engine and fuel type.', 'Finish with gearbox, drive and extras.'].map((s, i) => (
                <li key={s}><span className="step-num">{i + 1}</span>{s}</li>
              ))}
            </ol>
            <Link to="/value" className="btn btn-primary">Value my car <Icon name="arrow" /></Link>
          </div>
          <CompareExample />
        </div>
      </section>

      <section className="wrap section split">
        <div style={{ background: 'var(--plate)' }}>
          <h2 className="h2">Buying?</h2>
          <p style={{ margin: 0 }}>Every listing shows its fair value, so you know before you call the seller whether the asking price holds up.</p>
          <Link to="/browse" className="btn btn-dark" style={{ marginTop: 8 }}>Browse market <Icon name="arrow" /></Link>
        </div>
        <div className="panel">
          <h2 className="h2">Selling?</h2>
          <p style={{ margin: 0 }}>Price it to sell without leaving money on the table. Takes about a minute.</p>
          <Link to="/value" className="btn btn-dark" style={{ marginTop: 8 }}>Value your car <Icon name="arrow" /></Link>
        </div>
      </section>
    </main>
  );
}
