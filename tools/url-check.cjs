// Run from the repository root with Playwright and the Alpha Bro launcher.
// node tools/url-check.cjs [capture]
// Checks that the open diorama is kept in the address (?world=<slug>) and in
// the browser history: clicks, Back/Forward, prev/next, Esc/Close, shared links
// and unknown slugs. `capture` also records a video and screenshots.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const origin = 'https://shelf.test';
const output = '.alpha-bro/outputs';
const capture = process.argv[2] === 'capture';
const viewport = { width: 1280, height: 860 };

async function main() {
  const { launchBrowser } = await import(process.env.ALPHA_BRO_BROWSER_LAUNCHER);
  if (capture) fs.mkdirSync(output, { recursive: true });
  const { context, close } = await launchBrowser(chromium, {
    webgl: true, mode: capture ? 'full' : 'quick',
    context: { viewport, ...(capture && { recordVideo: { dir: output, size: viewport } }) },
  });
  const errors = [];
  let video;
  try {
    await context.route(origin + '/**', (route) => {
      const file = new URL(route.request().url()).pathname.slice(1) || 'index.html';
      return route.fulfill({ path: path.resolve(file) });
    });
    await context.route('https://get.geojs.io/**', (r) => r.fulfill({ json: { latitude: '1.35', longitude: '103.8' } }));
    await context.route('https://api.open-meteo.com/**', (r) => r.fulfill({ json: { current: { weather_code: 0 } } }));
    if (capture) {
      // Screenshots have no address bar: show the address on the page instead.
      await context.addInitScript(() => {
        const show = () => {
          let bar = document.getElementById('test-address');
          if (!bar) {
            bar = document.createElement('output');
            bar.id = 'test-address';
            bar.style.cssText = 'position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:2147483647;'
              + 'font:600 15px/1.2 ui-monospace,monospace;color:#fff;background:rgba(20,24,32,.82);padding:8px 14px;'
              + 'border-radius:8px;pointer-events:none';
            (document.querySelector('dialog[open]') || document.body)?.append(bar);
          }
          const open = document.querySelector('dialog[open]');
          if (open && bar.parentElement !== open) open.append(bar);
          if (!open && bar.parentElement !== document.body) document.body.append(bar);
          bar.textContent = `${location.pathname}${location.search}${location.hash}  ·  history.length ${history.length}`;
        };
        for (const name of ['pushState', 'replaceState']) {
          const original = history[name];
          history[name] = function (...args) { const result = original.apply(this, args); queueMicrotask(show); return result; };
        }
        addEventListener('popstate', () => queueMicrotask(show));
        setInterval(show, 120);
      });
    }

    const page = await context.newPage();
    video = page.video();
    page.setDefaultTimeout(30000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const pause = (ms) => capture ? page.waitForTimeout(ms) : null;
    const shot = async (name) => { if (capture) await page.screenshot({ path: `${output}/${name}.png` }); };
    const viewer = page.locator('.viewer');
    const title = () => page.locator('#viewer-title').textContent();
    const where = () => page.evaluate(() => ({ search: location.search, hash: location.hash, length: history.length, state: history.state }));
    const slugs = () => page.evaluate(() => window.__tinyWorlds.map((w) => w.slug));
    const titleOf = (i) => page.locator('.world h2').nth(i).textContent();
    const ready = (i) => page.waitForFunction((i) => window.__tinyWorlds?.[i]?.el.classList.contains('is-3d'), i);
    const settled = () => page.waitForFunction(() => !document.querySelector('.viewer.is-open') || !document.querySelector('.viewer canvas')?.getAnimations().length);
    // A second Esc may hide the dialog at once, while the model is still flying back.
    const closed = () => page.waitForFunction(() => !document.querySelector('.viewer[open]') && !document.documentElement.classList.contains('viewer-open'));
    const pass = (message, detail = '') => console.log('PASS', message, detail);
    const clickWorld = async (i) => {
      await ready(i);
      const at = await page.evaluate((i) => window.__tinyWorlds[i].stage.spot(), i);
      await page.mouse.click(at.x, at.y);
      await viewer.waitFor();
    };

    // 1. Click a diorama: the address gets ?world=<slug>, one history entry is added.
    await page.goto(`${origin}/?keep=1#hello`);
    await ready(0);
    await ready(1);
    const renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown';
    });
    console.log('Renderer:', renderer);
    const all = await slugs();
    await pause(600);
    await shot('01-shelf');
    const start = await where();
    assert.equal(start.search, '?keep=1');
    await clickWorld(1);
    let now = await where();
    assert.equal(now.search, `?keep=1&world=${all[1]}`);
    assert.equal(now.hash, '#hello');
    assert.equal(now.length, start.length + 1);
    assert.equal(now.state?.tinyWorld, all[1]);
    assert.equal(await title(), await titleOf(1));
    pass('click opens viewer and pushes', now.search + now.hash);
    await settled();
    await pause(700);
    await shot('02-viewer-open');

    // 2. Back closes the viewer and restores the address. Forward opens it again.
    await page.goBack();
    await closed();
    now = await where();
    assert.equal(now.search, '?keep=1');
    assert.equal(now.hash, '#hello');
    pass('Back closes viewer', now.search + now.hash);
    await pause(700);
    await page.goForward();
    await viewer.waitFor();
    now = await where();
    assert.equal(now.search, `?keep=1&world=${all[1]}`);
    assert.equal(await title(), await titleOf(1));
    pass('Forward reopens the same viewer', now.search);
    await settled();
    await pause(700);

    // 3. Next/prev replace the address. Back is still one step to the shelf.
    const before = now.length;
    await page.locator('[data-viewer-next]').click();
    await page.waitForFunction((s) => location.search.endsWith(`world=${s}`), all[2]);
    assert.equal(await title(), await titleOf(2));
    await pause(700);
    await page.locator('[data-viewer-next]').click();
    await page.waitForFunction((s) => location.search.endsWith(`world=${s}`), all[3]);
    assert.equal(await title(), await titleOf(3));
    await pause(700);
    await page.locator('[data-viewer-prev]').click();
    await page.waitForFunction((s) => location.search.endsWith(`world=${s}`), all[2]);
    assert.equal(await title(), await titleOf(2));
    now = await where();
    assert.equal(now.length, before);
    pass('next/prev replace the address without new entries', `${now.search} length ${now.length}`);
    await pause(700);
    await page.goBack();
    await closed();
    assert.equal((await where()).search, '?keep=1');
    pass('one Back from a stepped viewer returns to the shelf');
    await pause(700);

    // 4. Esc and the Close button go back in history, never off the site.
    await page.evaluate(() => window.__tinyWorlds[0].host.focus());
    await page.keyboard.press('Enter');
    await viewer.waitFor();
    assert.equal((await where()).search, `?keep=1&world=${all[0]}`);
    await settled();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await closed();
    await page.waitForTimeout(300);
    assert.equal(new URL(page.url()).origin, origin);
    assert.equal((await where()).search, '?keep=1');
    pass('Enter opens, Esc (pressed twice) closes and stays on the page');
    await clickWorld(1);
    await settled();
    await page.locator('[data-viewer-close]').click();
    await closed();
    assert.equal((await where()).search, '?keep=1');
    pass('Close button closes and restores the address');

    // 5. Back pressed in the middle of the opening flight still ends on the shelf.
    await clickWorld(1);
    await page.goBack();
    await closed();
    await page.waitForTimeout(600);
    assert(!await viewer.isVisible());
    assert.equal((await where()).search, '?keep=1');
    pass('Back during the opening animation closes the viewer');
    await pause(500);

    // 6. A shared link opens straight on its model, even one far down the page.
    const last = all.length - 1;
    await page.goto(`${origin}/?world=${all[last]}`);
    await viewer.waitFor();
    assert.equal(await title(), await titleOf(last));
    now = await where();
    assert.equal(now.search, `?world=${all[last]}`);
    assert.equal(now.state, null);
    assert.equal(await page.evaluate(() => scrollY), 0);
    pass('shared link opens its viewer on load', now.search);
    await settled();
    await pause(900);
    await shot('03-deep-link-landing');
    await page.locator('[data-viewer-close]').click();
    await closed();
    await page.waitForTimeout(200);
    now = await where();
    assert.equal(new URL(page.url()).origin, origin);
    assert.equal(now.search, '');
    const placed = await page.evaluate((i) => {
      const { top, bottom } = window.__tinyWorlds[i].host.getBoundingClientRect();
      return { top, bottom, inView: top < innerHeight && bottom > 0, onShelf: window.__tinyWorlds[i].stage.mode === 'card' };
    }, last);
    assert(placed.inView && placed.onShelf, JSON.stringify(placed));
    pass('closing a shared link stays on the site with its shelf in view', JSON.stringify(placed));
    await pause(700);
    await shot('04-deep-link-closed');

    // 7. An unknown slug shows the shelf and is cleaned from the address.
    await page.goto(`${origin}/?world=nonsense&keep=2`);
    await ready(0);
    await page.waitForTimeout(400);
    assert(!await viewer.isVisible());
    assert.equal((await where()).search, '?keep=2');
    pass('unknown slug is ignored and removed', '?world=nonsense&keep=2 -> ?keep=2');

    assert.deepEqual(errors, []);
    pass('no console errors or page errors');
  } finally {
    await close();
    if (video) {
      const file = await video.path();
      fs.renameSync(file, `${output}/url-history-flow.webm`);
      console.log('Video:', `${output}/url-history-flow.webm`);
    }
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
