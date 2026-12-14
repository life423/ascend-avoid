import { test, expect } from '@playwright/test';
import { playFromEntry } from './helpers/enter-game.mjs';

test.skip(!process.env.OWNER_E2E || !process.env.OWNER_ACCESS_KEY || !/^http:\/\/127\.0\.0\.1:/.test(process.env.E2E_URL ?? ''), 'isolated local owner store only');

const button = (where, name) => where.getByRole('button', { name, exact: true });
const dialog = page => page.locator('.safety-dialog');
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(name + '.png'), scale: 'css', animations: 'disabled' });
const enter = async (page, name) => {
  await page.goto('/');
  await page.locator('#join-name').fill(name);
  await playFromEntry(page);
};
async function openMenu(page) {
  const compact = button(page, 'Toggle menu');
  if (await compact.isVisible()) await compact.click();
  else await page.getByRole('button', { name: /Help & settings/ }).filter({visible:true}).first().click();
  await button(page, 'Players & safety').click();
}
async function owner(page) {
  await page.goto('/owner/');
  await page.getByLabel('Owner access key', {exact:true}).fill(process.env.OWNER_ACCESS_KEY);
  await button(page, 'Open player watch').click();
  await expect(page.locator('#dashboard')).toBeVisible();
}

test('reports require a current peer, reject fabricated names and keep only one private record', async ({page,browser}, info) => {
  const peer = await browser.newPage({baseURL:info.project.use.baseURL});
  const admin = await browser.newPage({baseURL:info.project.use.baseURL});
  try {
    await enter(page,'TestReporter');
    await enter(peer,'SamplePeer');
    await expect.poll(() => realNames(page)).toContain('SamplePeer');
    const results = await page.evaluate(async () => {
      const manager = window.game.currentGameMode.multiplayerManager;
      const room = manager.getRoom();
      const id = [...room.state.players.values()].find(p=>p.name === 'SamplePeer').sessionId;
      const send = (target,name,reason='Bullying or hate') => new Promise(resolve=>{
        const off = room.onMessage('nameReportResult',data=>{off(); resolve(data.result);});
        room.send('reportName',{id:target,name,reason});
      });
      return [
        await send(room.sessionId,'TestReporter'), await send(id,'WrongName'), await send(id,'SamplePeer','invented'),
        await send(id,'SamplePeer'), await send(id,'SamplePeer'), await send(id,'SamplePeer'), await send(id,'SamplePeer'),
      ];
    });
    expect(results).toEqual(['changed','changed','changed','sent','sent','sent','limit']);
    await owner(admin);
    const snapshot = await (await admin.request.get('/owner/api/snapshot')).json();
    const reports = snapshot.nameReports.filter(r=>r.name === 'SamplePeer');
    expect(reports).toHaveLength(1);
    expect(Object.keys(reports[0]).sort()).toEqual(['createdAt','id','name','reason','restricted','roomId','sessionId']);
    expect(reports[0].sessionId).toBe(await peer.evaluate(()=>window.game.currentGameMode.multiplayerManager.localSessionId));
    await button(admin.locator('#report-list li').filter({hasText:'SamplePeer'}),'Dismiss').click();
    await expect(admin.locator('#report-list')).not.toContainText('SamplePeer');
  } finally { await peer.close(); await admin.close(); }
});
const realNames = page => page.evaluate(() => {
  const manager = window.game.currentGameMode.multiplayerManager;
  return [...manager.getState().players.values()].filter(p => !p.isBot).map(p => p.name);
});
const ownName = page => page.evaluate(() => window.game.currentGameMode.multiplayerManager.getLocalPlayer().name);
async function canvasLabels(page) {
  return page.evaluate(async () => {
    const labels = new Set();
    const ctx = window.game.ctx;
    const draw = ctx.fillText;
    ctx.fillText = function (text, ...rest) { labels.add(String(text)); return draw.call(this, text, ...rest); };
    try { for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame); }
    finally { ctx.fillText = draw; }
    return [...labels];
  });
}

