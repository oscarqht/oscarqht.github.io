// The floating button at the top right and the panel it opens, for choosing the
// time of day. It also keeps the page's own colours in step with the light.

import { DAY, WEATHER, clockText, light, setAutoTime, setTime, timeName, watchLight } from './daylight.js';
import { setupLocalWeather } from './local-weather.js';
import { setupWeatherSound } from './weather-sound.js';

// The slider starts just before dawn, so the whole night sits at one end.
const START = 5 * 60;
const HOURS = [['Morning', 9.5], ['Midday', 12.5], ['Sunset', 18.2], ['Moonlight', 22]];

// Lettering on a wall that is as bright (or dark) as can be, then on one that
// is halfway to the other.
const TURN = 0.2;
const INK = {
  day: { '--ink': [[67, 42, 33], [22, 10, 6]], '--ink-soft': [[74, 47, 35], [26, 12, 7]], '--accent': [[96, 29, 9], [40, 9, 2]] },
  night: { '--ink': [[251, 240, 220], [255, 255, 255]], '--ink-soft': [[226, 215, 199], [255, 252, 246]], '--accent': [[255, 196, 154], [255, 240, 226]] },
};

const MARKUP = `
  <button class="time__button" type="button" aria-expanded="false" aria-controls="time-panel" aria-label="Change the time of day or weather">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h7M17 7h3M4 17h3M13 17h7"/><circle cx="14" cy="7" r="2.6"/><circle cx="10" cy="17" r="2.6"/></svg>
  </button>
  <div class="time__panel" id="time-panel" role="group" aria-label="Shelf lighting" hidden>
    <p class="time__now"><span class="time__name"></span><span class="time__clock"></span></p>
    <input class="time__slider" type="range" min="0" max="${DAY - 1}" aria-label="Time of day">
    <div class="time__hours">
      ${HOURS.map(([name, hour]) => `<button type="button" data-hour="${hour}">${name}</button>`).join('')}
      <button class="time__auto" type="button">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>
        </svg>
        Follow device time
      </button>
    </div>
    <label class="time__weather">Weather
      <select aria-describedby="weather-status weather-info" autocomplete="off">
        <option value="auto">Automatic</option>
        ${Object.entries(WEATHER).map(([value, { label }]) => `<option value="${value}">${label}</option>`).join('')}
      </select>
    </label>
    <p class="time__status visually-hidden" id="weather-status" role="status"></p>
    <label class="time__weather">Weather sound <input class="time__sound" type="checkbox" checked></label>
    <details class="time__info">
      <summary>About automatic weather</summary>
      <p id="weather-info"><a href="https://www.geojs.io/" target="_blank" rel="noreferrer">GeoJS</a> estimates your area by IP.
      VPNs and mobile networks may show another area’s weather.
      Effects use <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> data
      (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>).</p>
    </details>
  </div>`;

export class TimePanel {
  constructor(parent) {
    this.root = document.createElement('div');
    this.root.className = 'time';
    this.root.innerHTML = MARKUP;
    const find = (name) => this.root.querySelector(`.time__${name}`);
    [this.button, this.panel, this.slider, this.name, this.clock] = ['button', 'panel', 'slider', 'name', 'clock'].map(find);
    this.auto = find('auto');
    this.hours = [...this.root.querySelectorAll('[data-hour]')];
    parent.append(this.root);
    setupWeatherSound(find('sound'));

    this.button.addEventListener('click', () => (this.panel.hidden ? this.open() : this.close()));
    this.auto.addEventListener('click', setAutoTime);
    setupLocalWeather(this.root.querySelector('.time__weather select'), find('status'));
    this.slider.addEventListener('input', () => setTime((Number(this.slider.value) + START) % DAY));
    for (const button of this.hours) button.addEventListener('click', () => setTime(Number(button.dataset.hour) * 60, { glide: true }));
    this.root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.close()) return;
      event.preventDefault();
      event.stopPropagation();
    });
    document.addEventListener('pointerdown', (event) => {
      if (!this.root.contains(event.target)) this.close(false);
    });
    watchLight(() => this.show());
  }

  open() {
    this.panel.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    this.slider.focus({ preventScroll: true });
  }

  /** Returns whether there was a panel to close. */
  close(refocus = true) {
    if (this.panel.hidden) return false;
    if (refocus && this.panel.contains(document.activeElement)) this.button.focus({ preventScroll: true });
    this.panel.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
    return true;
  }

  show() {
    const { minutes, manualMinutes, key, room } = light;
    const name = timeName(minutes), clock = clockText(minutes);
    this.name.textContent = name;
    this.clock.textContent = clock;
    this.slider.value = (Math.round(minutes) - START + DAY) % DAY;
    this.slider.setAttribute('aria-valuetext', `${clock}, ${name}`);
    this.auto.setAttribute('aria-pressed', String(manualMinutes === null));
    for (const button of this.hours) button.setAttribute('aria-pressed', String(Number(button.dataset.hour) * 60 === manualMinutes));
    // Lettering turns light once the wall is too dark for brown pencil, and
    // gets darker or lighter still as the wall comes close to that point.
    const wall = [0.88, 0.73, 0.54].map((v, i) => (v * (room[i] * 1.05 + key[i] * 0.28)) / 1.25);
    const bright = wall[0] * 0.2126 + wall[1] * 0.7152 + wall[2] * 0.0722;
    const root = document.documentElement, night = bright < TURN;
    root.dataset.light = night ? 'night' : 'day';
    const near = Math.min(1, Math.max(0, night ? bright / TURN : (0.6 - bright) / (0.5 - TURN)));
    for (const [name, [far, close]] of Object.entries(INK[root.dataset.light])) {
      root.style.setProperty(name, `rgb(${far.map((v, i) => Math.round(v + (close[i] - v) * near)).join(' ')})`);
    }
    const css = wall.map((v) => Math.round(255 * Math.min(1, v) ** 0.4545));
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', `rgb(${css.join(' ')})`);
  }
}
