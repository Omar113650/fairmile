import { useSearchParams } from 'react-router-dom';
import { BarList, Columns, LineChart, TableView } from '../charts';
import { ErrorNotice, Select } from '../components';
import { compactMoney, money, number, useApi, useOptions } from '../lib';

const pct = v => `${Math.round(v * 100)}%`;

function Panel({ title, sub, children, style, id }) {
  return (
    <section className="panel chart-panel" style={style} id={id}>
      <div><h2 className="h3">{title}</h2>{sub && <p className="sm muted" style={{ margin: '2px 0 0' }}>{sub}</p>}</div>
      {children}
    </section>
  );
}

export default function Dashboard() {
  const { options } = useOptions();
  const [params, setParams] = useSearchParams();
  const make = params.get('make') || '', ymin = params.get('year_min') || '', ymax = params.get('year_max') || '';
  const q = new URLSearchParams(Object.entries({ make, year_min: ymin, year_max: ymax }).filter(([, v]) => v));
  const { data: s, error } = useApi('/stats?' + q);
  const setF = (k, v) => { const n = new URLSearchParams(params); v ? n.set(k, v) : n.delete(k); setParams(n); };
  const years = options ? Array.from({ length: options.years[1] - options.years[0] + 1 }, (_, i) => options.years[1] - i) : [];

  return (
    <main className="wrap" style={{ paddingBottom: 72 }}>
      <div className="dash-head">
        <div style={{ marginRight: 'auto' }}>
          <h1 className="h1">Market data</h1>
          <p className="muted" style={{ margin: 0 }}>What about 19,000 used car listings tell us{make ? ` about ${make}` : ''}.</p>
        </div>
        <Select label="Manufacturer" value={make} onChange={v => setF('make', v)} placeholder="All makes">
          {options?.makes.map(m => <option key={m.name}>{m.name}</option>)}
        </Select>
        <Select label="From year" value={ymin} onChange={v => setF('year_min', v)} placeholder="Any">{years.map(y => <option key={y}>{y}</option>)}</Select>
        <Select label="To year" value={ymax} onChange={v => setF('year_max', v)} placeholder="Any">{years.map(y => <option key={y}>{y}</option>)}</Select>
      </div>

      {error && <ErrorNotice error={error}>Couldn’t load the statistics.</ErrorNotice>}
      {!s && !error && <div className="kpis">{[0, 1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 120 }} />)}</div>}
      {s?.empty && <p className="muted">No listings match those filters.</p>}
      {s && !s.empty && <>
        <div className="kpis">
          <div className="panel kpi"><span className="sm muted">Median price</span><span className="h1 num">{money(s.kpis.median_price)}</span><span className="xs muted">Half of these cars sit below this</span></div>
          <div className="panel kpi"><span className="sm muted">Median mileage</span><span className="h1 num">{number(Math.round(s.kpis.median_mileage / 1000) * 1000)} km</span><span className="xs muted">Where the seller stated it</span></div>
          <div className="panel kpi"><span className="sm muted">Most common year</span><span className="h1 num">{s.kpis.common_year}</span><span className="xs muted">{s.kpis.models.toLocaleString()} different models</span></div>
          <div className="panel kpi"><span className="sm muted">Listings</span><span className="h1 num">{number(s.kpis.listings)}</span><span className="xs muted">After cleaning, from {number(s.clean_log.raw_rows)} raw rows</span></div>
        </div>

        <div className="dash-row" style={{ gridTemplateColumns: '1.6fr 1fr' }}>
          <Panel title="Newer cars hold far more value" sub="Median price by production year (hover for numbers)">
            {s.price_by_year.length > 1
              ? <LineChart data={s.price_by_year} x={d => d.year} y={d => d.median} format={compactMoney} label="Median price by production year" />
              : <p className="muted">Not enough years to draw a line.</p>}
            <TableView rows={s.price_by_year} columns={[['Year', d => d.year], ['Median price', d => money(d.median)], ['Cars', d => number(d.count)]]} />
          </Panel>
          <Panel title="Who’s selling" sub="Listings by manufacturer">
            <BarList data={s.makes} label={d => d.label} value={d => d.count} format={number} highlightFirst note={d => `${d.label}: ${number(d.count)} cars, median ${money(d.median)}`} />
          </Panel>
        </div>

        <div className="dash-row" style={{ gridTemplateColumns: '1.6fr 1fr' }}>
          <Panel title="Every 50,000 km costs you" sub="Median price by mileage">
            <Columns data={s.mileage_bands} label={d => d.label} value={d => d.median} format={compactMoney} note={d => `${d.label} km: ${money(d.median)} median from ${number(d.count)} cars`} />
          </Panel>
          <Panel title="Fuel type" sub="Share of listings">
            <BarList data={s.fuel} label={d => d.label} value={d => d.share} format={pct} note={d => `${number(d.count)} cars`} />
            <h3 className="title" style={{ marginTop: 8 }}>Gear box</h3>
            <BarList data={s.gearbox} label={d => d.label} value={d => d.share} format={pct} note={d => `${number(d.count)} cars`} />
          </Panel>
        </div>

      </>}
    </main>
  );
}