test('safe names, private edits, PIN, reload and explicit unlocking', async ({ page, browser }, info) => {
  const other = await browser.newPage({baseURL:info.project.use.baseURL});
  try {
    await enter(other, 'OtherPilot');
    await page.goto('/');
    await expect(page.locator('#join-name')).toBeVisible();
    await shot(page, 'welcome');
    await button(page, 'Safe names').click();
    await button(dialog(page), 'Set parent PIN').click();
    await shot(page, 'pin');
    await dialog(page).getByLabel('Parent PIN', {exact:true}).fill('682091');
    await dialog(page).getByLabel('Repeat PIN').fill('682092');
    await button(dialog(page), 'Lock safe names').click();
    await expect(dialog(page)).toContainText('don’t match');
    await dialog(page).getByLabel('Repeat PIN').fill('682091');
    await button(dialog(page), 'Lock safe names').click();
    await expect(dialog(page)).toContainText('Locked on');
    expect(await page.evaluate(()=> JSON.stringify(localStorage))).not.toContain('682091');
    await button(dialog(page), 'Done').click();
    await page.locator('.join-dialog').getByLabel('Private nickname', {exact:true}).fill('life');
    await playFromEntry(page);
    await expect.poll(() => ownName(page)).toMatch(/^Player [0-9]{4}$/);
    const alias = await ownName(page);
    await expect.poll(() => realNames(other)).toContain(alias);
    expect(await realNames(other)).not.toContain('life');
    await expect.poll(() => canvasLabels(page)).toContain('life');
    expect((await canvasLabels(page)).join(' ')).not.toContain('OtherPilot');
    await openMenu(page);
    await expect(dialog(page)).toContainText('Locked on');
    await expect(dialog(page)).not.toContainText('OtherPilot');
    await shot(page, 'protected');
    await button(dialog(page), 'Done').click();
    const edit = page.getByRole('textbox',{name:'Private nickname',exact:true});
    if (await page.locator('.bar-name-input').isVisible()) await button(page,'Close').click();
    await edit.fill('PrivateStar');
    await edit.press('Enter');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('playerName'))).toBe('PrivateStar');
    expect(await ownName(page)).toBe(alias);
    await page.reload();
    await expect(page.locator('#join-name')).toHaveValue('PrivateStar');
    await playFromEntry(page);
    await expect.poll(() => ownName(page)).toBe(alias);
    await openMenu(page);
    await button(dialog(page), 'Turn off safe names').click();
    await dialog(page).getByLabel('Parent PIN').fill('000000');
    await button(dialog(page), 'Turn off & share nickname').click();
    await expect(dialog(page)).toContainText('Incorrect PIN');
    expect(await ownName(page)).toBe(alias);
    await dialog(page).getByLabel('Parent PIN').fill('682091');
    await button(dialog(page), 'Turn off & share nickname').click();
    await expect.poll(() => realNames(other)).toContain('PrivateStar');
    await expect(dialog(page)).toContainText('OtherPilot');
  } finally { await other.close(); }
});

test('report, block despite rename, owner restriction and reversal keep the arena playable', async ({page,browser}, info) => {
  const other = await browser.newPage({baseURL:info.project.use.baseURL});
  const admin = await browser.newPage({baseURL:info.project.use.baseURL});
  const name = 'Comet' + Math.random().toString(36).slice(2,7);
  try {
    await enter(page,'life');
    await enter(other,name);
    await expect.poll(() => realNames(page)).toContain(name);
    await openMenu(page);
    await expect(dialog(page)).toContainText(name);
    await shot(page, 'players');
    const row = dialog(page).locator('.safety-row').filter({hasText:name});
    await button(row, 'Report').click();
    await shot(page, 'reason');
    await button(dialog(page),'Bullying or hate').click();
    await expect(dialog(page)).toContainText('Report sent for review');
    await button(row,'Block').click();
    await expect(dialog(page)).not.toContainText(name);
    await expect(page.locator('.activity-history')).not.toContainText(name);
    const rename = value => other.evaluate(name => window.game.currentGameMode.multiplayerManager.sendMessage('updateName',{name}),value);
    await rename('ChangedPilot');
    await expect.poll(() => realNames(page)).toContain('ChangedPilot');
    await button(dialog(page),'Refresh players').click();
    await expect(dialog(page)).not.toContainText('ChangedPilot');
    await expect(button(dialog(page),'Unblock')).toBeVisible();
    await rename(name);
    await expect.poll(() => realNames(page)).toContain(name);
    await page.reload();
    await playFromEntry(page);
    await openMenu(page);
    await expect(dialog(page)).not.toContainText(name);
    await button(dialog(page),'Unblock').click();
    await expect(dialog(page)).toContainText(name);
    await owner(admin);
    const report = admin.locator('#report-list li').filter({hasText:name});
    await expect(report).toContainText('Bullying or hate');
    await report.scrollIntoViewIfNeeded();
    await shot(admin,'owner-review');
    await button(report,'Restrict name').click();
    await expect.poll(() => ownName(other)).toMatch(/^Player \d+$/);
    await expect(report).toContainText('Restricted');
    await rename(name.toUpperCase());
    await expect.poll(() => other.evaluate(()=>localStorage.getItem('playerName'))).toBe(await ownName(other));
    expect(await ownName(other)).not.toBe(name.toUpperCase());
    await button(report, 'Lift restriction').click();
    await expect(report).toHaveCount(0);
    await rename(name);
    await expect.poll(() => realNames(page)).toContain(name);
    await button(row,'Report').click();
    await button(dialog(page),'Contact details or links').click();
    await expect(dialog(page)).toContainText('Report sent for review');
    await admin.reload();
    await button(report,'Dismiss').click();
    await expect(report).toHaveCount(0);
    expect(await ownName(other)).toBe(name);
  } finally { await other.close(); await admin.close(); }
});
