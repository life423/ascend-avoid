import { expect } from '@playwright/test';
import { enterGame } from './enter-game.mjs';
import { Client } from 'colyseus.js';

export async function start(page) {
  await page.route('**/matchmake/joinOrCreate/game_room', route => route.continue({
    url: route.request().url().replace('/joinOrCreate/', '/create/'),
    postData: JSON.stringify({ ...route.request().postDataJSON(), testBots: 0, testFieldGems: 0 }),
  }));
  await enterGame(page);
  await waitForArena(page);
}
export async function waitForArena(page) {
  await page.waitForFunction(() => window.game?.currentGameMode?.lastView && window.game?.currentGameMode?.multiplayerManager?.room?.state?.players?.size === 1);
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('intro-playing'))).toBe(false);
}
export const position = page => page.evaluate(() => {
  const manager = window.game.currentGameMode.multiplayerManager;
  const p = manager.getLocalPlayer();
  return { x: p.x, y: p.y, facing: p.facing, inhaling: p.inhaling, time: manager.room.state.time, speed: Math.hypot(p.movementVx, p.movementVy) };
});

export async function withCapturedPeer(page, baseURL, { dragUp }, check) {
  const roomId = await page.evaluate(() => window.game.currentGameMode.multiplayerManager.room.id);
  const peer = await new Client(baseURL.replace(/^http/, 'ws')).joinById(roomId, { name: 'Aim regression' });
  peer.onMessage('*', () => {});
  try {
    peer.send('test:moveTo', { x: 3000, y: 3000 }); peer.send('test:setGems', { count: 4 }); peer.send('test:protect', { ms: 0 });
    await page.evaluate(drag => {
      const room = window.game.currentGameMode.multiplayerManager.room;
      room.send('test:setGems', { count: 16 }); room.send('test:moveTo', { x: 1000, y: 1000 }); room.send('test:face', { angle: -Math.PI / 2 }); room.send('test:protect', { ms: 0 });
      const c = document.querySelector('canvas'), r = c.getBoundingClientRect();
      window.captureAimEmit = (type, id, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: id, clientX: r.left + x, clientY: r.top + y, bubbles: true, cancelable: true }));
      window.captureAimEmit('pointerdown', 31, r.width - 75, r.height - 80);
      if (drag) window.captureAimEmit('pointermove', 31, r.width - 75, r.height - 145);
    }, dragUp);
    await expect.poll(async () => (await position(page)).inhaling).toBe(true);
    await page.waitForTimeout(200); // the server has received the pre-capture inhale aim
    peer.send('test:moveTo', { x: 1012.75, y: 972.75 });
    await page.waitForFunction(() => !!window.game.currentGameMode.multiplayerManager.getLocalPlayer().gulping);
    await check(peer);
  } finally { await peer.leave(); }
}
