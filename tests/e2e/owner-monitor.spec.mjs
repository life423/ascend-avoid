import { test, expect } from '@playwright/test';
import { playFromEntry } from './helpers/enter-game.mjs';

test.skip(!process.env.OWNER_E2E || !process.env.OWNER_ACCESS_KEY, 'explicit private owner monitor checks');
const accessKey = process.env.OWNER_ACCESS_KEY;

async function login(page) {
  await page.goto('/owner/');
  await page.getByLabel('Owner access key', { exact: true }).fill(accessKey);
  await page.getByRole('button', { name: 'Open player watch', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Players, in real time.', exact: true })).toBeVisible();
}

async function snapshot(page) {
  const response = await page.request.get('/owner/api/snapshot');
  expect(response.status()).toBe(200);
  return response.json();
}

test('history and device registration are private, with protected login and no key stored in the browser', async ({ page, browser }, testInfo) => {
  const origin = new URL(testInfo.project.use.baseURL || process.env.E2E_URL).origin;
  expect((await page.request.get('/owner/api/snapshot')).status()).toBe(401);
  expect((await page.request.post('/owner/api/name-reports/test', { headers: { Origin: origin }, data: { action: 'restrict' } })).status()).toBe(401);
  expect((await page.request.post('/owner/api/push', { headers: { Origin: origin }, data: { subscription: {} } })).status()).toBe(401);
  expect((await page.request.post('/owner/api/login', { headers: { Origin: 'https://unrelated.example' }, data: { key: accessKey } })).status()).toBe(403);
  expect((await page.request.post('/owner/api/login', { headers: { Origin: origin }, data: { key: 'wrong' } })).status()).toBe(401);
  await login(page);
  expect((await page.request.post('/owner/api/name-reports/test', { headers: { Origin: 'https://unrelated.example' }, data: { action: 'dismiss' } })).status()).toBe(403);
  const cookie = (await page.context().cookies()).find(item => item.name === 'ascend_owner');
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe('Strict');
  expect(cookie?.value).not.toContain(accessKey);
  expect(await page.getByLabel('Owner access key', { exact: true }).inputValue()).toBe('');
  const storage = await page.evaluate(() => [...Object.values(localStorage), ...Object.values(sessionStorage)].join(' '));
  expect(storage).not.toContain(accessKey);
  const state = await snapshot(page);
  expect(JSON.stringify(state)).not.toMatch(/p256dh|"auth"|"endpoint"|privateKey|accessKey/);
  const protectedResponse = await page.request.get('/owner/api/snapshot');
  expect(protectedResponse.headers()['cache-control']).toBe('no-store');
  expect(protectedResponse.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect((await page.request.delete('/owner/api/push/' + 'a'.repeat(64), { headers: { Origin: 'https://unrelated.example' } })).status()).toBe(403);
  const unauthorized = await browser.newContext({ baseURL: origin });
  try {
    expect((await unauthorized.request.get('/owner/api/snapshot')).status()).toBe(401);
    await unauthorized.addCookies([{ ...cookie, value: cookie.value.slice(0, -1) + (cookie.value.endsWith('a') ? 'b' : 'a') }]);
    expect((await unauthorized.request.get('/owner/api/snapshot')).status()).toBe(401);
  } finally { await unauthorized.close(); }
  await page.screenshot({ path: testInfo.outputPath('owner-dashboard.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThan(2);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open player watch', exact: true })).toBeVisible();
  expect((await page.request.get('/owner/api/snapshot')).status()).toBe(401);
});

test('actual Play, owner room joining, rename and departure are counted without bots or public notification prompts', async ({ page, browser }, testInfo) => {
  test.setTimeout(120_000); // may first wait out earlier specs' reconnect holds
  await login(page);
  const origin = new URL(testInfo.project.use.baseURL || process.env.E2E_URL).origin;
  const guestContext = await browser.newContext({ baseURL: origin });
  let ownerGame;
  const name = 'Visitor' + Date.now().toString(36);
  const renamed = name.slice(0, 14) + 'New';
  try {
    await guestContext.addInitScript(() => {
      localStorage.setItem('ascend.guideSeen', 'true');
      localStorage.setItem('ascend.muted', 'true');
      window.__notificationPrompts = 0;
      if (window.Notification?.requestPermission) {
        const original = Notification.requestPermission.bind(Notification);
        Notification.requestPermission = (...args) => { window.__notificationPrompts++; return original(...args); };
      }
    });
    // Earlier specs' pages closed without a goodbye, so their creatures may still be held for a reconnect
    // (up to 20 s once the server notices). Start from an empty arena.
    await expect.poll(async () => (await snapshot(page)).online.arena, { timeout: 45000 }).toBe(0);
    const guest = await guestContext.newPage();
    const errors = []; guest.on('pageerror', error => errors.push(error.message));
    await guest.goto('/');
    await guest.locator('.join-dialog[open]').waitFor();
    expect(await guest.evaluate(() => window.game.currentGameMode.multiplayerManager.isConnected())).toBe(false);
    expect((await snapshot(page)).active.filter(session => session.name === name)).toEqual([]);
    const entry = guest.getByRole('dialog', { name: 'Ascend Avoid', exact: true });
    await entry.getByLabel('Public nickname', { exact: true }).fill(name);
    await playFromEntry(guest);
    await expect.poll(async () => (await snapshot(page)).active.some(session => session.name === name)).toBe(true);
    const joined = (await snapshot(page)).active.find(session => session.name === name);
    expect(joined.mode).toBe('arena'); expect(joined.owner).toBe(false);
    expect(await guest.evaluate(() => window.game.currentGameMode.multiplayerManager.getState().players.size)).toBeGreaterThan(1);
    expect((await snapshot(page)).online.arena).toBe(1);
    expect(await guest.evaluate(() => window.__notificationPrompts)).toBe(0);
    expect(await guest.evaluate(async () => 'serviceWorker' in navigator ? (await navigator.serviceWorker.getRegistrations()).length : 0)).toBe(0);
    await expect.poll(() => page.locator('#arena-count').textContent(), { timeout: 12000 }).toBe('1');
    // The dashboard refreshes every 5 s and may still show a creature an earlier spec left held for a reconnect,
    // so wait until its join button points at this player's arena.
    await expect(page.locator('#join-first')).toHaveAttribute('href', new RegExp(`[?&]room=${joined.roomId}$`), { timeout: 12000 });
    await page.screenshot({ path: testInfo.outputPath('owner-player-online.png'), animations: 'disabled' });

    const [popup] = await Promise.all([
      page.context().waitForEvent('page'),
      page.getByRole('link', { name: 'Join their arena', exact: true }).first().click(),
    ]);
    ownerGame = popup;
    await ownerGame.locator('.join-dialog[open]').waitFor();
    expect(await ownerGame.evaluate(() => window.game.currentGameMode.multiplayerManager.isConnected())).toBe(false);
    expect(new URL(ownerGame.url()).searchParams.get('room')).toBe(joined.roomId);
    await ownerGame.getByRole('dialog', { name: 'Ascend Avoid', exact: true }).getByLabel('Public nickname', { exact: true }).fill('Owner watcher');
    await playFromEntry(ownerGame);
    expect(await ownerGame.evaluate(() => window.game.currentGameMode.multiplayerManager.room.id)).toBe(joined.roomId);
    await expect.poll(async () => (await snapshot(page)).online.owner).toBe(1);
    expect((await snapshot(page)).online.arena).toBe(1);

    const desktopName = guest.locator('.bar-name-input:visible');
    if (await desktopName.count()) {
      await desktopName.fill(renamed);
      await guest.getByRole('button', { name: 'Save name', exact: true }).click();
    } else {
      await guest.getByRole('button', { name: 'Toggle menu', exact: true }).click();
      const menu = guest.getByRole('dialog', { name: 'Game Menu', exact: true });
      await menu.getByRole('textbox', { name: 'Public nickname', exact: true }).fill(renamed);
      await menu.getByRole('button', { name: 'Save', exact: true }).click();
    }
    await expect.poll(async () => (await snapshot(page)).active.find(session => session.id === joined.id)?.name).toBe(renamed);
    // about:blank can't run the init script's localStorage setup, so check for page errors before leaving.
    expect(errors).toEqual([]);
    // Leaving the page is a deliberate exit: Chromium sends the pagehide goodbye, so the creature goes at once.
    // In Firefox CI the goodbye doesn't reach the server before navigation closes the socket, so there it counts as
    // a dropped connection and the creature is held for the reconnect window before the departure is recorded.
    await guest.goto('about:blank');
    const departure = guest.context().browser()?.browserType().name() === 'firefox' ? 45000 : 5000;
    await expect.poll(async () => (await snapshot(page)).online.arena, { timeout: departure }).toBe(0);
    await guestContext.close();
    const departed = (await snapshot(page)).recent.find(session => session.id === joined.id);
    expect(departed.endedAt).toBeGreaterThanOrEqual(departed.startedAt);
    expect(departed.name).toBe(renamed);
  } finally {
    await guestContext.close();
    if (ownerGame) await ownerGame.close();
  }
});

test('an expired arena link falls back once with clear entry feedback', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ascend.guideSeen', 'true'));
  await page.goto('/?room=expired-arena-link');
  await page.locator('.join-dialog[open]').waitFor();
  expect(await page.evaluate(() => window.game.currentGameMode.multiplayerManager.isConnected())).toBe(false);
  await playFromEntry(page);
  expect(await page.evaluate(() => window.game.currentGameMode.multiplayerManager.room.id)).not.toBe('expired-arena-link');
  expect(await page.evaluate(() => window.game.currentGameMode.notices.some(n => n.text.includes('full or closed')))).toBe(true);
  await page.waitForFunction(() => !!window.game?.currentGameMode?.multiplayerManager?.getLocalPlayer());
});
