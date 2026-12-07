import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CarCard, CardSkeletons, Chips, ErrorNotice, Icon, Select } from '../components';
import { DEAL, money, number, useApi, useOptions } from '../lib';

const LIST_KEYS = ['deal', 'make', 'model', 'category', 'fuel', 'gearbox', 'drive'];
const SORTS = { deal: 'Best deal', price_asc: 'Lowest price', price_desc: 'Highest price', year_desc: 'Newest', mileage_asc: 'Lowest mileage' };
const PAGE_SIZE = 18;

function useFilters() {
  const [params, setParams] = useSearchParams();
  const list = k => (params.get(k) ? params.get(k).split(',') : []);
  const set = (changes, keepPage = false) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      const val = Array.isArray(v) ? v.join(',') : v;
      if (val === '' || val == null) next.delete(k); else next.set(k, val);
    }
    if (!keepPage) next.delete('page');
    setParams(next);
  };
  return { params, list, set };
}

function NumberInput({ label, value, onCommit, placeholder }) {
  const [draft, setDraft] = useState(value || '');
  useEffect(() => { setDraft(value || ''); }, [value]);
  const commit = () => draft !== (value || '') && onCommit(draft);
  return (
    <label className="field"><span>{label}</span>
      <input className="control" inputMode="numeric" placeholder={placeholder} value={draft}
        onChange={e => setDraft(e.target.value.replace(/[^0-9]/g, ''))} onBlur={commit} onKeyDown={e => e.key === 'Enter' && commit()} />
    </label>
  );
}

function Filters({ facets, f, open }) {
  const { options } = useOptions();
  const [allMakes, setAllMakes] = useState(false);
  const counts = key => Object.fromEntries((facets?.[key] || []).map(x => [x.value, x.count]));
  const makes = facets?.make || [];
  const selectedMakes = f.list('make');
  const shownMakes = allMakes ? makes : makes.filter((m, i) => i < 8 || selectedMakes.includes(m.value));
  const years = options ? Array.from({ length: 21 }, (_, i) => options.years[1] - i) : [];
  const toggle = (key, value) => {
    const cur = f.list(key);
    f.set({ [key]: cur.includes(value) ? cur.filter(v => v !== value) : [...cur, value] });
  };
  const chipOpts = key => (facets?.[key] || []).slice(0, 8).map(x => x.value);

  return (
    <aside className={`panel filters${open ? ' open' : ''}`} aria-label="Filters">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="title">Filters</span>
        <button className="text-btn" onClick={() => f.set(Object.fromEntries([...f.params.keys()].filter(k => k !== 'sort').map(k => [k, ''])))}>Clear all</button>
      </div>
      <hr />
      <div>
        <h3>Deal rating</h3>
        {['great', 'fair', 'high', 'check'].map(d => (
          <label key={d} className="check">
            <input type="checkbox" checked={f.list('deal').includes(d)} onChange={() => toggle('deal', d)} />
            {DEAL[d].label}<span className="count">{number(counts('deal')[d] || 0)}</span>
          </label>
        ))}
      </div>
      <hr />
      <div>
        <h3>Manufacturer</h3>
        {shownMakes.map(m => (
          <label key={m.value} className="check">
            <input type="checkbox" checked={selectedMakes.includes(m.value)} onChange={() => toggle('make', m.value)} />
            {m.value}<span className="count">{number(m.count)}</span>
          </label>
        ))}
        {makes.length > 8 && <button className="text-btn" style={{ marginTop: 6 }} onClick={() => setAllMakes(!allMakes)}>{allMakes ? 'Show fewer' : `Show all ${makes.length} makes`}</button>}
      </div>
      <hr />
      <div style={{ display: 'grid', gap: 10 }}>
        <h3>Price</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberInput label="From ($)" value={f.params.get('price_min')} onCommit={v => f.set({ price_min: v })} placeholder="0" />
          <NumberInput label="To ($)" value={f.params.get('price_max')} onCommit={v => f.set({ price_max: v })} placeholder="Any" />
        </div>
      </div>
      <hr />
      <div style={{ display: 'grid', gap: 10 }}>
        <h3>Production year</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <Select label="From" value={f.params.get('year_min') || ''} onChange={v => f.set({ year_min: v })} placeholder="Any">{years.map(y => <option key={y}>{y}</option>)}</Select>
          <Select label="To" value={f.params.get('year_max') || ''} onChange={v => f.set({ year_max: v })} placeholder="Any">{years.map(y => <option key={y}>{y}</option>)}</Select>
        </div>
        <Select label="Max mileage" value={f.params.get('mileage_max') || ''} onChange={v => f.set({ mileage_max: v })} placeholder="Any">
          {[50000, 100000, 150000, 200000, 300000].map(m => <option key={m} value={m}>Up to {number(m)} km</option>)}
        </Select>
      </div>
      {[['fuel', 'Fuel type'], ['gearbox', 'Gear box'], ['category', 'Body style'], ['drive', 'Drive wheels']].map(([key, label]) => (
        <div key={key} style={{ display: 'grid', gap: 18 }}>
          <hr />
          <div>
            <h3>{label}</h3>
            <Chips options={chipOpts(key)} value={f.list(key)} multi onChange={v => f.set({ [key]: v })} />
          </div>
        </div>
      ))}
    </aside>
  );
}

