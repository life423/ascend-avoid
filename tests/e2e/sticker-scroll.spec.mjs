import { expect, test } from '@playwright/test';

test('the sticker book scrolls by touch without scrolling the arena', async ({ page }, info) => {
  test.skip(info.project.name !== 'Android phone (Chrome)', 'Pixel touch gesture using CDP');
  await page.goto('/');
  await page.locator('.join-stickers').click();
  const book = page.locator('.sticker-dialog');
  await expect(book).toBeVisible();
  const session = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize();
  for (let step = 0; step <= 12; step++) {
    await session.send('Input.dispatchTouchEvent', {
      type: step === 0 ? 'touchStart' : step === 12 ? 'touchEnd' : 'touchMove',
      touchPoints: step === 12 ? [] : [{ x: width / 2, y: height * (.75 - .04 * step) }],
    });
  }
  await expect.poll(() => book.evaluate(el => el.scrollTop)).toBeGreaterThan(50);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await book.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.join-play')).toBeVisible();
});
