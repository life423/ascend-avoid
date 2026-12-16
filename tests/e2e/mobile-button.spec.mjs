import { test, expect } from '@playwright/test';
import { enterGame } from './helpers/enter-game.mjs';

test('a touch anchors the stick until release and keeps full travel clear of INHALE', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'touch controls');
  await page.setViewportSize({ width: 360, height: 640 });
  await enterGame(page);
  await page.waitForFunction(() => !!window.game?.currentGameMode?.controls);
  const sample = await page.evaluate(() => {
    const controls = window.game.currentGameMode.controls;
    const canvas = controls.canvas, box = canvas.getBoundingClientRect();
    const fire = (type, id, x, y) => {
      const target = type === 'pointerdown' ? canvas : window;
      target.dispatchEvent(new PointerEvent(type, {
        pointerType: 'touch', pointerId: id, clientX: box.left + x, clientY: box.top + y, cancelable: true,
      }));
    };
    const read = () => {
      const s = controls.stickLayout(), a = controls.actionLayout();
      const reach = Math.max(s.radius, Math.hypot(s.dx, s.dy) + s.knob);
      return {
        x: s.x * box.width / canvas.width, y: s.y * box.height / canvas.height,
        actionX: a.x * box.width / canvas.width, actionY: a.y * box.height / canvas.height,
        direction: controls.vector(0, 0, 20),
        gap: Math.hypot(a.x - s.x, a.y - s.y) - reach - a.radius,
        edge: Math.min(s.x, s.y, canvas.height - s.y) - reach,
      };
    };
    const rest = read();
    fire('pointerdown', 9, 290, 550);
    const actionOnly = read();
    fire('pointercancel', 9, 290, 550);
    fire('pointerdown', 8, rest.x, rest.y);
    const homePress = read();
    fire('pointerup', 8, rest.x, rest.y);
    fire('pointerdown', 10, 135, 512);
    const start = read();
    fire('pointerdown', 11, 290, 550);
    fire('pointermove', 10, 177, 512);
    const dragging = read();
    fire('pointercancel', 11, 290, 550);
    const stillSteering = read();
    fire('pointerup', 10, 177, 512);
    const released = read();
    fire('pointerdown', 12, 175, 560);
    fire('pointermove', 12, 217, 560);
    const near = read();
    fire('pointermove', 12, 260, 560);
    const extended = read();
    fire('pointercancel', 12, 260, 560);
    fire('pointerdown', 13, 24, 604);
    fire('pointermove', 13, 0, 640);
    const corner = read();
    fire('pointercancel', 13, 0, 640);
    return { rest, actionOnly, homePress, start, dragging, stillSteering, released, near, extended, corner, cancelled: read() };
  });
  // Preserve the original 68px stick radius plus 28px padding on this viewport.
  expect(sample.rest).toMatchObject({ x: 96, y: 544, actionX: 264, actionY: 544 });
  expect(sample.actionOnly).toEqual(sample.rest);
  expect(sample.homePress).toMatchObject({ x: 96, y: 544, direction: { x: 0, y: 0 } });
  for (const frame of Object.values(sample)) {
    expect(frame.actionX).toBe(sample.rest.actionX);
    expect(frame.actionY).toBe(sample.rest.actionY);
  }
  expect(sample.start).toMatchObject({ x: 135, y: 512, direction: { x: 0, y: 0 } });
  expect(sample.dragging).toMatchObject({ x: 135, y: 512 });
  expect(sample.dragging.direction.x).toBeGreaterThan(0);
  expect(sample.stillSteering).toEqual(sample.dragging);
  expect(sample.near.direction).toEqual(sample.dragging.direction);
  expect(sample.extended.direction).toEqual({ x: 1, y: 0 });
  expect(sample.extended.gap).toBeGreaterThanOrEqual(10);
  expect(sample.corner.edge).toBeGreaterThanOrEqual(2);
  expect(sample.released).toEqual(sample.rest);
  expect(sample.cancelled).toEqual(sample.rest);
});

