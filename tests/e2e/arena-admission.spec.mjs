import assert from 'node:assert/strict';
import { test, expect } from '@playwright/test';
import { Client } from 'colyseus.js';
import { playFromEntry } from './helpers/enter-game.mjs';

// This case opens many tabs. Only run it explicitly on the isolated local test server.
test('28 idle welcome tabs do not split 20 players and the next arrival', async ({ browser, baseURL }, info) => {
  test.skip(process.env.ARENA_LOAD !== '1' || process.env.E2E_START_SERVER !== '1' ||
    baseURL !== 'http://127.0.0.1:3002' || info.project.name !== 'Android phone (Chrome)');
  test.setTimeout(90_000);
  const context = await browser.newContext({
    baseURL, viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  let requests = 0, sockets = 0;
  context.on('request', request => { if (request.url().includes('/matchmake/')) requests++; });
  context.on('page', page => page.on('websocket', () => sockets++));
  const peers = [], pages = [];
  async function join(index) {
    const room = await new Client(baseURL.replace('http:', 'ws:')).joinOrCreate('game_room', { name: 'Pilot ' + index });
    room.onMessage('*', () => {});
    peers.push(room);
    return room.roomId;
  }
  async function play(page) {
    await playFromEntry(page);
    return page.evaluate(() => window.game.currentGameMode.multiplayerManager.getRoom().id);
  }
  try {
    const original = await join(1);
    for (let i = 2; i <= 20; i++) assert.equal(await join(i), original);
    for (let batch = 0; batch < 7; batch++) {
      await Promise.all(Array.from({ length: 4 }, async () => {
        const page = await context.newPage();
        pages.push(page);
        await page.goto('/', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.game?.currentGameMode?.renderView && document.querySelector('.join-dialog[open]'));
      }));
    }
    expect([requests, sockets]).toEqual([0, 0]);
    assert.equal(await join(21), original);
    // Small waves fill the last seats without triggering the early group opening.
    for (const page of pages.slice(0, 9)) expect(await play(page)).toBe(original);
    await expect.poll(() => peers[0].state.players.size).toBe(30);
    // A link to a full arena falls back once, keeping the original thirty together.
    await pages[9].goto('/?room=' + original);
    const overflow = await play(pages[9]);
    expect(overflow).not.toBe(original);
    expect(await pages[9].evaluate(() => window.game.currentGameMode.notices
      .some(n => n.text.includes('full or closed')))).toBe(true);
    const remaining = await Promise.all(pages.slice(10).map(play));
    expect(remaining.every(id => id === overflow)).toBe(true);
    expect([requests, sockets]).toEqual([29, 28]);
    expect(peers[0].state.players.size).toBe(30);
    expect(peers.every(room => room.state.players.has(room.sessionId))).toBe(true);
  } finally {
    await context.close();
    await Promise.allSettled(peers.map(room => room.leave()));
  }
});
