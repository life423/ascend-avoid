import { test, expect } from '@playwright/test';
import { enterGame } from './helpers/enter-game.mjs';

// A round ends at the buzzer: the results pause names the winner, holds everyone still at zero gems, then play resumes.
test('a round ends with a winner and everyone starts again', async ({ page }) => {
  test.skip(!process.env.E2E_URL, 'needs a local server with test hooks (E2E_URL)');
  await page.route('**/matchmake/joinOrCreate/game_room', route => route.continue({
    url: route.request().url().replace('/joinOrCreate/', '/create/'),
    postData: JSON.stringify({ ...route.request().postDataJSON(), testRounds: true, testBots: 3 }),
  }));
  await enterGame(page);
  const read = () => page.evaluate(() => {
    const manager = window.game.currentGameMode.multiplayerManager, state = manager.room.state;
    return { on: state.roundsOn, phase: state.roundPhase, round: state.roundNumber, gems: manager.getLocalPlayer()?.gems ?? -1,
      winner: window.game.currentGameMode.roundResult?.standings?.[0]?.id === manager.localSessionId };
  });
  await expect.poll(async () => (await read()).on).toBe(true);
  expect((await read()).phase).toBe('playing');
  await page.evaluate(() => { const room = window.game.currentGameMode.multiplayerManager.room; room.send('test:setGems', { count: 500 }); room.send('test:endRound', { inMs: 500 }); });
  await expect.poll(async () => (await read()).phase, { timeout: 10_000 }).toBe('results');
  const results = await read();
  expect(results.gems).toBe(0);
  expect(results.winner).toBe(true);
  await expect.poll(async () => (await read()).phase, { timeout: 15_000 }).toBe('playing');
  expect((await read()).round).toBe(2);
});
