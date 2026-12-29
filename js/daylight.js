// The hour on the shelf: where the sun or the moon stands, the colour of its
// light, and how bright the room is. Everything that draws light reads `light`.

export const DAY = 24 * 60;
const STORE = 'tiny-worlds:time';

// What the weather outside does to the light: how much of the sun and of the
// room's light is left, extra lamps, haze, and how far shadows blur. The shader
// draws the rest on the window: water, snow, and wind in the tree.
export const WEATHER = {
  clear: { label: 'Clear', key: [1, 1, 1], room: [1, 1, 1], lamps: 0, haze: 1, diffuse: 0, rain: 0, snow: 0, wind: 1 },
  rain: { label: 'Rain', key: [0.66, 0.76, 0.92], room: [0.42, 0.50, 0.62], lamps: 0.2, haze: 0.3, diffuse: 0.5, rain: 0.5, snow: 0, wind: 1.4 },
  storm: { label: 'Heavy storm', key: [0.46, 0.57, 0.76], room: [0.23, 0.29, 0.39], lamps: 0.45, haze: 0.15, diffuse: 0.6, rain: 1, snow: 0, wind: 3 },
  snow: { label: 'Snow', key: [0.82, 0.94, 1.14], room: [0.64, 0.74, 0.90], lamps: 0.12, haze: 0.4, diffuse: 0.55, rain: 0, snow: 1, wind: 0.7 },
};

// hour, light from the sun or moon, light of the room, lamps, haze, then where
// the sun or moon stands: degrees to the left of straight ahead, and up.
// Colours are linear. The sun and the moon change places when neither shines.
const SUN = [
  [5.4, [0, 0, 0], [0.075, 0.08, 0.135], 1.4, 0, 78, 5],
  [6.3, [0.95, 0.42, 0.18], [0.38, 0.3, 0.32], 1.1, 0.9, 71, 11],
  [7.3, [1.55, 0.92, 0.5], [0.52, 0.44, 0.45], 0.9, 1.15, 61, 22],
  [9.5, [1.8, 1.4, 0.93], [0.66, 0.6, 0.61], 0.75, 1, 42, 40],
  [12.5, [1.88, 1.64, 1.25], [0.72, 0.68, 0.7], 0.7, 0.75, 15, 57],
  [15.5, [1.82, 1.38, 0.86], [0.65, 0.58, 0.58], 0.75, 0.95, -35, 42],
  [17.5, [1.7, 0.9, 0.4], [0.5, 0.4, 0.4], 0.95, 1.2, -56, 23],
  [18.7, [1.1, 0.42, 0.16], [0.36, 0.27, 0.31], 1.15, 1, -69, 12],
  [19.6, [0, 0, 0], [0.075, 0.078, 0.15], 1.4, 0, -77, 5],
];
const MOON = [
  [19.6, [0, 0, 0], [0.075, 0.078, 0.15], 1.4, 0, 62, 24],
  [20.8, [0.14, 0.22, 0.42], [0.032, 0.044, 0.088], 1.5, 0.9, 52, 33],
  [24, [0.145, 0.23, 0.44], [0.028, 0.04, 0.082], 1.5, 0.9, 34, 45],
  [28.2, [0.135, 0.215, 0.41], [0.032, 0.044, 0.09], 1.5, 0.9, 14, 42],
  [29.4, [0, 0, 0], [0.075, 0.08, 0.135], 1.4, 0, 8, 34],
];

const mix = (a, b, k) => (Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k);

