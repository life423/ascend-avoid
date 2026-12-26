import { expect, test } from '@playwright/test';
import { practiceInput } from './helpers/practice.mjs';

test.skip(process.env.E2E_TEST_HOOKS !== '1', 'requires the local build with the join screen');

const joinScreen = page => page.getByRole('dialog', { name: 'Ascend Avoid', exact: true });
const nameField = page => joinScreen(page).getByRole('textbox', { name: 'Public nickname', exact: true });
const play = (page, returning = false) => joinScreen(page).getByRole('button', { name: returning ? 'Play' : 'Play now', exact: true });
const tutorial = page => joinScreen(page).getByRole('button', { name: 'How to play', exact: true });
const steering = (page, mode) => joinScreen(page).getByRole('radio', { name: mode, exact: true });

for (const [scenario, action, expectedRequests] of [
  ['clipped app', 'Play now', 1],
  ['clipped app', 'How to play', 1],
  ['full-height app', 'Play now', 0],
  ['browser tab', 'Play now', 0],
  ['request denied', 'Play now', 1],
]) {
  test(`Android fullscreen recovery: ${scenario}, ${action}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'Android phone (Chrome)', 'Android launcher regression');
    await page.addInitScript(scenario => {
      const media = window.matchMedia.bind(window);
      window.matchMedia = query => query === '(display-mode: fullscreen)'
        ? media(scenario === 'browser tab' ? 'not all' : 'all') : media(query);
      const height = () => innerHeight + (scenario === 'full-height app' ? 1 : 67);
      Object.defineProperty(window, 'outerHeight', { get: height });
      Object.defineProperty(screen, 'height', { get: height });
      window.fullscreenAttempts = [];
      const request = Element.prototype.requestFullscreen;
      Element.prototype.requestFullscreen = function (options) {
        window.fullscreenAttempts.push([navigator.userActivation.isActive, options.navigationUI]);
        return scenario === 'request denied' ? Promise.reject(new Error('Denied')) : request.call(this, options);
      };
    }, scenario);
    await page.goto('/');
    await joinScreen(page).getByRole('button', { name: action, exact: true }).click();
    await expect(joinScreen(page)).toBeHidden();
    expect(await page.evaluate(() => window.fullscreenAttempts)).toEqual(expectedRequests ? [[true, 'hide']] : []);
    expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(scenario === 'clipped app');
  });
}

const arena = page => page.evaluate(() => {
  const mode = window.game?.currentGameMode;
  const manager = mode?.multiplayerManager;
  const state = manager?.getState();
  const player = manager?.getLocalPlayer();
  return {
    roomId: manager?.getRoom()?.id ?? null,
    time: state?.time ?? 0,
    worldWidth: state?.worldWidth ?? 0,
    rendered: Boolean(mode?.renderView),
    previewX: mode?.renderView?.x ?? null,
    player: player ? { name: player.name, x: player.x, state: player.state } : null,
    lesson: state?.practice?.enabled ? state.practice.lesson : null,
    sequence: Boolean(state?.practice?.sequence),
  };
});

async function seeLocalPreview(page) {
  await expect(joinScreen(page)).toBeVisible();
  await expect(page.locator('canvas.game-canvas')).toBeVisible();
  await expect.poll(async () => (await arena(page)).rendered).toBe(true);
  const { previewX } = await arena(page);
  await expect.poll(async () => (await arena(page)).previewX).not.toBe(previewX);
  expect(await arena(page)).toMatchObject({player:null, roomId:null, time:0});
}

test('free-form nickname stays private until accepted, including a menu or toolbar rename', async ({ page, hasTouch }, info) => {
  await page.goto('/');
  const input = nameField(page);
  const before = await input.inputValue();
  const stored = () => page.evaluate(() => localStorage.getItem('playerName'));
  const note = page.locator('#join-name-note');
  await expect(note).toContainText('Keep contact details private');
  await input.fill('longvalidprefix@mail.org');
  await tutorial(page).click();
  await expect(note).toContainText('Leave out contact');
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(await stored()).toBe(before);
  await input.fill('a'.repeat(21));
  await play(page).click();
  await expect(note).toContainText('20 characters');
  await input.fill('202-555-0148');
  await play(page).click();
  await expect(note).toContainText('Leave out contact');
  expect((await arena(page)).player).toBeNull();
  expect(await stored()).toBe(before);
  await page.screenshot({ path: info.outputPath('entry-error.png'), scale: 'css' });
  await input.fill('life');
  await expect(input).not.toHaveAttribute('aria-invalid', 'true');
  if (hasTouch) await play(page).tap();
  else await input.press('Enter');
  await expect.poll(async () => (await arena(page)).player?.name).toBe('life');
  expect(await stored()).toBe('life');
  const desktop = await page.locator('.bar-name-input').isVisible();
  if (!desktop) await page.getByRole('button', { name: 'Toggle menu', exact: true }).click();
  const surface = desktop ? page.locator('.bar-name') : page.getByRole('dialog', { name: 'Game Menu' });
  const edit = surface.getByRole('textbox', { name: 'Public nickname', exact: true });
  await expect(edit).toHaveValue('life');
  const save = surface.getByRole('button', { name: desktop ? 'Save name' : 'Save', exact: true });
  await edit.fill('pilot@example.org');
  await save.click();
  await expect(edit).toHaveAttribute('aria-invalid', 'true');
  await expect(surface.locator('.nickname-error')).toBeVisible();
  expect(await stored()).toBe('life');
  expect((await arena(page)).player?.name).toBe('life');
  await page.screenshot({ path: info.outputPath('rename-error.png'), scale: 'css' });
  if (desktop) {
    await edit.press('Escape');
    await expect(edit).toHaveValue('life');
    await edit.fill('discord.gg/invite');
    await edit.blur();
    await expect(surface.locator('.nickname-error')).toBeVisible();
    expect(await stored()).toBe('life');
  }
  await edit.fill('Mr. Pickles');
  await edit.press('Enter');
  await expect.poll(async () => (await arena(page)).player?.name).toBe('Mr. Pickles');
  await edit.fill('life');
  await save.click();
  await expect.poll(async () => (await arena(page)).player?.name).toBe('life');
  await page.reload();
  await expect(nameField(page)).toHaveValue('life');
});

test('returning players never resend unsafe saved nicknames', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('playerName', 'pilot@example.org');
    sessionStorage.setItem('playerName', '202-555-0148');
  });
  await page.goto('/');
  await expect(nameField(page)).toHaveValue(/^Player\d+$/);
  const generated = await nameField(page).inputValue();
  await joinScreen(page).getByRole('button', { name: /^Play( now)?$/ }).click();
  await expect.poll(async () => (await arena(page)).player?.name).toBe(generated);
  expect(await page.evaluate(() => [localStorage.getItem('playerName'), sessionStorage.getItem('playerName')])).toEqual([generated, null]);
});

test('nickname correction stays reachable in narrow portrait and landscape', async ({ page }, info) => {
  test.skip(info.project.name !== 'Android phone (Chrome)', 'Android viewport sizes');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  for (const [width, height] of [[280,568], [320,568], [568,320], [640,280]]) {
    await page.setViewportSize({ width, height });
    const input = nameField(page);
    await input.fill('pilot@example.org');
    await play(page).tap();
    await expect(input).toBeFocused();
    await expect(page.locator('#join-name-note')).toBeInViewport({ ratio: 1 });
    expect(await joinScreen(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
    await page.screenshot({ path: info.outputPath('entry-' + width + '.png'), scale: 'css' });
  }
  await nameField(page).fill('life');
  await play(page).tap();
  await expect.poll(async () => (await arena(page)).player?.name).toBe('life');
  await page.getByRole('button', { name: 'Toggle menu', exact: true }).tap();
  await page.locator('.name-input').fill('example.org');
  await page.locator('.name-save').tap();
  await expect(page.locator('.name-note.nickname-error')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.name-section h3')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('menu-landscape.png'), scale: 'css' });
});

test('local arena preview waits for Play and remembers the chosen name and steering', async ({ page }) => {
  const errors = [], requests = [], sockets = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', r => { if (r.url().includes('/matchmake/')) requests.push(r.url()); });
  page.on('websocket', socket => sockets.push(socket.url()));
  await page.goto('/');
  await seeLocalPreview(page);
  const desktopSteering = await page.evaluate(() => matchMedia('(pointer: fine)').matches);
  await expect(tutorial(page)).toBeVisible();
  if (desktopSteering) {
    await expect(steering(page, 'Keyboard')).toBeChecked();
    await steering(page, 'Mouse').check();
    await expect(steering(page, 'Mouse')).toBeChecked();
  } else {
    await expect(steering(page, 'Keyboard')).toHaveCount(0);
    await expect(steering(page, 'Mouse')).toHaveCount(0);
  }
  await nameField(page).fill('Ridge Runner');
  expect((await arena(page)).player).toBeNull();
  expect(requests).toEqual([]);
  expect(sockets).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('first-visit.png'), scale: 'css', animations: 'disabled' });
  await play(page).click();
  await expect(joinScreen(page)).toBeHidden();
  await expect.poll(async () => (await arena(page)).player?.name).toBe('Ridge Runner');
  expect((await arena(page)).roomId).toBeTruthy();
  expect(requests).toHaveLength(1);
  expect(sockets).toHaveLength(1);
  expect((await arena(page)).lesson).toBeNull();

  await page.reload();
  await seeLocalPreview(page);
  await expect(nameField(page)).toHaveValue('Ridge Runner');
  if (desktopSteering) await expect(steering(page, 'Mouse')).toBeChecked();
  await expect(play(page, true)).toBeVisible();
  await expect(joinScreen(page).locator('.join-actions').getByRole('button')).toHaveCount(2);
  await expect(joinScreen(page).getByRole('button', { name: 'Safe names' })).toBeVisible();
  await expect(tutorial(page)).toBeVisible();
  await play(page, true).click();
  await expect.poll(async () => (await arena(page)).player?.name).toBe('Ridge Runner');
  expect(errors).toEqual([]);
});

test('reduced motion keeps the welcome camera still, and Tutorial opens only a private room', async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = [];
  page.on('request', r => { if (r.url().includes('/matchmake/')) calls.push(new URL(r.url()).pathname); });
  await page.goto('/');
  await expect.poll(async () => (await arena(page)).rendered).toBe(true);
  const before = await arena(page);
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect((await arena(page)).previewX).toBe(before.previewX);
  expect(calls).toEqual([]);
  await tutorial(page).click();
  await expect(joinScreen(page)).toBeHidden();
  expect(calls).toEqual(['/matchmake/create/tutorial_room']);
});

test('failed Play stays local and a retry reserves a single seat', async ({page}) => {
  const calls = [];
  await page.route('**/matchmake/joinOrCreate/game_room', route => {
    calls.push(route.request().url());
    return calls.length === 1 ? route.abort() : route.continue();
  });
  await page.goto('/');
  await seeLocalPreview(page);
  await play(page).click();
  await expect(page.locator('.join-status')).toContainText('Try again');
  await seeLocalPreview(page);
  expect(calls).toHaveLength(1);
  await play(page).click();
  await expect(joinScreen(page)).toBeHidden();
  await expect.poll(async () => (await arena(page)).player?.state).toBe('alive');
  expect(calls).toHaveLength(2);
});

test('Tutorial enters the first private lesson directly from a fresh preview', async ({ page }) => {
  await page.goto('/');
  await seeLocalPreview(page);
  await nameField(page).fill('First Lesson');
  await tutorial(page).click();
  await expect(joinScreen(page)).toBeHidden();
  await expect.poll(async () => (await arena(page)).lesson).toBe('basics');
  await expect.poll(async () => (await arena(page)).player?.name).toBe('First Lesson');
  expect((await arena(page)).sequence).toBe(true);
  // The first tap already plays: no Ready step stands in front of it.
  await expect(page.locator('.practice-instruction')).toContainText('Bonk the giant!');
  await expect(page.getByRole('button', { name: 'Ready', exact: true })).toHaveCount(0);
});

test('leaving the initial preview without choosing still offers Play and the tutorial', async ({ page }) => {
  await page.goto('/');
  await expect(tutorial(page)).toBeVisible();
  await page.reload();
  await seeLocalPreview(page);
  await expect(play(page, true)).toBeVisible();
  await expect(tutorial(page)).toBeVisible();
});

test('the phone join screen leads to ordinary joystick movement', async ({ page, browserName, hasTouch }) => {
  test.skip(!hasTouch, 'exercises touch controls');
  await page.goto('/');
  await seeLocalPreview(page);
  const bounds = await joinScreen(page).evaluate(dialog => {
    const rect = dialog.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
  });
  expect(bounds).toBe(true);
  await play(page).tap();
  await expect(joinScreen(page)).toBeHidden();
  await expect.poll(async () => (await arena(page)).player?.state).toBe('alive');
  await page.waitForFunction(() => !window.game.currentGameMode.introPlaying);
  const start = await arena(page);
  const direction = start.player.x < start.worldWidth / 2 ? 1 : -1;
  const input = await practiceInput(page, browserName, hasTouch);
  try {
    await input.move(direction, 0);
    await expect.poll(async () => direction * ((await arena(page)).player?.x - start.player.x), { timeout: 3000 })
      .toBeGreaterThan(20);
  } finally {
    await input.close();
  }
});
