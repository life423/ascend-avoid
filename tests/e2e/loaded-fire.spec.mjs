import { expect, test } from '@playwright/test';
import { position, start, withCapturedPeer } from './helpers/arena-controls.mjs';

test.skip(process.env.E2E_TEST_HOOKS !== '1', 'requires an isolated local room');
test.beforeEach(async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'touch only');
  await start(page);
});

// Synthetic canvas events let both engines exercise the exact 24 px boundary.
// Use real timestamps except when testing the time boundary itself.
async function gesture(page, path, duration) {
  return page.evaluate(async ({ path, duration }) => {
    const mode = window.game.currentGameMode;
    const canvas = mode.controls.canvas, box = canvas.getBoundingClientRect();
    const at = performance.now();
    const emit = (type, [x, y = 0], offset) => {
      const e = new PointerEvent(type, {
        pointerId: 42, pointerType: 'touch', bubbles: true, cancelable: true,
        clientX: box.left + (canvas.width - 96 + x) * box.width / canvas.width,
        clientY: box.top + (canvas.height - 96 + y) * box.height / canvas.height,
      });
      if (duration != null) Object.defineProperty(e, 'timeStamp', { value: at + offset });
      canvas.dispatchEvent(e);
    };
    emit('pointerdown', [0], 0);
    for (const point of path) {
      emit('pointermove', point, 0);
      if (duration == null) await new Promise(resolve => setTimeout(resolve, 30));
    }
    emit('pointerup', path.at(-1), duration);
  }, { path, duration });
}

async function loaded(page, baseURL, check) {
  await withCapturedPeer(page, baseURL, { dragUp: false }, async peer => {
    await page.evaluate(() => window.captureAimEmit('pointerup', 31, 0, 0));
    await page.waitForFunction(id => {
      const m = window.game.currentGameMode;
      return m.aimedCaptive === id && m.controls.action === 'FIRE';
    }, peer.sessionId);
    await check(peer.state.players.get(peer.sessionId));
  });
}

async function expectShot(page, payload, angle) {
  await expect.poll(() => payload.flying).toBe(true);
  expect(Math.atan2(payload.flightVy, payload.flightVx)).toBeCloseTo(angle, 2);
  await page.waitForFunction(() => !window.game.currentGameMode.multiplayerManager.getLocalPlayer()?.gulping);
}

for (const distance of [0, 12, 13, 23, 24]) {
  test(`FIRE tap with ${distance} px drift keeps the current heading`, async ({ page, baseURL }) => {
    await loaded(page, baseURL, async payload => {
      // At 24, wobble back and forth well beyond 24 px of total path length.
      await gesture(page, distance === 24 ? [[24], [-24], [24]] : [[distance]]);
      await expectShot(page, payload, -Math.PI / 2);
    });
  });
}

for (const path of [[[25]], [[36]], [[26], [6]]]) {
  test(`FIRE drag ${path.join(' → ')} px never fires or overrides the stick`, async ({ page, baseURL }, info) => {
    await loaded(page, baseURL, async payload => {
      if (path[0][0] === 36) await page.screenshot({ path: info.outputPath('stick.png'), scale: 'css' });
      await gesture(page, path);
      await page.waitForTimeout(250);
      expect((await position(page)).facing).toBeCloseTo(-Math.PI / 2, 2);
      expect(payload.flying).toBe(false);
      await page.evaluate(() => {
        const y = innerHeight - 96;
        window.captureAimEmit('pointerdown', 32, 96, y);
        window.captureAimEmit('pointermove', 32, 28, y);
      });
      const x = (await position(page)).x;
      await expect.poll(async () => (await position(page)).x).toBeLessThan(x - 10);
      await expect.poll(async () => Math.abs((await position(page)).facing)).toBeCloseTo(Math.PI, 2);
      if (path[0][0] === 36) {
        // The gold chevron follows the left stick, even after a right-side swipe.
        await expect.poll(() => page.evaluate(() => {
          const m = window.game.currentGameMode, view = m.renderView, c = m.controls.canvas;
          const p = m.multiplayerManager.getLocalPlayer();
          const left = c.width / 2 + (m.predicted.x - view.x) * view.scale;
          const cy = c.height / 2 + (m.predicted.y + p.height / 2 - view.y) * view.scale;
          const data = c.getContext('2d').getImageData(Math.round(left - 17), Math.round(cy - 9), 11, 18).data;
          let gold = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] > 225 && data[i + 1] > 165 && data[i + 2] < 145) gold++;
          }
          return gold;
        })).toBeGreaterThan(28);
        await page.screenshot({ path: info.outputPath('stick-aim.png'), scale: 'css' });
      }
      await gesture(page, [[0, 20]]);
      await expect.poll(() => payload.flying).toBe(true);
      expect(Math.abs(Math.atan2(payload.flightVy, payload.flightVx))).toBeCloseTo(Math.PI, 2);
    });
  });
}