/** The light at a time of day, in minutes after midnight. */
export function lightAt(minutes, weather = 'clear') {
  let hour = (((minutes % DAY) + DAY) % DAY) / 60;
  const moon = hour < SUN[0][0] || hour >= SUN.at(-1)[0];
  if (moon && hour < 12) hour += 24;
  const table = moon ? MOON : SUN;
  let i = 0;
  while (i < table.length - 2 && hour > table[i + 1][0]) i++;
  const [a, b] = [table[i], table[i + 1]];
  const k = Math.min(1, Math.max(0, (hour - a[0]) / (b[0] - a[0])));
  const [, key, room, lamps, haze, aside, up] = a.map((v, j) => mix(v, b[j], k));
  const az = (aside * Math.PI) / 180, el = (up * Math.PI) / 180;
  const sky = WEATHER[weather];
  // Clouds take less from a room that is dark already.
  const bite = 0.5 + 0.5 * Math.min(1, room[0] / 0.36);
  const under = (value, i, left) => value * (1 + (left[i] - 1) * bite);
  return {
    moon,
    key: key.map((value, i) => under(value, i, sky.key)),
    room: room.map((value, i) => under(value, i, sky.room)),
    lamps: lamps + sky.lamps,
    haze: haze * sky.haze,
    diffuse: sky.diffuse,
    rain: sky.rain,
    snow: sky.snow,
    wind: sky.wind,
    aside: az,
    dir: [-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)],
  };
}

export function timeName(minutes) {
  const h = minutes / 60;
  const names = [[6.9, 'Sunrise'], [11, 'Morning'], [14, 'Midday'], [16.8, 'Afternoon'], [18, 'Golden hour'], [19.6, 'Sunset'], [24, 'Moonlight']];
  return h < 5.4 ? 'Moonlight' : names.find(([end]) => h < end)?.[1] ?? 'Moonlight';
}

export function clockText(minutes) {
  const m = Math.round(minutes) % DAY, h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/* ---------- The hour being shown ---------- */

const watchers = new Set();
/** `version` goes up with every change, so drawings know when they are stale. */
export const light = { version: 0, weather: 'clear', manualMinutes: readManualTime() };
let gliding = 0;
let clockTimer;

function readManualTime() {
  try {
    const saved = localStorage.getItem(STORE);
    if (saved?.trim()) {
      const minutes = Number(saved);
      if (Number.isInteger(minutes) && minutes >= 0 && minutes < DAY) return minutes;
    }
  } catch { /* storage may be blocked */ }
  return null;
}

function rememberTime(value) {
  try { localStorage.setItem(STORE, String(value)); } catch { /* storage may be blocked */ }
}

function show(minutes) {
  light.minutes = ((minutes % DAY) + DAY) % DAY;
  Object.assign(light, lightAt(light.minutes, light.weather));
  light.version++;
  for (const watcher of watchers) watcher(light);
}

export function watchLight(watcher) {
  watchers.add(watcher);
  watcher(light);
}

export function setWeather(weather) {
  if (!Object.hasOwn(WEATHER, weather) || weather === light.weather) return;
  light.weather = weather;
  show(light.minutes);
}

function syncClock() {
  clearTimeout(clockTimer);
  if (light.manualMinutes !== null) return;
  const now = new Date();
  show(now.getHours() * 60 + now.getMinutes());
  if (!document.hidden) {
    const untilNextMinute = 60_000 - now.getSeconds() * 1000 - now.getMilliseconds();
    clockTimer = setTimeout(syncClock, untilNextMinute);
  }
}

export function setAutoTime() {
  cancelAnimationFrame(gliding);
  light.manualMinutes = null;
  rememberTime('auto');
  syncClock();
}

/** Change the hour. With `glide`, the sun travels there instead of jumping. */
export function setTime(minutes, { glide = false } = {}) {
  cancelAnimationFrame(gliding);
  clearTimeout(clockTimer);
  light.manualMinutes = minutes;
  rememberTime(minutes);
  const from = light.minutes;
  if (!glide || minutes === from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return show(minutes);
  // The short way round the clock.
  const way = ((minutes - from + DAY * 1.5) % DAY) - DAY / 2;
  const began = performance.now(), takes = 700 + Math.min(1100, Math.abs(way) * 2);
  const go = (now) => {
    const k = Math.min(1, Math.max(0, (now - began) / takes));
    show(from + way * (k * k * (3 - 2 * k)));
    if (k < 1) gliding = requestAnimationFrame(go);
  };
  go(began);
}

if (light.manualMinutes === null) syncClock();
else show(light.manualMinutes);
document.addEventListener('visibilitychange', syncClock);
window.addEventListener('pageshow', syncClock);
