import { test, expect } from '@playwright/test';
import { playFromEntry } from './helpers/enter-game.mjs';

test('canonical and privacy links use the primary domain and QR targets the live arena', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://ascendavoid.com/');
  await playFromEntry(page);
  await page.evaluate(() => window.drawerUI.open());
  const menu = page.getByRole('dialog', { name: 'Game Menu' });
  await menu.getByRole('button', { name: 'Arena link and QR code' }).click();
  const id = await page.evaluate(() => window.game.currentGameMode.multiplayerManager.getRoom().id);
  const origin = new URL(page.url()).origin;
  await expect(menu.locator('#invite-panel input')).toHaveValue(origin + '/?room=' + id);
  const qr = menu.getByRole('img', { name: 'Scan to join this public arena' });
  await expect(qr).toBeVisible();
  await expect.poll(() => qr.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  await qr.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('domain-menu-links.png'), scale: 'css' });
  const policy = await request.get('/privacy-policy.html');
  expect(policy.status()).toBe(200);
  const html = await policy.text();
  expect(html).toContain('href="https://ascendavoid.com/privacy-policy.html"');
  expect(html).toContain('site data for ascendavoid.com');
  expect(html).toContain('previous ascend.drewclark.io');
});
