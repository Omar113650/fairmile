// The valuation wizard keeps its answers in sessionStorage so a refresh or the Back button never loses them.
const KEY = 'fairmile.car';

export const EMPTY_CAR = {
  make: '', model: '', year: '', category: '', color: '',
  mileage: '', engine: '', turbo: false, cylinders: '', fuel: '',
  gearbox: '', drive: '', doors: '4-5', wheel: 'Left', leather: false, airbags: '',
};

export function loadCar() {
  try {
    return { ...EMPTY_CAR, ...JSON.parse(sessionStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...EMPTY_CAR };
  }
}

export function saveCar(car) {
  try { sessionStorage.setItem(KEY, JSON.stringify(car)); } catch { /* private mode: answers just won't survive a refresh */ }
}

/** Fills the details a buyer rarely knows (engine, fuel...) from the most common version of the chosen model. */
export function withModelDefaults(car, options) {
  const model = options?.makes.find(m => m.name === car.make)?.models.find(m => m.name === car.model);
  if (!model) return car;
  const d = model.defaults;
  return {
    ...car,
    category: car.category || d.category,
    fuel: car.fuel || d.fuel,
    gearbox: car.gearbox || d.gearbox,
    drive: car.drive || d.drive,
    engine: car.engine || String(d.engine),
    cylinders: car.cylinders || String(d.cylinders),
    turbo: car.turbo || d.turbo,
    year: car.year || String(d.year),
  };
}

export function toPayload(car) {
  return {
    ...car,
    year: Number(car.year),
    mileage: car.mileage === '' ? null : Number(String(car.mileage).replace(/[^0-9]/g, '')),
    engine: Number(car.engine),
    cylinders: Number(car.cylinders),
    airbags: car.airbags === '' ? 6 : Number(car.airbags),
    color: car.color || 'Black',
  };
}
