import { WEATHER, setWeather } from './daylight.js';

const REFRESH = 15 * 60_000;
const STORE = 'tiny-worlds:weather';

// The last choice in the menu: 'auto' or one of the manual weathers.
function readChoice() {
  try {
    const saved = localStorage.getItem(STORE);
    if (saved === 'auto' || Object.hasOwn(WEATHER, saved)) return saved;
  } catch { /* storage may be blocked */ }
  return 'auto';
}

function rememberChoice(value) {
  try { localStorage.setItem(STORE, value); } catch { /* storage may be blocked */ }
}

// Open-Meteo WMO codes. Clouds and fog leave the window dry.
function condition(code) {
  if ([0, 1].includes(code)) return ['clear', 'Clear'];
  if ([2, 3].includes(code)) return ['clear', 'Cloudy'];
  if ([45, 48].includes(code)) return ['clear', 'Fog'];
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return ['rain', 'Rain'];
  if ([71, 73, 75, 77, 85, 86].includes(code)) return ['snow', 'Snow'];
  if ([95, 96, 99].includes(code)) return ['storm', 'Heavy storm'];
  throw new Error('Unknown weather code');
}

function coordinate(value, limit) {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (!Number.isFinite(number) || Math.abs(number) > limit) throw new Error('Invalid location');
  return number.toFixed(1);
}

async function readJSON(url, signal) {
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
  if (!response.ok) throw new Error('Weather lookup failed');
  return response.json();
}

async function lookup(signal) {
  const location = await readJSON('https://get.geojs.io/v1/ip/geo.json', signal);
  const query = new URLSearchParams({
    latitude: coordinate(location.latitude, 90),
    longitude: coordinate(location.longitude, 180),
    current: 'weather_code',
  });
  const data = await readJSON(`https://api.open-meteo.com/v1/forecast?${query}`, signal);
  return condition(data.current.weather_code);
}

export function setupLocalWeather(select, status) {
  let request, timer, last;

  function display([effect, label], message, error = false) {
    setWeather(effect);
    status.classList.toggle('visually-hidden', !error);
    status.textContent = `${message} · ${label}`;
  }

  async function refresh() {
    const active = new AbortController();
    request = active;
    const timeout = setTimeout(() => active.abort(), 10_000);
    status.classList.add('visually-hidden');
    status.textContent = 'Checking local weather…';
    try {
      const result = await lookup(active.signal);
      if (request !== active) return;
      active.signal.throwIfAborted();
      last = result;
      display(last, 'Local weather');
    } catch {
      if (request !== active) return;
      if (last) display(last, 'Update failed. Last result', true);
      else display(['clear', 'Clear'], 'Unavailable. Default', true);
    } finally {
      clearTimeout(timeout);
      if (request === active) {
        request = null;
        timer = setTimeout(refresh, REFRESH);
      }
    }
  }

  function apply() {
    if (select.value === 'auto') refresh();
    else display([select.value, WEATHER[select.value].label], 'Manual');
  }

  select.addEventListener('change', () => {
    clearTimeout(timer);
    request?.abort();
    request = null;
    rememberChoice(select.value);
    apply();
  });
  select.value = readChoice();
  apply();
}