test('short drags aim by stick travel while carrying a captive', async ({ page, baseURL }) => {
  await loaded(page, baseURL, async payload => {
    const push = fraction => page.evaluate(f => {
      const controls = window.game.currentGameMode.controls;
      const box = controls.canvas.getBoundingClientRect();
      const radius = controls.stickRadius * box.width / controls.canvas.width;
      const x = box.width / 4, y = box.height * .75;
      if (!controls.stickVector) window.captureAimEmit('pointerdown', 32, x, y);
      window.captureAimEmit('pointermove', 32, x + f * radius, y);
    }, fraction);

    // Just above the walking dead zone, an unsteady thumb keeps the previous aim.
    await push(.28);
    await page.waitForFunction(() => window.game.currentGameMode.sentSteer.x > 0);
    expect(await page.evaluate(() => window.game.currentGameMode.aim.y)).toBeCloseTo(-1);
    await push(.30);
    await expect.poll(async () => (await position(page)).facing).toBeCloseTo(0, 3);
    await page.evaluate(() => window.captureAimEmit('pointerup', 32, 0, 0));
    await gesture(page, [[0]]);
    await expectShot(page, payload, 0);
  });
});

test('compact stick steadies repeated reversals and fires along the final fine correction', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await loaded(page, baseURL, async payload => {
    const turns = await page.evaluate(() => {
      const controls = window.game.currentGameMode.controls;
      const box = controls.canvas.getBoundingClientRect();
      const arm = .32 * controls.stickRadius * box.width / controls.canvas.width;
      const x = box.width / 4, y = box.height * .7;
      let previous = { x: 0, y: -1 };
      let time = performance.now() - 200;
      // Control the input sample interval independently of browser rendering speed.
      const sample = degrees => {
        const a = degrees * Math.PI / 180;
        window.captureAimEmit('pointermove', 32, x + arm * Math.sin(a), y - arm * Math.cos(a));
        const v = controls.stickVector;
        time += 1000 / 60;
        previous = controls.loadedStickAim(v, Math.hypot(v.x, v.y), previous, time, 1 / 60);
        return Math.atan2(previous.x, -previous.y) * 180 / Math.PI;
      };
      window.captureAimEmit('pointerdown', 32, x, y);
      return [0, 3, -3, 3, 45, 0, 3, -3, 3, .5, .5].map(sample);
    });
    expect(turns[1]).toBeCloseTo(3);
    expect(turns[2]).toBeCloseTo(-3);
    expect(Math.abs(turns[3])).toBeLessThan(3);
    expect(turns[4]).toBeCloseTo(45);
    expect(turns.at(-1)).toBeCloseTo(.5);
    const angle = -89.5 * Math.PI / 180;
    await expect.poll(async () => (await position(page)).facing).toBeCloseTo(angle, 3);
    await page.evaluate(() => window.captureAimEmit('pointerup', 32, 0, 0));
    await gesture(page, [[0]]);
    await expectShot(page, payload, angle);
  });
});

test('compact aim keeps reversals across repeated frames but settles a held direction promptly', async ({ page }) => {
  await page.setViewportSize({ width: 997, height: 448 });
  await page.waitForFunction(() => window.game.currentGameMode.controls.canvas.height <= 448);
  const traces = await page.evaluate(() => {
    const c = window.game.currentGameMode.controls;
    const frame = 1000 / 120;
    const radians = Math.PI / 180;
    return [[3], [6], [2, 5, 3, 6]].map(gaps => {
      let now = 0, previous = { x: 0, y: -1 };
      const input = (angle, frames) => {
        const a = angle * radians;
        const steer = { x: .12 * Math.sin(a), y: -.12 * Math.cos(a) };
        const result = [];
        for (let i = 0; i < frames; i++) {
          now += frame;
          previous = c.loadedStickAim(steer, .12, previous, now, frame / 1000);
          result.push(Math.atan2(previous.x, -previous.y) / radians);
        }
        return result;
      };
      c.canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', pointerId: 71, clientX: 90, clientY: 340 }));
      const turns = [0, 3, -3, 3].map((angle, i) => input(angle, gaps[i % gaps.length])[0]);
      // Keep moving just below the aim threshold for 100 ms, then reverse.
      // This is distinct from holding the same aim for that interval.
      for (let i = 0; i < 12; i++) {
        now += frame;
        c.loadedStickAim({ x: 0, y: -.05 }, .05, previous, now, frame / 1000);
      }
      const returned = input(-3, 1)[0];
      const held = input(.5, 16);
      const resumed = input(-3, 1)[0];
      window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 71 }));
      return { turns, returned, held, resumed };
    });
  });
  for (const { turns, returned, held, resumed } of traces) {
    expect(turns[1]).toBeCloseTo(3);
    expect(turns[2]).toBeCloseTo(-3);
    expect(Math.abs(turns[3])).toBeLessThan(2.9);
    expect(Math.abs(returned)).toBeLessThan(2.9);
    expect(held[2]).toBeCloseTo(.5);
    expect(resumed).toBeCloseTo(-3);
  }
});

test('a 180 ms tap fires and 181 ms cannot fire even between frames', async ({ page, baseURL }) => {
  await loaded(page, baseURL, async payload => {
    await gesture(page, [[13]], 181);
    await page.waitForTimeout(250);
    expect(payload.capturedBy).toBeTruthy();
    await gesture(page, [[24]], 180);
    await expectShot(page, payload, -Math.PI / 2);
  });
});

test('holding FIRE past the tap window never fires on release', async ({ page, baseURL }) => {
  await loaded(page, baseURL, async payload => {
    await page.evaluate(() => window.captureAimEmit('pointerdown', 38, innerWidth - 96, innerHeight - 96));
    await page.waitForTimeout(250);
    await page.evaluate(() => window.captureAimEmit('pointerup', 38, innerWidth - 96, innerHeight - 96));
    await page.waitForTimeout(200);
    expect(payload.capturedBy).toBeTruthy();
    await gesture(page, [[0]]);
    await expectShot(page, payload, -Math.PI / 2);
  });
});
