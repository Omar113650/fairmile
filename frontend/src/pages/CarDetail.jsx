import { Link, useNavigate, useParams } from 'react-router-dom';
import { CarCard, DealBadge, ErrorNotice, Icon, RangeBar } from '../components';
import { EMPTY_CAR, saveCar } from '../carState';
import { engine, km, money, useApi } from '../lib';
import { SaveButton } from '../auth';

export function PhotoCredit({ credit }) {
  if (!credit) return null;
  return (
    <p className="credit">
      {credit.exact ? 'Photo' : `Photo shows a ${credit.shows.replace(' | ', ' ')}, not this exact car`}: {credit.artist},{' '}
      <a href={credit.source} target="_blank" rel="noreferrer">{credit.license}</a>, via Wikimedia Commons
    </p>
  );
}

export default function CarDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: car, error } = useApi(`/cars/${id}`);
  if (error) return <main className="wrap section"><ErrorNotice error={error}>We couldn’t find that car.</ErrorNotice></main>;
  if (!car) return <main className="wrap detail"><div className="skeleton" style={{ aspectRatio: '16/10' }} /><div className="skeleton" style={{ height: 400 }} /></main>;

  const { low, high } = car.range;
  const min = Math.min(low, car.price) * 0.85, max = Math.max(high, car.price) * 1.1;
  const verdict = car.deal === 'check'
    ? `Far below anything we'd expect. It may be a deposit, a monthly payment or a typo, so ask the seller.`
    : car.deal === 'great'
    ? `${money(low - car.price)} below the bottom of the fair range.`
    : car.deal === 'high'
      ? `${money(car.price - high)} above the top of the fair range.`
      : 'Inside the fair range for a car like this.';
  const specs = [
    ['Year', car.year], ['Mileage', km(car.mileage)], ['Engine', car.engine ? `${engine(car.engine, car.turbo)} L` : '—'],
    ['Fuel', car.fuel], ['Gear box', car.gearbox], ['Drive', car.drive], ['Body', car.category], ['Doors', car.doors],
    ['Steering', `${car.wheel} hand`], ['Color', car.color], ['Leather', car.leather ? 'Yes' : 'No'], ['Airbags', car.airbags],
  ];
  function valueOne() {
    saveCar({ ...EMPTY_CAR, make: car.make, model: car.model, year: String(car.year), category: car.category, color: car.color,
      mileage: car.mileage ? String(car.mileage) : '', engine: car.engine ? String(car.engine) : '', turbo: car.turbo,
      cylinders: car.cylinders ? String(car.cylinders) : '', fuel: car.fuel, gearbox: car.gearbox, drive: car.drive,
      doors: car.doors, wheel: car.wheel, leather: car.leather, airbags: String(car.airbags) });
    navigate('/value');
  }

  return (
    <main className="wrap">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/browse">Browse market</Link><Icon name="right" size={14} />
        <Link to={`/browse?make=${encodeURIComponent(car.make)}`}>{car.make}</Link><Icon name="right" size={14} />
        <span>{car.model}</span>
      </nav>
      <div className="detail">
        <div>
          <div className="detail-photo" style={{ backgroundImage: car.image ? `url(${car.image})` : undefined }} role="img" aria-label={`Photo of a ${car.make} ${car.model}`} />
          <PhotoCredit credit={car.image_credit} />
          <div className="panel" style={{ marginTop: 24 }}>
            <h2 className="h3" style={{ padding: '20px 24px 0' }}>Specs</h2>
            <dl className="specs">{specs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </div>
        </div>
        <aside className="panel" style={{ padding: 24, display: 'grid', gap: 16, position: 'sticky', top: 92 }}>
          <DealBadge deal={car.deal} />
          <h1 className="h2">{car.title}</h1>
          <div><div className="xs muted">Asking price</div><div className="h1 num">{money(car.price)}</div></div>
          <div>
            <RangeBar light low={low} high={high} value={car.price} min={min} max={max} />
            <div className="range-labels muted"><span>{money(low)}</span><span>Fair range</span><span>{money(high)}</span></div>
          </div>
          <p style={{ margin: 0 }}><b>Fair value {money(car.fair_value)}.</b> {verdict}</p>
          <p className="xs muted" style={{ margin: 0 }}>The fair value comes from a model that never saw this listing, so it can’t just copy the asking price.</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <SaveButton carId={car.id} variant="full" />
            <button className="btn btn-outline" onClick={valueOne}>Value one like it</button>
          </div>
        </aside>
      </div>
      {car.similar.length > 0 && (
        <section style={{ paddingBottom: 72 }}>
          <div className="section-head"><h2 className="h2">More {car.make} {car.model}s</h2>
            <Link className="link" to={`/browse?make=${encodeURIComponent(car.make)}&model=${encodeURIComponent(car.model)}`}>See all</Link></div>
          <div className="grid-4">{car.similar.map(c => <CarCard key={c.id} car={c} />)}</div>
        </section>
      )}
    </main>
  );
}