function Pager({ page, pages, go }) {
  if (pages <= 1) return null;
  const nums = [...new Set([1, page - 1, page, page + 1, pages])].filter(n => n >= 1 && n <= pages).sort((a, b) => a - b);
  const out = [];
  nums.forEach((n, i) => {
    if (i && n - nums[i - 1] > 1) out.push(<span key={'gap' + n} className="muted">…</span>);
    out.push(<button key={n} className={n === page ? 'on' : ''} aria-current={n === page ? 'page' : undefined} onClick={() => go(n)}>{n}</button>);
  });
  return (
    <nav className="pager" aria-label="Pages">
      <button aria-label="Previous page" disabled={page === 1} onClick={() => go(page - 1)}><Icon name="left" /></button>
      {out}
      <button aria-label="Next page" disabled={page === pages} onClick={() => go(page + 1)}><Icon name="right" /></button>
    </nav>
  );
}

export default function Browse() {
  const f = useFilters();
  const [q, setQ] = useState(f.params.get('q') || '');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const page = Number(f.params.get('page') || 1);
  const sort = f.params.get('sort') || 'deal';
  const query = new URLSearchParams(f.params);
  query.set('size', PAGE_SIZE);
  const { data, error, loading } = useApi('/cars?' + query);
  useEffect(() => { setQ(f.params.get('q') || ''); }, [f.params]);

  const tags = [];
  for (const k of LIST_KEYS) for (const v of f.list(k)) tags.push({ label: k === 'deal' ? DEAL[v]?.label : v, remove: () => f.set({ [k]: f.list(k).filter(x => x !== v) }) });
  const pmin = f.params.get('price_min'), pmax = f.params.get('price_max');
  if (pmin || pmax) tags.push({ label: `${pmin ? money(+pmin) : '$0'}–${pmax ? money(+pmax) : 'any'}`, remove: () => f.set({ price_min: '', price_max: '' }) });
  const ymin = f.params.get('year_min'), ymax = f.params.get('year_max');
  if (ymin || ymax) tags.push({ label: `${ymin || 'Any'}–${ymax || 'now'}`, remove: () => f.set({ year_min: '', year_max: '' }) });
  if (f.params.get('mileage_max')) tags.push({ label: `Under ${number(+f.params.get('mileage_max'))} km`, remove: () => f.set({ mileage_max: '' }) });
  if (f.params.get('q')) tags.push({ label: `“${f.params.get('q')}”`, remove: () => f.set({ q: '' }) });

  const items = data?.items || [];
  return (
    <main>
      <div className="searchbar">
        <form className="wrap" onSubmit={e => { e.preventDefault(); f.set({ q: q.trim() }); }} role="search">
          <label className="search-input">
            <Icon name="search" size={20} color="var(--muted)" />
            <span className="visually-hidden">Search a make or model</span>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search a make or model, like Elantra" />
          </label>
          <button className="btn btn-primary">Search</button>
        </form>
      </div>
      <div className="wrap browse">
        <Filters facets={data?.facets} f={f} open={filtersOpen} />
        <section aria-live="polite">
          <div className="results-head">
            <h1 className="h2 num">{data ? `${number(data.total)} cars` : 'Loading…'}</h1>
            <span className="sm muted">sorted by {SORTS[sort].toLowerCase()}</span>
            <button className="btn btn-outline btn-sm filter-toggle" onClick={() => setFiltersOpen(!filtersOpen)}><Icon name="sliders" /> Filters</button>
            <select className="control" aria-label="Sort" value={sort} onChange={e => f.set({ sort: e.target.value })}>
              {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>Sort: {v}</option>)}
            </select>
          </div>
          {tags.length > 0 && (
            <div className="applied">
              {tags.map(t => <button key={t.label} className="tag" onClick={t.remove} aria-label={`Remove filter ${t.label}`}>{t.label} <Icon name="x" size={14} /></button>)}
            </div>
          )}
          {error && <ErrorNotice error={error}>Couldn’t load cars. Is the API running?</ErrorNotice>}
          <div className="grid-3" style={{ opacity: loading && data ? 0.5 : 1, transition: 'opacity .15s' }}>
            {!data && !error && <CardSkeletons n={6} />}
            {data && items.length === 0 && (
              <div className="empty-state panel">
                <span className="h3">No cars match all of that.</span>
                <span className="muted">Try removing a filter or widening the price range.</span>
                <button className="btn btn-outline btn-sm" onClick={() => f.set(Object.fromEntries([...f.params.keys()].map(k => [k, ''])))}>Clear filters</button>
              </div>
            )}
            {items.slice(0, 6).map(c => <CarCard key={c.id} car={c} />)}
            {items.length > 6 && (
              <div className="sell-banner">
                <div><div className="h3">Got one of these to sell?</div><div className="sm">See what it’s worth before you list it.</div></div>
                <Link to="/value" className="btn btn-dark">Value my car <Icon name="arrow" /></Link>
              </div>
            )}
            {items.slice(6).map(c => <CarCard key={c.id} car={c} />)}
          </div>
          {data && <Pager page={page} pages={data.pages} go={n => { f.set({ page: n }, true); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
        </section>
      </div>
    </main>
  );
}
