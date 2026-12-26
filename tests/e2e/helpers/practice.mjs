import { expect } from '@playwright/test';
import { enterGame } from './enter-game.mjs';
import { RELIC } from '../../../server/dist/constants/gameConstants.js';

export const LESSONS = ['basics', 'combat', 'defense', 'blackhole', 'weapon', 'asteroid'];
export const CORE_LESSONS = ['basics', 'combat', 'defense'];
export const readPractice = page => page.evaluate(() => {
  const mode = window.game.currentGameMode, manager = mode.multiplayerManager, state = manager.getState(), p = manager.getLocalPlayer(), v = state.practice;
  const t = state.players.get(v.targetId);
  return { ...v.toJSON(), room: manager.getRoom().id, time: state.time, worldWidth: state.worldWidth, worldHeight: state.worldHeight, relic: state.relic.toJSON(),
    me: { x: p.x + p.width / 2, y: p.y + p.height / 2, gems: p.gems, width: p.width, facing: p.facing, inhaling: p.inhaling, gulping: p.gulping, mouth: p.mouth,
      injured: p.breathingBlocked, injuryEnds: p.injuredUntil, state: p.state, stamina: mode.stamina, protected: p.spawnProtected, relicCometReady: p.relicCometReady },
    target: t ? { x: t.x + t.width / 2, y: t.y + t.height / 2, width: t.width, gems: t.gems, injured: t.breathingBlocked } : null };
});
export async function openLesson(page, lesson = 'basics', sequence = false) {
  await page.addInitScript(() => localStorage.setItem('ascend.mouseFollow', 'off'));
  await enterGame(page);
  await page.waitForFunction(() => !!window.game?.currentGameMode?.multiplayerManager?.getLocalPlayer());
  await page.evaluate(() => window.drawerUI.open());
  await page.getByRole('button', { name: 'Practice / Tutorials', exact: true }).click();
  if (sequence) await page.getByRole('button', { name: 'Start tutorial', exact: true }).click();
  else await page.locator(`[data-lesson="${lesson}"]`).click();
  await page.waitForFunction(id => window.game?.currentGameMode?.multiplayerManager?.getState()?.practice?.lesson === id && ['ready','waiting'].includes(window.game.currentGameMode.multiplayerManager.getState().practice.phase), lesson);
  await settled(page);
  await expect(page.locator('.practice-instruction')).toBeVisible();
  // Wait for the closing menu/backdrop to release the actual play surface before a gesture starts.
  await page.locator('canvas.game-canvas').click({ position: { x: 10, y: 250 } });
}
export const settled = page => page.waitForFunction(() => {
  const m = window.game.currentGameMode;
  return m.renderView && m.practiceReset === m.multiplayerManager.getState().practice.resetSerial;
});

/** Turn a loaded mouth with real left/right keys, then let the server settle each release. */
export async function aimLoadedKeyboard(page, dx, dy) {
  const angle = Math.atan2(dy, dx);
  const { me: { gulping: captive } } = await readPractice(page);
  for (let attempt = 0; attempt < 6; attempt++) {
    const { me } = await readPractice(page);
    if (!captive || me.gulping !== captive) return;
    const error = Math.atan2(Math.sin(angle - me.facing), Math.cos(angle - me.facing));
    if (Math.abs(error) <= .06) return;
    const direction = Math.sign(error), key = direction > 0 ? 'ArrowRight' : 'ArrowLeft';
    await page.keyboard.down(key);
    try {
      // Use the visible predicted facing to release before a network update can overshoot.
      await page.waitForFunction(({ angle, captive, direction }) => {
        const mode = window.game.currentGameMode;
        const error = Math.atan2(Math.sin(angle - mode.localFacing), Math.cos(angle - mode.localFacing));
        return mode.multiplayerManager.getLocalPlayer()?.gulping !== captive || direction * error <= .025;
      }, { angle, captive, direction }, { timeout: 2500 });
    } finally {
      await page.keyboard.up(key);
    }
    await page.waitForFunction(captive => {
      const mode = window.game.currentGameMode;
      return mode.multiplayerManager.getLocalPlayer()?.gulping !== captive || mode.keyboardTurn?.direction === 0;
    }, captive, { timeout: 2000 });
    const { time } = await readPractice(page);
    await page.waitForFunction(time => window.game.currentGameMode.multiplayerManager.getState().time >= time + 67,
      time, { timeout: 2000 });
  }
  throw Error('Loaded keyboard aim did not settle on the requested direction');
}

