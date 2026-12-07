import { useEffect, useState } from 'react';

export const TOKEN_KEY = 'fairmile.token';

/** Calls the API. Adds the sign-in token when there is one; a 401 on a signed-in call signs the user out. */
export async function api(path, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch('/api' + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (res.status === 401 && token) window.dispatchEvent(new Event('fairmile:signed-out'));
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = Array.isArray(body.detail) ? body.detail.map(d => d.msg.replace(/^Value error, /, '')).join(' ') : body.detail || detail;
    } catch { /* keep the status text */ }
    const err = new Error(detail);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

/** Fetches a GET endpoint and refetches when the path changes. */
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setState(s => ({ ...s, loading: true, error: null }));
    api(path)
      .then(data => alive && setState({ data, error: null, loading: false }))
      .catch(error => alive && setState({ data: null, error, loading: false }));
    return () => { alive = false; };
  }, [path]);
  return state;
}

let optionsPromise;
/** The dropdown options never change while the app runs, so they are fetched once. */
export function useOptions() {
  const [options, setOptions] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    optionsPromise ||= api('/options');
    optionsPromise.then(setOptions).catch(e => { optionsPromise = null; setError(e); });
  }, []);
  return { options, error };
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const int = new Intl.NumberFormat('en-US');
export const money = v => (v == null ? '—' : usd.format(v));
export const compactMoney = v => (v >= 1000 ? '$' + (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : money(v));
export const km = v => (v == null ? 'Mileage not stated' : int.format(Math.round(v)) + ' km');
export const number = v => int.format(v);
export const engine = (v, turbo) => (v == null ? '' : v.toFixed(1) + (turbo ? ' Turbo' : ''));

export const DEAL = {
  great: { label: 'Great deal', cls: 'badge-great' },
  fair: { label: 'Fair price', cls: 'badge-fair' },
  high: { label: 'Priced high', cls: 'badge-high' },
  check: { label: 'Price looks off', cls: 'badge-check' },
};

export function photoFor(options, make, model, category) {
  if (!options) return null;
  return options.images[`${make} | ${model}`] || options.category_images[category] || null;
}
