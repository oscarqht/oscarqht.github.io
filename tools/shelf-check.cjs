// Run from the repository root with Playwright and the Alpha Bro launcher.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

async function run(phone) {
  const { launchBrowser } = await import(process.env.ALPHA_BRO_BROWSER_LAUNCHER);
  const viewport = phone ? { width: 390, height: 844 } : { width: 1280, height: 1400 };
  const { context, close } = await launchBrowser(chromium, {
    webgl: true, context: { viewport, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' },
  });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
      if (m.type() === 'warning') console.warn(m.text());
    });
    await page.route('https://shelf.test/**', (route) => {
      const file = new URL(route.request().url()).pathname.slice(1) || 'index.html';
      return route.fulfill({ path: path.resolve(file) });
    });
    await page.route('https://get.geojs.io/**', (r) => r.fulfill({ json: { latitude: '1.35', longitude: '103.8' } }));
    await page.route('https://api.open-meteo.com/**', (r) => r.fulfill({ json: { current: { weather_code: 0 } } }));
    await page.goto('https://shelf.test');
    await page.waitForFunction((n) => document.querySelectorAll('.is-3d').length >= n, phone ? 2 : 6);
    const angle = () => page.evaluate(async () => (await import('/js/shelf.js')).shelf.angle);
    const viewer = page.locator('.viewer');
    const key = (k) => page.keyboard.press(k);
    const spot = (i) => page.evaluate((i) => window.__tinyWorlds[i].stage.spot(), i);
    const framing = () => page.evaluate(async () => {
      const { surroundings } = await import('/js/stage.js');
      const room = [...surroundings].find((r) => !r.viewer);
      const { camera, target } = window.__tinyWorlds[0].stage;
      return {
        distance: camera.position.distanceTo(target).toFixed(6),
        fov: camera.fov,
        boards: room.uniforms.uBoard.value.map((board) => board.toArray()),
      };
    });
    const front = await framing();
    const checkOrbit = async (turned) => {
      await page.waitForFunction((a) => window.__tinyWorlds[0].stage.angle === a, turned);
      assert.deepEqual(await framing(), front);
      assert(await page.evaluate(() => ['.site-header', '.world__caption'].every((selector) => {
        const matrix = new DOMMatrix(getComputedStyle(document.querySelector(selector)).transform);
        return Math.abs(matrix.m13) > 0.05 && Math.abs(matrix.m12) > 0.01;
      })));
      console.log('PASS text rotation, fixed lens, board spacing and camera radius', front.distance);
    };
    assert.equal(await angle(), 0);
    const first = await spot(0);
    if (phone) {
      const session = await context.newCDPSession(page);
      const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
      const swipe = async (x, y, dx, dy) => {
        await touch('touchStart', [{ x, y }]);
        for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: x + dx * i / 8, y: y + dy * i / 8 }]);
        await touch('touchEnd', []);
      };
      await swipe(first.x, first.y, 90, 2);
      const turned = await angle();
      assert(turned > 0.19 && turned < 0.25);
      await checkOrbit(turned);
      assert(!await viewer.isVisible());
      await page.touchscreen.tap(first.x, first.y);
      await viewer.waitFor();
      await touch('touchStart', [{ x: 150, y: 300 }, { x: 240, y: 300 }]);
      await touch('touchMove', [{ x: 100, y: 300 }, { x: 290, y: 300 }]);
      await touch('touchEnd', []);
      await page.waitForFunction(() => window.__tinyWorlds[0].stage.zoom > 1.5);
      await page.locator('[data-viewer-close]').tap();
      await swipe(180, 530, 2, -330);
      await page.waitForFunction(() => scrollY > 200);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForFunction((a) => window.__tinyWorlds[5].stage?.angle === a, turned);
      assert.equal(await angle(), turned);
      console.log('PASS touch drag, pinch, back, native vertical scroll and last shelf angle', turned);
    } else {
      const drag = async (x, y, dx) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y, { steps: 6 });
        await page.mouse.up();
        assert(!await viewer.isVisible());
      };
      await drag(first.x, first.y, 120);
      const turned = await angle();
      assert(turned > 0.1);
      await page.waitForTimeout(300);
      assert.equal(await angle(), turned);
      await drag(10, 200, 380);
      assert.equal(await angle(), 0.3);
      await checkOrbit(0.3);
      await drag(650, first.y + first.unit * 1.8, -630);
      assert.equal(await angle(), -0.3);
      await checkOrbit(-0.3);
      await key('ArrowRight');
      assert(await angle() > -0.3);
      await key('ArrowLeft');
      await page.waitForFunction(() => window.__tinyWorlds.every(({ stage }) => stage.angle === -0.3));
      const maxError = await page.evaluate(async () => {
        const { shelfSpot } = await import('/js/stage.js');
        return Math.max(...window.__tinyWorlds.map(({ host, stage }) => {
          if (stage.spin.rotation.y !== stage.restYaw) throw new Error('Model turned on shelf');
          const a = shelfSpot(host), b = stage.spot();
          return Math.hypot(a.x - b.x, a.y - b.y);
        }));
      });
      assert(maxError < 1.5);
      console.log('PASS drag, limits, reduced motion, keys and six camera centres, max error (px)', maxError);
      for (let i = 0; i < 6; i++) {
        const at = await spot(i);
        await page.mouse.click(at.x, at.y);
        await viewer.waitFor();
        assert.equal(await page.locator('#viewer-title').textContent(), await page.locator('.world h2').nth(i).textContent());
        await key('ArrowRight');
        await key('ArrowUp');
        await page.mouse.move(600, 470);
        await page.mouse.wheel(0, -150);
        await page.waitForFunction((i) => {
          const s = window.__tinyWorlds[i].stage;
          return s.yaw !== s.restYaw && s.zoomEased > 1.12 && s.pitch < 0.55;
        }, i);
        await key('Escape');
        await viewer.waitFor({ state: 'hidden' });
        assert.equal(await angle(), -0.3);
        assert(await page.evaluate((i) => {
          const s = window.__tinyWorlds[i].stage;
          return s.spin.rotation.y === s.restYaw && s.zoom === 1 && s.yawVel === 0;
        }, i));
      }
      await key('Enter');
      await viewer.waitFor();
      await page.locator('[data-viewer-next]').click();
      await page.waitForFunction(() => window.__tinyWorlds[0].stage.mode === 'viewer');
      await key('Escape');
      await viewer.waitFor({ state: 'hidden' });
      await page.locator('.time__button').click();
      await key('ArrowRight');
      assert.equal(await angle(), -0.3);
      console.log('PASS projected clicks on all six, viewer keys, wheel, return, navigation and slider isolation');
      await page.addInitScript(() => { window.WebGL2RenderingContext = undefined; });
      await page.reload();
      assert.equal(await page.locator('.diorama__canvas').count(), 0);
      assert(await page.evaluate(() => [...document.querySelectorAll('.diorama__poster')].every((img) => img.naturalWidth)));
      assert(!await page.locator('.lede span').isVisible());
      console.log('PASS static fallback without WebGL2');
    }
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
}

run(false).then(() => run(true)).catch((e) => { console.error(e); process.exitCode = 1; });
