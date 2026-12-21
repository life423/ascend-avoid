import { test, expect } from '@playwright/test';
import { enterGame, playFromEntry } from './helpers/enter-game.mjs';

test.skip(!process.env.PRACTICE_E2E, 'Only run invite flows on a local test server');

const menu = page => page.evaluate(() => window.drawerUI.open());
const challenge = page => page.getByRole('button', { name: 'Challenge a Friend' });
const roomId = page => page.evaluate(() => window.game.currentGameMode.multiplayerManager.getRoom().id);

test('a shared invite opens the same public arena only after Join arena', async ({ page, browser, baseURL }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async data => { window.invite = data; } });
  });
  await enterGame(page, '/?tracking=private#private');
  await menu(page);
  await challenge(page).click();
  const id = await roomId(page);
  const invite = await page.evaluate(() => window.invite);
  expect(invite.url).toBe(baseURL + '/?room=' + id);
  const guest = await browser.newPage({ viewport: { width: 360, height: 640 }, hasTouch: true });
  try {
    const matches = [];
    guest.on('request', req => { if (req.url().includes('/matchmake/')) matches.push(req.url()); });
    await guest.goto(invite.url);
    await expect(guest.locator('.join-invite')).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Join arena' })).toBeInViewport();
    expect(matches).toEqual([]);
    await playFromEntry(guest);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toContain('/joinById/' + id);
    expect(await roomId(guest)).toBe(id);
    const guestId = await guest.evaluate(() => window.game.currentGameMode.multiplayerManager.localSessionId);
    await expect.poll(() => page.evaluate(session => window.game.currentGameMode.multiplayerManager.getState().players.has(session), guestId)).toBe(true);
  } finally { await guest.close(); }
});

test('fallback copies the actual arena, clears on disconnect and keeps cancellation private', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    window.copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => window.copied.push(text) } });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { throw new DOMException('Canceled', 'AbortError'); } });
  });
  await enterGame(page, '/?room=expired-arena-link');
  await menu(page);
  const id = await roomId(page);
  expect(id).not.toBe('expired-arena-link');
  await challenge(page).click();
  expect(await page.evaluate(() => window.copied)).toEqual([]);
  await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined }));
  await challenge(page).click();
  const url = baseURL + '/?room=' + id;
  await expect(page.locator('.invite-section [role=status]')).toContainText('Link copied');
  expect(await page.evaluate(() => window.copied)).toEqual([url]);
  await page.locator('.invite-toggle').click();
  await page.getByRole('button', { name: 'Copy link' }).click();
  expect(await page.evaluate(() => window.copied)).toEqual([url, url]);
  await page.evaluate(() => window.game.currentGameMode.multiplayerManager.disconnect());
  await expect(challenge(page)).toBeHidden();
  await expect(page.locator('#invite-panel input')).toHaveValue('');
  await expect(page.locator('#invite-panel img')).not.toHaveAttribute('src', /./);
});

test('manual copy and QR remain available if sharing and clipboard are blocked', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async () => { throw new DOMException('Denied', 'NotAllowedError'); } });
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    document.execCommand = () => false;
  });
  await enterGame(page);
  await menu(page);
  await challenge(page).click();
  const link = page.getByRole('textbox', { name: 'Arena link' });
  await expect(link).toBeVisible();
  await expect(link).toHaveValue(baseURL + '/?room=' + await roomId(page));
  await expect(page.locator('#invite-panel img')).toBeVisible();
  await expect(page.locator('.invite-section [role=status]')).toContainText('copy the link');
});

test('a private lesson has no challenge button or invite URL', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'How to play', exact: true }).click();
  await page.waitForFunction(() => window.game.currentGameMode.isPractice && window.game.currentGameMode.multiplayerManager?.isConnected());
  await menu(page);
  await expect(page.locator('.invite-section')).toBeHidden();
  await expect(page.locator('#invite-panel input')).toHaveValue('');
});

test('a friend can take a tutorial first and still join the invited arena', async ({ page, browser, baseURL }) => {
  await enterGame(page);
  const id = await roomId(page);
  const guest = await browser.newPage();
  try {
    await guest.goto(baseURL + '/?room=' + id);
    await guest.getByRole('button', { name: 'How to play', exact: true }).click();
    const joining = guest.waitForRequest(request => request.url().endsWith('/matchmake/joinById/' + id));
    await guest.getByRole('button', { name: 'Exit tutorial', exact: true }).click();
    await joining;
    await guest.waitForFunction(() => window.game.currentGameMode.multiplayerManager?.getState()?.practice?.enabled === false);
    expect(await roomId(guest)).toBe(id);
  } finally { await guest.close(); }
});