/** Chromium sends trusted touches; WebKit uses explicit pointer events. Neither changes game state. */
export async function practiceInput(page, browserName, hasTouch) {
  const points = new Map(), keys = new Set();
  const cdp = hasTouch && browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
  let held = false;
  const touch = async (type, id, x, y) => {
    const released = points.get(id);
    if (type === 'touchEnd') points.delete(id); else points.set(id, { id, x, y, radiusX: 8, radiusY: 8 });
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' && released ? [released] : [...points.values()] });
    else await page.evaluate(({ type, id, x, y }) => {
      const kind = type === 'touchStart' ? 'pointerdown' : type === 'touchMove' ? 'pointermove' : 'pointerup';
      (kind === 'pointerdown' ? document.querySelector('canvas.game-canvas') : window).dispatchEvent(new PointerEvent(kind, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    }, { type, id, x: type === 'touchEnd' ? released?.x ?? x : x, y: type === 'touchEnd' ? released?.y ?? y : y });
  };
  const release = async id => { if (points.has(id)) { const p = points.get(id); await touch('touchEnd', id, p.x, p.y); } };
  const move = async (dx = 0, dy = 0) => {
    if (hasTouch) {
      if (Math.hypot(dx, dy) < .1) { await release(1); return; }
      const y = page.viewportSize().height - 100;
      if (!points.has(1)) await touch('touchStart', 1, 96, y);
      // A unit direction must reach full input. The real stick radius is up to
      // 68px; the old 56px gesture delivered only about 96% on Android.
      await touch('touchMove', 1, 96 + dx * 80, y + dy * 80);
    } else {
      const next = new Set([dx > .2 && 'ArrowRight', dx < -.2 && 'ArrowLeft', dy > .2 && 'ArrowDown', dy < -.2 && 'ArrowUp'].filter(Boolean));
      for (const k of keys) if (!next.has(k)) { await page.keyboard.up(k); keys.delete(k); }
      for (const k of next) if (!keys.has(k)) { await page.keyboard.down(k); keys.add(k); }
    }
  };
  const releaseAction = async () => { if (hasTouch) await release(2); else if (held) await page.keyboard.up('Space'); held = false; };
  const hold = async () => {
    if (held) return;
    if (hasTouch) { const { width, height } = page.viewportSize(); await touch('touchStart', 2, width - 74, height - 80); }
    else await page.keyboard.down('Space');
    held = true;
  };
  const aim = async (dx, dy) => {
    if (!hasTouch) {
      if ((await readPractice(page)).me.gulping) { await move(); await aimLoadedKeyboard(page, dx, dy); }
      else await move(dx, dy);
      return;
    }
    // Use a light push so turning doesn't walk the learner into the rival.
    await move(dx * .32, dy * .32);
  };
  const tap = async () => { await releaseAction(); await hold(); await page.waitForTimeout(45); await releaseAction(); };
  const tapButton = async locator => {
    if (!hasTouch) { await locator.click(); return; }
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) throw Error('Button is not visible');
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (cdp) {
      await touch('touchStart', 3, x, y);
      await touch('touchEnd', 3, x, y);
    } else await locator.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 3, clientX: x, clientY: y });
  };
  const stop = async () => { await move(); await releaseAction(); };
  const prepareMovement = async () => { if (hasTouch && !points.has(1)) await touch('touchStart', 1, 96, page.viewportSize().height - 100); };
  return { move, prepareMovement, hold, aim, tap, tapButton, releaseAction, stop, touch: hasTouch, close: async () => { await stop(); if (cdp) await cdp.detach(); } };
}

