import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Chips, ErrorNotice, Icon, Select } from '../components';
import { EMPTY_CAR, loadCar, saveCar, withModelDefaults } from '../carState';
import { km, photoFor, useOptions } from '../lib';

const STEPS = ['The car', 'Usage and engine', 'Drive and extras'];
const YES_NO = [{ value: true, label: 'Yes' }, { value: false, label: 'No' }];

function check(step, car) {
  const e = {};
  if (step === 1) {
    if (!car.make) e.make = 'Pick a manufacturer.';
    if (!car.model) e.model = 'Pick a model.';
    if (!car.year) e.year = 'Pick the production year.';
    if (!car.category) e.category = 'Pick a body style.';
  }
  if (step === 2) {
    const m = Number(car.mileage);
    if (car.mileage !== '' && (m < 0 || m > 1500000)) e.mileage = 'That mileage looks off. Use kilometres, like 120000.';
    const en = Number(car.engine);
    if (!car.engine || en < 0.4 || en > 8) e.engine = 'Engine volume is between 0.4 and 8.0 litres.';
    if (!car.cylinders) e.cylinders = 'Pick the number of cylinders.';
    if (!car.fuel) e.fuel = 'Pick a fuel type.';
  }
  if (step === 3) {
    if (!car.gearbox) e.gearbox = 'Pick a gear box.';
    if (!car.drive) e.drive = 'Pick the drive wheels.';
  }
  return e;
}

function Stepper({ step, goTo }) {
  return (
    <ol className="stepper" style={{ listStyle: 'none', padding: 0 }}>
      {STEPS.map((s, i) => {
        const n = i + 1, state = n < step ? 'done' : n === step ? 'now' : 'todo';
        return [
          <li key={s}>
            <button type="button" className={`s ${state}`} disabled={state !== 'done'} onClick={() => goTo(n)} aria-current={state === 'now' ? 'step' : undefined}>
              <span className="n">{state === 'done' ? '✓' : n}</span>{s}
            </button>
          </li>,
          i < 2 && <li key={s + 'line'} className={`line${n < step ? ' done' : ''}`} aria-hidden="true" />,
        ];
      })}
    </ol>
  );
}

function Summary({ car, options }) {
  const photo = photoFor(options, car.make, car.model, car.category);
  const rows = [
    ['Make', car.make], ['Model', car.model], ['Year', car.year], ['Body', car.category],
    ['Mileage', car.mileage ? km(Number(car.mileage)) : ''], ['Engine', car.engine ? `${car.engine} L${car.turbo ? ' Turbo' : ''}, ${car.cylinders} cyl` : ''],
    ['Fuel', car.fuel], ['Gear box', car.gearbox],
  ];
  return (
    <aside className="panel summary" aria-label="Your car so far">
      <div className="summary-photo" style={{ backgroundImage: photo ? `url(${photo})` : undefined }} />
      <div style={{ padding: '18px 0 8px' }}>
        <h2 className="title" style={{ padding: '0 18px 8px' }}>Your car so far</h2>
        <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={v ? '' : 'none'}>{v || '—'}</dd></div>)}</dl>
        <p className="xs muted" style={{ display: 'flex', gap: 8, padding: '10px 18px 8px', margin: 0 }}>
          <Icon name="info" size={18} /> Only what you fill in here is used. No photo or plate number needed.
        </p>
      </div>
    </aside>
  );
}