test('only the overlapping control clears, including the extended joystick knob', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'touch controls');
  await page.addInitScript(() => localStorage.setItem('ascend.guideSeen', 'true'));
  await enterGame(page);
  await page.waitForFunction(() => !!window.game?.currentGameMode?.controls);
  const frames = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 360; canvas.height = 640;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const Controls = window.game.currentGameMode.controls.constructor;
    const c = new Controls(canvas);
    try {
      c.setInsets({ left: 8, right: 10, bottom: 20, top: 0 });
      c.stick = { id: 1, originX: 110, originY: 470, x: 110, y: 380 };
      const view = { x: 900, y: 1200, scale: .5, width: 720, height: 1280 };
      const stick = c.stickLayout(), action = c.actionLayout();
      const knobY = stick.y + stick.dy;
      const alpha = (x, y) => ctx.getImageData(x, y, 1, 1).data[3];
      const sample = (time, point) => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        c.beginTouchFrame(view, time);
        if (point) c.revealBody(view.x + (point.x - 180) / view.scale, view.y + (point.y - 320) / view.scale, 8);
        c.draw(ctx, time, { phase: 'ready' });
        return {
          knob: alpha(stick.x, knobY), button: alpha(action.x, action.y + 27),
          stickRim: alpha(stick.x + stick.knob, knobY), actionRim: alpha(action.x + action.radius, action.y),
          direction: c.vector(0, 0, 20),
        };
      };
      // Just inside the dragged knob, beyond the base circle even with the clearance margin.
      return [sample(0), sample(16, { x: stick.x, y: knobY - 20 }), sample(300, action), sample(600)];
    } finally { c.dispose(); }
  });
  const [idle, left, right, clear] = frames;
  expect(idle.knob).toBeGreaterThan(0);
  expect(left.knob).toBe(0);
  expect(left.button).toBe(idle.button);
  expect(right.knob).toBe(idle.knob);
  expect(right.button).toBeLessThan(idle.button / 4);
  expect(clear).toEqual(idle);
  for (const f of frames) {
    expect(f.stickRim).toBeGreaterThan(200);
    expect(f.actionRim).toBeGreaterThan(200);
    expect(f.direction).toEqual({ x: 0, y: -1 });
  }
});

test('mobile action labels are centered as a block with a consistent gap', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'touch button layout');
  await page.addInitScript(() => localStorage.setItem('ascend.guideSeen', 'true'));
  await enterGame(page);
  await page.waitForFunction(() => window.game?.currentGameMode?.lastView && window.game?.currentGameMode?.multiplayerManager?.getLocalPlayer() && !document.body.classList.contains('intro-playing'));
  await page.evaluate(() => document.fonts.ready);
  const layouts = await page.evaluate(() => {
    const controls = window.game.currentGameMode.controls;
    const output = [], saved = [controls.action, controls.puffCooldown, controls.puffNeedsBreath, controls.releaseToInhale];
    const canvas = document.createElement('canvas'); canvas.width = controls.canvas.width; canvas.height = controls.canvas.height;
    const ctx = canvas.getContext('2d'), original = ctx.fillText.bind(ctx);
    let boxes = [];
    ctx.fillText = function(text, x, y) {
      const m = this.measureText(text);
      boxes.push({ text, left: x - m.actualBoundingBoxLeft, right: x + m.actualBoundingBoxRight, top: y - m.actualBoundingBoxAscent, bottom: y + m.actualBoundingBoxDescent });
      original(text, x, y);
    };
    const {x:cx,y:cy,radius:r}=controls.actionLayout();
    for (const [action, cooldown, needs, release=false] of [['INHALE', 0, false], ['INHALE', 2.4, false], ['INHALE', 0, true], ['FIRE', 0, false], ['INJURED', 0, false], ['CAPTURED', 0, false], ['SPIT', 0, false], ['INHALE',0,false,true]]) {
      controls.action = action; controls.puffCooldown = cooldown; controls.puffNeedsBreath = needs; controls.releaseToInhale=release; boxes = [];
      controls.draw(ctx, performance.now(), { phase: 'ready' });
      output.push({ boxes, cx, cy, r });
    }
    [controls.action, controls.puffCooldown, controls.puffNeedsBreath, controls.releaseToInhale] = saved;
    return output;
  });
  for (const { boxes, cx, cy, r } of layouts) {
    expect(boxes.length).toBeGreaterThanOrEqual(1);
    for (const b of boxes) {
      expect(Math.abs((b.left + b.right) / 2 - cx)).toBeLessThan(.1);
      expect(b.left,b.text).toBeGreaterThan(cx - r + 10); expect(b.right,b.text).toBeLessThan(cx + r - 10);
    }
    expect(Math.abs((boxes[0].top + boxes.at(-1).bottom) / 2 - cy)).toBeLessThan(.1);
    if (boxes.length === 2) expect(boxes[1].top - boxes[0].bottom).toBeCloseTo(8, 1);
  }
  await page.screenshot({ path: test.info().outputPath('mobile-button-centered.png') });
});