/** Read state to select human inputs; never send lesson completion, teleport or reward commands. */
export async function playPractice(page, input, { until = v => v.phase === 'complete', onStage = async () => {}, maxMs = 75000 } = {}) {
  const end = Date.now() + maxMs;
  let last = '', serial = -1, fired = '', cast = '', haul = null;
  while (Date.now() < end) {
    const v = await readPractice(page);
    if (until(v)) { await input.stop(); return v; }
    if (v.resetSerial !== serial) { await input.stop(); await settled(page); serial = v.resetSerial; }
    const key = `${v.lesson}/${v.stage}/${v.attempt}`, pose = `${key}/${v.phase}`;
    if (pose !== last) { await onStage(v); last = pose; }
    if (v.phase === 'ready') {
      await input.stop();
      const readyButton = page.getByRole('button', { name: 'Ready', exact: true });
      if (input.touch) await readyButton.tap(); else await readyButton.click();
      await page.waitForFunction(attempt => {
        const view = window.game.currentGameMode.multiplayerManager.getState().practice;
        return view.attempt !== attempt || view.phase !== 'ready';
      }, v.attempt, {timeout:10000});
      continue;
    }
    if (!['waiting', 'resolving'].includes(v.phase)) { await input.stop(); await page.waitForTimeout(60); continue; }
    const dx = v.target ? v.target.x - v.me.x : 0, dy = v.target ? v.target.y - v.me.y : 0, distance = Math.max(1, Math.hypot(dx, dy));
    if (v.lesson === 'basics') {
      if (v.stage === 'grow') {
        const x = v.objectiveX - v.me.x, y = v.objectiveY - v.me.y, length = Math.max(1, Math.hypot(x, y));
        await input.move(x / length, y / length);
      } else if (v.stage === 'snatch' && v.cue !== 'loaded') {
        fired = '';
        const x = v.objectiveX - v.me.x, y = v.objectiveY - v.me.y, length = Math.max(1, Math.hypot(x, y));
        if (Math.abs(Math.atan2(Math.sin(Math.atan2(y, x) - v.me.facing), Math.cos(Math.atan2(y, x) - v.me.facing))) > .3) await input.move(x / length * .4, y / length * .4);
        else { await input.move(); await input.hold(); }
      } else if (v.stage === 'bonk' || v.stage === 'snatch') {
        // Face the giant with an ordinary push, then a fresh tap spits the critter.
        await input.releaseAction();
        const error = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - v.me.facing), Math.cos(Math.atan2(dy, dx) - v.me.facing)));
        if (v.me.mouth && error > .2) await input.move(dx / distance * .4, dy / distance * .4);
        else if (v.me.mouth && fired !== key) { await input.stop(); await page.waitForTimeout(75); await input.tap(); fired = key; }
      } else {
        const error = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - v.me.facing), Math.cos(Math.atan2(dy, dx) - v.me.facing)));
        await input.move(...(v.target && !v.me.gulping && error > .3 ? [dx / distance * .4, dy / distance * .4] : [0, 0])); await input.hold();
      }
    } else if (v.lesson === 'combat') {
      if (v.stage === 'lead') {
        // Look straight up and tap just before the crossing rival reaches that line.
        if (v.me.gulping && fired !== key && dx > -52 && dx < 0) {
          await input.stop(); await input.tap(); fired = key;
        }
      } else if (v.stage === 'shatter' || v.stage === 'wound') {
        await input.stop();
        const error = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - v.me.facing), Math.cos(Math.atan2(dy, dx) - v.me.facing)));
        if (v.me.gulping && error > .08) await input.aim(dx / distance, dy / distance);
        else if (v.me.gulping && fired !== key) { await input.stop(); await page.waitForTimeout(75); await input.tap(); fired = key; }
      } else {
        if (v.cue === 'close') await input.hold(); else await input.releaseAction();
        await input.move(dx / distance, dy / distance);
      }
    } else if (v.lesson === 'defense') {
      await input.move(1, 0);
      if (v.stage === 'rear-cover' && v.cue === 'attacking' && cast !== key) { await input.tap(); cast = key; }
    } else if (v.lesson === 'blackhole') {
      await input.move();
      if (v.stage === 'capture') await input.hold();
      else if (v.me.gulping && fired !== key) { await input.releaseAction(); await page.waitForTimeout(60); await input.tap(); fired = key; }
    } else if (v.lesson === 'asteroid') {
      await input.releaseAction();
      if (v.stage === 'hook') {
        const x = v.relic.x - v.me.x, y = v.relic.y - v.me.y, length = Math.max(1, Math.hypot(x, y));
        await input.move(x / length, y / length);
      } else if (v.stage === 'tow') {
        if (haul?.key !== key) {
          // Approach on an eight-way heading available equally to a keyboard or joystick.
          const angle = Math.round(Math.atan2(v.relic.relayY - v.relic.y, v.relic.relayX - v.relic.x) / (Math.PI / 4)) * Math.PI / 4;
          haul = { key, x: Math.cos(angle), y: Math.sin(angle), aligned: false };
        }
        const offset = v.me.width / 2 + RELIC.RADIUS + RELIC.TOW_GAP;
        const endX = Math.max(v.me.width / 2 + 12, Math.min(v.worldWidth - v.me.width / 2 - 12, v.relic.relayX + haul.x * offset));
        const endY = Math.max(v.me.width / 2 + 12, Math.min(v.worldHeight - v.me.width / 2 - 12, v.relic.relayY + haul.y * offset));
        const stageX = endX - haul.x * 400, stageY = endY - haul.y * 400;
        const x = stageX - v.me.x, y = stageY - v.me.y, length = Math.max(1, Math.hypot(x, y));
        if (length < 35) haul.aligned = true;
        await input.move(haul.aligned ? haul.x : x / length, haul.aligned ? haul.y : y / length);
      } else if (v.stage === 'strike' && v.cue !== 'inbound' && fired !== key) {
        await input.move();
        await page.getByRole('button', { name: 'Aim asteroid', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Launch an asteroid' });
        const map = dialog.getByRole('group', { name: 'Arena map' });
        const box = await map.boundingBox();
        const world = await page.evaluate(() => { const s = window.game.currentGameMode.multiplayerManager.getState(); return { width: s.worldWidth, height: s.worldHeight }; });
        const scale = Math.min(box.width / world.width, box.height / world.height);
        const position = { x: (box.width - world.width * scale) / 2 + v.target.x * scale, y: (box.height - world.height * scale) / 2 + v.target.y * scale };
        if (input.touch) { await map.tap({ position }); await dialog.getByRole('button', { name: 'Launch asteroid', exact: true }).tap(); }
        else await map.click({ position });
        fired = key;
      } else await input.move();
    } else if (v.lesson === 'weapon') {
      await input.releaseAction();
      if (v.stage === 'collect') {
        const part = await page.evaluate(() => { const m = window.game.currentGameMode.multiplayerManager, p = m.getState().pinwheel.parts.find(p => p.carriedBy !== m.localSessionId); return p ? { x: p.x, y: p.y } : null; });
        if (part) { const x = part.x - v.me.x, y = part.y - v.me.y, length = Math.max(1, Math.hypot(x, y)); await input.move(x / length, y / length); }
      } else if (v.stage === 'place') {
        await input.stop();
        const button = page.getByRole('button', { name: /Place weapon/ });
        // A state patch can arrive before the next render exposes the control.
        // Use an available human action, rather than an ignored pre-render E press.
        await expect(button).toBeVisible();
        await expect(button).toBeEnabled();
        if (input.touch) await button.tap(); else await page.keyboard.press('e');
        await page.waitForFunction(attempt => {
          const view = window.game.currentGameMode.multiplayerManager.getState().practice;
          return view.attempt !== attempt || view.stage !== 'place' || view.phase !== 'waiting';
        }, v.attempt, {timeout:10000});
      } else await input.move();
    }
    await page.waitForTimeout(55);
  }
  const state = await readPractice(page);
  throw Error(`Tutorial stalled: ${JSON.stringify(state)}`);
}