export default function Value() {
  const { options, error } = useOptions();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const step = Math.min(3, Math.max(1, Number(params.get('step') || 1)));
  const [car, setCar] = useState(loadCar);
  const [errors, setErrors] = useState({});
  const [filled, setFilled] = useState(false);

  useEffect(() => { saveCar(car); }, [car]);
  // A model picked on the home page arrives without details; fill them in once options load.
  useEffect(() => {
    if (options && car.model && !car.fuel) { setCar(c => withModelDefaults(c, options)); setFilled(true); }
  }, [options]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = patch => { setCar(c => ({ ...c, ...patch })); setErrors(e => { const n = { ...e }; Object.keys(patch).forEach(k => delete n[k]); return n; }); };
  const goTo = n => { setErrors({}); setParams({ step: n }); window.scrollTo(0, 0); };
  function next() {
    const e = check(step, car);
    setErrors(e);
    if (Object.keys(e).length) return;
    if (step < 3) goTo(step + 1);
    else navigate('/value/result');
  }

  if (error) return <main className="wrap section"><ErrorNotice error={error}>Couldn’t load the car list. Is the API running?</ErrorNotice></main>;
  const makes = options?.makes || [];
  const models = makes.find(m => m.name === car.make)?.models || [];
  const years = options ? Array.from({ length: options.years[1] - options.years[0] + 1 }, (_, i) => options.years[1] - i) : [];

  const titles = [
    ['Start with the basics', 'Pick the car as it appears on its papers.'],
    ['How has it been used?', 'Mileage and engine size both move the price, so check the dash.'],
    ['Last few details', 'Nearly there. These fine-tune the estimate.'],
  ][step - 1];

  return (
    <main className="wrap" style={{ paddingTop: 36 }}>
      <Stepper step={step} goTo={goTo} />
      <div className="wizard" style={{ paddingTop: 0 }}>
        <form className="panel form-card" onSubmit={e => { e.preventDefault(); next(); }} noValidate>
          <div><h1 className="h1">{titles[0]}</h1><p className="muted" style={{ margin: '4px 0 0' }}>{titles[1]}</p></div>

          {step === 1 && (
            <div className="form-grid">
              <div className="field">
                <Select label="Manufacturer" value={car.make} placeholder="Choose make" invalid={errors.make}
                  onChange={v => { set({ ...EMPTY_CAR, make: v, mileage: car.mileage }); setFilled(false); }}>
                  {makes.map(m => <option key={m.name} value={m.name}>{m.name}</option>)}
                </Select>
                {errors.make && <span className="error">{errors.make}</span>}
              </div>
              <div className="field">
                <Select label="Model" value={car.model} placeholder={car.make ? 'Choose model' : 'Pick a make first'} disabled={!car.make} invalid={errors.model}
                  onChange={v => { setCar(c => withModelDefaults({ ...EMPTY_CAR, make: c.make, model: v, year: c.year, mileage: c.mileage, color: c.color }, options)); setErrors({}); setFilled(true); }}>
                  {models.map(m => <option key={m.name} value={m.name}>{m.name} ({m.count})</option>)}
                </Select>
                {errors.model && <span className="error">{errors.model}</span>}
              </div>
              <div className="field">
                <Select label="Production year" value={car.year} placeholder="Choose year" invalid={errors.year} onChange={v => set({ year: v })}>
                  {years.map(y => <option key={y}>{y}</option>)}
                </Select>
                {errors.year && <span className="error">{errors.year}</span>}
              </div>
              <Select label="Color" value={car.color} placeholder="Choose color" onChange={v => set({ color: v })}>
                {options?.colors.map(c => <option key={c}>{c}</option>)}
              </Select>
              <div className="full field">
                <Chips label="Body style" options={options?.categories || []} value={car.category} onChange={v => set({ category: v })} />
                {errors.category && <span className="error">{errors.category}</span>}
              </div>
              {filled && car.model && <p className="full xs muted" style={{ margin: 0 }}>We filled in the most common version of the {car.make} {car.model}. Change anything that’s different on the next steps.</p>}
            </div>
          )}

          {step === 2 && (
            <div className="form-grid">
              <label className="field"><span>Mileage</span>
                <div className="with-unit"><input className={`control${errors.mileage ? ' invalid' : ''}`} inputMode="numeric" placeholder="e.g. 120000" autoFocus
                  value={car.mileage} onChange={e => set({ mileage: e.target.value.replace(/[^0-9]/g, '') })} /><em>km</em></div>
                {errors.mileage ? <span className="error">{errors.mileage}</span> : <span className="xs muted" style={{ fontWeight: 400 }}>Leave it empty if you don’t know.</span>}
              </label>
              <label className="field"><span>Engine volume</span>
                <div className="with-unit"><input className={`control${errors.engine ? ' invalid' : ''}`} inputMode="decimal" placeholder="e.g. 2.0"
                  value={car.engine} onChange={e => set({ engine: e.target.value.replace(/[^0-9.]/g, '') })} /><em>litres</em></div>
                {errors.engine && <span className="error">{errors.engine}</span>}
              </label>
              <div className="field">
                <Select label="Cylinders" value={car.cylinders} placeholder="Choose" invalid={errors.cylinders} onChange={v => set({ cylinders: v })}>
                  {[2, 3, 4, 5, 6, 8, 10, 12].map(n => <option key={n} value={String(n)}>{n}</option>)}
                </Select>
                {errors.cylinders && <span className="error">{errors.cylinders}</span>}
              </div>
              <Chips label="Turbo" options={YES_NO} value={car.turbo} onChange={v => set({ turbo: v })} />
              <div className="full field">
                <Chips label="Fuel type" options={options?.fuels || []} value={car.fuel} onChange={v => set({ fuel: v })} />
                {errors.fuel && <span className="error">{errors.fuel}</span>}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="form-grid">
              <div className="full field">
                <Chips label="Gear box" options={options?.gearboxes || []} value={car.gearbox} onChange={v => set({ gearbox: v })} />
                {errors.gearbox && <span className="error">{errors.gearbox}</span>}
              </div>
              <div className="full field">
                <Chips label="Drive wheels" options={options?.drives || []} value={car.drive} onChange={v => set({ drive: v })} />
                {errors.drive && <span className="error">{errors.drive}</span>}
              </div>
              <Chips label="Doors" options={options?.doors || []} value={car.doors} onChange={v => set({ doors: v })} />
              <Chips label="Steering wheel" options={options?.wheels || []} value={car.wheel} onChange={v => set({ wheel: v })} />
              <Chips label="Leather interior" options={YES_NO} value={car.leather} onChange={v => set({ leather: v })} />
              <Select label="Airbags" value={car.airbags} placeholder="Not sure" onChange={v => set({ airbags: v })}>
                {Array.from({ length: 17 }, (_, i) => <option key={i} value={String(i)}>{i}</option>)}
              </Select>
            </div>
          )}

          <div className="form-actions">
            {step > 1 ? <button type="button" className="btn btn-outline" onClick={() => goTo(step - 1)}>Back</button> : <span className="sm muted">Step 1 of 3</span>}
            <button type="submit" className="btn btn-primary">{step === 1 ? 'Next: usage' : step === 2 ? 'Next: extras' : 'See my price'} <Icon name="arrow" /></button>
          </div>
        </form>
        <Summary car={car} options={options} />
      </div>
    </main>
  );
}
