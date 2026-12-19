import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_TEST_HOOKS !== '1', 'requires the local build with the join screen');

const PLAY = 'https://play.google.com/store/apps/details?id=io.drewclark.ascendavoid';
const joinScreen = page => page.getByRole('dialog', { name: 'Ascend Avoid', exact: true });
const banner = page => joinScreen(page).getByRole('complementary', { name: 'Android app' });
const badge = page => joinScreen(page).getByRole('link', { name: 'Get Ascend Avoid on Google Play' });

test('Android browsers see the app banner once per visit, and closing it keeps it closed', async ({ page }, info) => {
  test.skip(info.project.name !== 'Android phone (Chrome)', 'Android browser promotion');
  await page.goto('/');
  await expect(banner(page)).toBeVisible();
  await expect(banner(page).getByRole('link', { name: 'Get the app' })).toHaveAttribute('href', PLAY);
  await expect(badge(page)).toHaveCount(0);
  // Same visit: no second banner (the passive badge stands in)
  await page.reload();
  await expect(joinScreen(page)).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  await expect(badge(page)).toBeVisible();
  // A new visit shows it again, until it is closed
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await banner(page).getByRole('button', { name: 'No thanks' }).click();
  await expect(banner(page)).toHaveCount(0);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await expect(joinScreen(page)).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
});

test('desktop visitors see only the official store badge', async ({ page }, info) => {
  test.skip(info.project.name !== 'Chrome (desktop)', 'website badge');
  await page.goto('/');
  await expect(badge(page)).toHaveAttribute('href', PLAY);
  const art = badge(page).locator('img');
  await expect(art).toHaveAttribute('src', '/badges/google-play-badge.png');
  await expect.poll(() => art.evaluate(img => img.complete && img.naturalWidth)).toBe(646);
  await expect(banner(page)).toHaveCount(0);
});

test('iPhone visitors see no Google Play promotion', async ({ page }, info) => {
  test.skip(info.project.name !== 'iPhone (Safari)', 'iPhone website');
  await page.goto('/');
  await expect(joinScreen(page)).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
});

test.describe('inside the Android app', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36' });
  test('the app never advertises itself', async ({ page }, info) => {
    test.skip(info.project.name !== 'Android phone (Chrome)', 'Android app WebView');
    await page.goto('/');
    await expect(joinScreen(page)).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await expect(badge(page)).toHaveCount(0);
  });
});
