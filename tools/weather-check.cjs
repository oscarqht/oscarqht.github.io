// Run from the repository root with Playwright and the Alpha Bro launcher.
// node tools/weather-check.cjs [live|capture]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const output = '.alpha-bro/outputs';
const origin = 'https://shelf.test';
const live = process.argv[2] === 'live';
const capture = process.argv[2] === 'capture';
const viewport = { width: 1280, height: 860 };

async function run(timezoneId, clock) {
  const { launchBrowser } = await import(process.env.ALPHA_BRO_BROWSER_LAUNCHER);
  const { context, close } = await launchBrowser(chromium, {
    webgl: true, mode: capture ? 'full' : 'quick',
    context: { timezoneId, viewport, ...(capture && { recordVideo: { dir: output, size: viewport } }) },
  });
  let video;
  try {
    const page = await context.newPage();
    video = page.video();
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => console.error(error.message));
    await context.route(origin + '/**', route => {
      const file = new URL(route.request().url()).pathname.slice(1) || 'index.html';
      return route.fulfill({ path: path.resolve(file) });
    });
    let code = 0, fail = false, calls = 0, lookups = 0;
    if (!live) {
      await page.clock.setFixedTime(new Date('2026-01-10T02:15:00Z'));
      await page.addInitScript(() => {
        const schedule = window.setTimeout;
        window.setTimeout = (fn, ms, ...args) => {
          if (ms !== 900000) return schedule(fn, ms, ...args);
          window.refreshWeather = fn;
          return schedule(fn, ms);
        };
      });
      await context.route('https://get.geojs.io/**', route => (lookups++, fail) ? route.abort() :
        route.fulfill({ json: { latitude: '1.3521', longitude: '103.8198' } }));
      await context.route('https://api.open-meteo.com/**', route => {
        calls++;
        const params = new URL(route.request().url()).searchParams;
        assert.equal(params.get('latitude'), '1.4');
        assert.equal(params.get('longitude'), '103.8');
        assert.equal(params.get('current'), 'weather_code');
        return route.fulfill({ json: { current: { weather_code: code } } });
      });
    } else {
      page.on('response', response => {
        const host = new URL(response.url()).hostname;
        if (host !== 'shelf.test') console.log(host, response.status(), 'CORS', response.headers()['access-control-allow-origin']);
      });
      page.on('requestfailed', request => console.log(new URL(request.url()).hostname, request.failure().errorText));
    }
    const select = page.locator('.time__weather select');
    const status = page.locator('#weather-status');
    const check = async (message, effect, mode = 'auto') => {
      await page.waitForFunction(text => document.querySelector('#weather-status')?.textContent === text, message);
      assert.equal(await select.inputValue(), mode);
      assert.equal(await status.evaluate(el => el.classList.contains('visually-hidden')), !/^(Update failed|Unavailable)/.test(message));
      assert.equal(await page.evaluate(async () => (await import('/js/daylight.js')).light.weather), effect);
      console.log('PASS', mode, message, '=>', effect);
    };
    const shot = async name => {
      if (!capture) return;
      await page.waitForTimeout(1300);
      await page.screenshot({ path: output + '/' + name + '.png' });
    };
    await page.goto(origin);
    await page.locator('.time__button').click();
    if (live) {
      await page.waitForFunction(() => !document.querySelector('#weather-status').textContent.startsWith('Checking'));
      console.log('Live result', await status.textContent());
      assert.match(await status.textContent(), /^Local weather/);
      return;
    }
    assert.equal(await page.locator('.time__clock').textContent(), clock);
    console.log('PASS', timezoneId, clock);
    await check('Local weather · Clear', 'clear');
    assert.equal(await page.getByRole('button', { name: 'Follow device time' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await select.locator('option:checked').textContent(), 'Automatic');
    assert.equal(await page.locator('#weather-info').isVisible(), false);
    await page.waitForFunction(() => document.documentElement.classList.contains('has-light') &&
      window.__tinyWorlds.every(world => world.stage));
    console.log('PASS WebGL lighting and six dioramas');
    if (timezoneId === 'America/Los_Angeles') return;
    await shot('auto-clear');
    for (const [value, label, effect] of [[61,'Rain','rain'], [95,'Heavy storm','storm'], [75,'Snow','snow'],
      [3,'Cloudy','clear'], [45,'Fog','clear']]) {
      code = value;
      await page.evaluate(() => window.refreshWeather());
      await check('Local weather · ' + label, effect);
      if (effect !== 'clear') await shot('auto-' + effect);
    }
    code = 80;
    await page.evaluate(() => window.refreshWeather());
    await check('Local weather · Rain', 'rain');
    if (capture) await page.waitForTimeout(1200);
    await select.selectOption('snow');
    await check('Manual · Snow', 'snow', 'snow');
    await shot('manual-snow');
    await select.selectOption('auto');
    await check('Local weather · Rain', 'rain');
    await shot('return-auto');
    fail = true;
    await page.evaluate(() => window.refreshWeather());
    await check('Update failed. Last result · Rain', 'rain');
    await shot('failed-refresh');
    await select.selectOption('storm');
    await page.locator('.time__sound').uncheck();
    await page.locator('[data-hour="22"]').click();
    await check('Manual · Heavy storm', 'storm', 'storm');
    await shot('before-reload');
    let before = lookups;
    await page.reload();
    await page.locator('.time__button').click();
    await check('Manual · Heavy storm', 'storm', 'storm');
    assert.equal(await page.locator('.time__clock').textContent(), '10:00 pm');
    assert.equal(await page.locator('.time__sound').isChecked(), false);
    await page.waitForFunction(() => window.__tinyWorlds.every(world => world.stage));
    await shot('after-reload');
    assert.equal(lookups, before, 'manual weather must not look up the weather after reload');
    console.log('PASS manual time, weather and mute persisted without lookups');
    await select.selectOption('auto');
    await check('Unavailable. Default · Clear', 'clear');
    before = lookups;
    await page.reload();
    await page.locator('.time__button').click();
    await check('Unavailable. Default · Clear', 'clear');
    assert(lookups > before, 'automatic weather must look up the weather after reload');
    console.log('PASS automatic weather persisted and looked up again');
    await page.waitForFunction(() => window.__tinyWorlds.every(world => world.stage));
    await shot('failed-first');
    await select.selectOption('rain');
    await page.locator('.time__auto').click();
    assert.equal(await page.locator('.time__clock').textContent(), clock);
    await check('Manual · Rain', 'rain', 'rain');
    fail = false;
    // Simulate a delayed body that ignores cancellation.
    await page.evaluate(() => {
      const json = Response.prototype.json;
      Response.prototype.json = async function () {
        const result = await json.call(this);
        if (result.current) await new Promise(resolve => { window.releaseWeather = resolve; });
        return result;
      };
    });
    await select.selectOption('auto');
    await page.waitForFunction(() => window.releaseWeather !== undefined);
    await select.selectOption('snow');
    await page.evaluate(() => window.releaseWeather());
    await check('Manual · Snow', 'snow', 'snow');
    console.log('PASS delayed response ignored, forecast calls', calls);
    await page.setViewportSize({ width: 375, height: 812 });
    assert(await page.locator('.time__panel').evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().left >= 0));
    console.log('PASS mobile panel width');
    // A stored value that is not a weather falls back to Automatic.
    await page.evaluate(() => localStorage.setItem('tiny-worlds:weather', 'hail'));
    await page.reload();
    await page.locator('.time__button').click();
    await check('Local weather · Rain', 'rain');
    console.log('PASS invalid stored weather falls back to Automatic');
    // Blocked storage falls back to Automatic and still allows manual choices.
    const blocked = await context.newPage();
    blocked.on('pageerror', error => { console.error(error.message); process.exitCode = 1; });
    await blocked.addInitScript(() => Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Blocked', 'SecurityError'); },
    }));
    await blocked.goto(origin);
    await blocked.locator('.time__button').click();
    await blocked.waitForFunction(() => document.querySelector('#weather-status')?.textContent === 'Local weather · Rain');
    assert.equal(await blocked.locator('.time__weather select').inputValue(), 'auto');
    await blocked.locator('.time__weather select').selectOption('snow');
    await blocked.waitForFunction(() => document.querySelector('#weather-status')?.textContent === 'Manual · Snow');
    console.log('PASS blocked storage falls back to Automatic');
  } finally {
    await close();
    if (video) console.log('Recording', path.basename(await video.path()));
  }
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  await run('Asia/Singapore', '10:15 am');
  if (!live && !capture) await run('America/Los_Angeles', '6:15 pm');
})().catch(error => { console.error(error); process.exitCode = 1; });
