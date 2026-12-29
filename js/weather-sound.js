import { light, watchLight } from './daylight.js';

export function setupWeatherSound(toggle) {
  const buffers = new Map();
  let context, current, requested;
  try {
    toggle.checked = localStorage.getItem('weather-muted') !== 'true';
  } catch { /* Storage is optional. */ }

  function fadeOut() {
    if (!current) return;
    const now = context.currentTime;
    current.gain.gain.setTargetAtTime(0, now, 0.06);
    current.source.stop(now + 0.35);
    current = null;
  }

  async function sync() {
    const weather = toggle.checked && !document.hidden && light.weather !== 'clear' ? light.weather : null;
    if (!context || requested === weather) return;
    requested = weather;
    if (!weather) return fadeOut();
    if (current?.weather === weather) return;

    try {
      if (!buffers.has(weather)) {
        buffers.set(weather, fetch(new URL(`../assets/audio/${weather}.mp3`, import.meta.url))
          .then(response => response.arrayBuffer())
          .then(bytes => context.decodeAudioData(bytes)));
      }
      const buffer = await buffers.get(weather);
      // A different weather choice or mute may have arrived during decoding.
      if (requested !== weather || current?.weather === weather) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = context.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(context.destination);
      fadeOut();
      gain.gain.setTargetAtTime(1, context.currentTime, 0.1);
      source.start();
      current = { weather, source, gain };
    } catch (error) {
      buffers.delete(weather);
      if (requested === weather) {
        fadeOut();
        requested = null;
        toggle.checked = false;
        console.warn('Weather sound unavailable', error);
      }
    }
  }

  function start() {
    if (!toggle.checked) return;
    context ??= new AudioContext();
    if (context.state !== 'running') context.resume();
    sync();
  }

  toggle.addEventListener('change', () => {
    try {
      localStorage.setItem('weather-muted', String(!toggle.checked));
    } catch { /* Keep the choice for this visit. */ }
    if (toggle.checked) start();
    else sync();
  });
  document.addEventListener('click', start);
  document.addEventListener('visibilitychange', sync);
  watchLight(sync);
}
