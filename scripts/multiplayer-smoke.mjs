// Current gameplay rules, tested in fresh rooms so one scenario cannot contaminate another.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test, after } from 'node:test';
import { Client } from 'colyseus.js';

const port = Number(process.env.SMOKE_PORT || 3170);
const url = `ws://localhost:${port}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const me = room => room.state.players.get(room.sessionId);
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, NODE_ENV: 'test', PORT: String(port) }, stdio: ['ignore', 'ignore', 'inherit'],
});
after(() => server.kill());
async function until(condition, message, timeout = 2500) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (condition()) return; await sleep(25); }
  assert.fail(message);
}
let healthy = false;
for (let i = 0; i < 60; i++) {
  if (server.exitCode !== null) throw new Error('test server exited before becoming ready');
  try { if ((await fetch(`http://localhost:${port}/health`)).ok) { healthy = true; break; } } catch { /* starting */ }
  await sleep(100);
}
assert(healthy, 'test server becomes healthy');

async function scenario(name, run, options = {}) {
  await test(name, { timeout: 15000 }, async t => {
    const rooms = [];
    const connect = async (roomId, name) => {
      const client = new Client(url);
      const room = roomId ? await client.joinById(roomId, { name }) : await client.create('game_room', {
        name, testBots: 0, testCores: 0, testFieldGems: 0, testCalm: true, ...options,
      });
      room.messages = [];
      room.onMessage('*', (type, data) => room.messages.push({ type, data }));
      rooms.push(room);
      await until(() => me(room), 'player state arrives');
      return room;
    };
    t.after(async () => { await Promise.allSettled(rooms.filter(room => room.connection.isOpen).map(room => room.leave())); });
    const room = await connect(null, 'Alice');
    await run(room, name => connect(room.roomId, name));
  });
}
async function capture(captor, join) {
  const kid = await join('Kid');
  captor.send('test:setGems', { count: 16 });
  kid.send('test:setGems', { count: 4 });
  await until(() => me(captor).gems === 16 && me(kid).gems === 4, 'sizes set');
  captor.send('test:moveTo', { x: 800, y: 1000 });
  captor.send('test:face', { angle: 0 });
  kid.send('test:moveTo', { x: 860, y: 1012.75 });
  kid.send('test:protect', { ms: 0 });
  await sleep(150);
  captor.send('inhale');
  await until(() => me(kid).capturedBy === captor.sessionId, 'inhale captures the kid');
  return kid;
}

test('entry consumes no seats until Play, then fills, overflows and reuses seats without moving incumbents', { timeout: 30000 }, async t => {
  const clients = [];
  t.after(() => Promise.allSettled(clients.filter(r => r.connection.isOpen).map(r => r.leave())));
  async function enter(index) {
    const room = await new Client(url).joinOrCreate('game_room', {name:'Pilot ' + index});
    room.onMessage('*', () => {});
    clients.push(room);
    await until(() => me(room), 'first playable snapshot');
    return room;
  }
  const first = await enter(1);
  const botCount = () => [...first.state.players.values()].filter(p => p.isBot).length;
  assert.equal(botCount(), 19);
  const incumbent = first.sessionId;
  for (let i = 2; i <= 20; i++) assert.equal((await enter(i)).roomId, first.roomId);
  await until(() => botCount() === 0, 'all bots yield to people');
  // Reject stale clients before admission, without spawning a phantom player or holding a seat.
  await assert.rejects(new Client(url).joinById(first.roomId, { spectator: true }), /auth failed/i);
  for (let i = 21; i <= 30; i++) assert.equal((await enter(i)).roomId, first.roomId);
  await until(() => first.state.players.size === 30, 'all 30 human seats available');
  await assert.rejects(new Client(url).joinById(first.roomId, {name: 'Guest'}), /locked|full/i);
  const waiting = enter(31);
  await sleep(100);
  await clients[29].leave();
  assert.equal((await waiting).roomId, first.roomId, 'a departure during the wait lets the newcomer join humans');
  const overflow = await enter(32);
  assert.notEqual(overflow.roomId, first.roomId);
  assert.equal(overflow.state.players.size, 20);
  await clients[1].leave();
  await until(() => first.state.players.size === 29, 'one seat free');
  const refill = await new Client(url).joinById(first.roomId, {name:'Ridge Runner'});
  clients.push(refill);
  refill.onMessage('*', () => {});
  await until(() => first.state.players.has(refill.sessionId), 'explicit link can fill an open seat');
  assert.equal(me(first).sessionId, incumbent);
  assert(me(overflow));
  await Promise.all(clients.slice(2,14).map(room => room.leave()));
  await until(() => first.state.players.size === 20 && botCount() === 2, 'bots backfill departures');
});

test('ordinary arrivals join the busiest arena with space, links override preference, and incumbents stay put', async t => {
  const clients = [];
  t.after(() => Promise.allSettled(clients.map(room => room.leave())));
  async function play(method, destination = 'game_room') {
    const room = await new Client(url)[method](destination, {name: 'Pilot ' + clients.length});
    room.onMessage('*', () => {});
    clients.push(room);
    await until(() => me(room), 'first playable snapshot');
    return room;
  }
  const older = await play('create');
  const originalId = older.sessionId;
  await play('joinById', older.roomId);
  const newer = await play('create');
  const humans = room => [...room.state.players.values()].filter(p => !p.isBot).length;
  await until(() => humans(older) === 2 && humans(newer) === 1, 'two open rooms with bot fill');
  assert.equal(older.state.players.size, newer.state.players.size);
  assert.equal((await play('joinOrCreate')).roomId, older.roomId, 'humans go where the most humans already are');
  await play('joinById', newer.roomId);
  await play('joinById', newer.roomId);
  await until(() => humans(older) === 3 && humans(newer) === 3, 'equal rooms');
  assert.equal((await play('joinOrCreate')).roomId, older.roomId, 'oldest room wins the tie');
  assert.equal((await play('joinById', newer.roomId)).roomId, newer.roomId, 'direct link still works');
  assert.equal((await play('joinOrCreate')).roomId, older.roomId);
  await until(() => humans(older) === 5 && humans(newer) === 4, 'incumbents keep their room');
  assert.equal(me(older).sessionId, originalId);
  assert(clients.every(room => room.connection.isOpen && me(room)));
});

scenario('instant join, safe spawn, shared names, whole arena and dormant hazards', async (a, join) => {
  assert.equal(me(a).state, 'alive');
  assert.equal(me(a).width, 20);
  assert(me(a).spawnProtected);
  assert.equal(a.state.worldWidth, 4200);
  assert.equal(a.state.shiftsOn, false);
  assert.equal(a.state.trafficWave, 'calm');
  const b = await join('<Bob>');
  await until(() => a.state.players.get(b.sessionId)?.name === 'Bob', 'sanitized name reaches peers');
  b.send('updateName', { name: 'New Bob' });
  await until(() => a.state.players.get(b.sessionId)?.name === 'New Bob', 'renaming reaches peers');
});
scenario('unsafe direct names fall back and rejected renames never reach a peer', async (a, join) => {
  const b = await join('pilot@example.org');
  await until(() => a.state.players.has(b.sessionId), 'direct join reaches peer');
  assert.match(a.state.players.get(b.sessionId).name, /^Player \d+$/);
  b.send('updateName', { name: 'life' });
  await until(() => a.state.players.get(b.sessionId)?.name === 'life', 'lowercase nickname reaches peer');
  b.send('updateName', { name: '202-555-0148' });
  b.send('updateName', { name: 'discord.gg/invite' });
  b.send('test:setGems', { count: 7 });
  await until(() => a.state.players.get(b.sessionId)?.gems === 7, 'subsequent commands still processed');
  assert.equal(a.state.players.get(b.sessionId).name, 'life');
  assert.doesNotMatch(JSON.stringify(a.messages), /pilot@example|202-555|discord\.gg/);
});
scenario('steering is normalized; cancel stops movement and inhaling', async a => {
  a.send('test:moveTo', { x: 1500, y: 1500 });
  await sleep(100);
  const x = me(a).x;
  a.send('steer', { x: 10000, y: 0 });
  a.send('inhale');
  await sleep(450);
  assert(me(a).x > x + 90 && me(a).x < x + 160);
  assert.equal(me(a).spawnProtected, false);
  a.send('cancel');
  await until(() => !me(a).inhaling, 'cancel releases inhale');
  await sleep(300);
  const stopped = me(a).x;
  await sleep(250);
  assert(Math.abs(me(a).x - stopped) < 5);
});
scenario('gems grow the player; hits spill half; knockout respawns alive', async a => {
  a.send('test:placeGem', { dx: 0, dy: 0 });
  await until(() => me(a).gems === 1, 'nearby gem collected');
  assert(me(a).width > 20);
  a.send('test:setGems', { count: 20 });
  await until(() => me(a).gems === 20, 'gems assigned');
  a.send('test:hit');
  await until(() => me(a).gems === 10 && me(a).recovering, 'half spilled');
  assert(a.state.gems.size > 0);
  a.send('test:setGems', { count: 0 });
  await sleep(80);
  a.send('test:hit');
  await until(() => me(a).state === 'dead', 'empty player knocked out');
  await until(() => me(a).state === 'alive' && me(a).spawnProtected, 'respawn protected', 3000);
});
scenario('healthy gems are safe; injury theft finishes a player and credits the knockout', async (a, join) => {
  const credits = []; a.onMessage('credit', data => credits.push(data));
  const b = await join('Victim');
  a.send('test:setGems', { count: 0 });
  b.send('test:setGems', { count: 2 });
  await sleep(100);
  a.send('test:moveTo', { x: 800, y: 1000 });
  a.send('test:face', { angle: 0 });
  b.send('test:moveTo', { x: 840, y: 1000 });
  b.send('test:protect', { ms: 0 });
  a.send('test:protect', { ms: 3000 });
  await sleep(100);
  a.send('inhale');
  await until(() => !me(a).spawnProtected, 'offense ends protection');
  await sleep(350); assert.equal(me(b).gems, 2, 'healthy victim keeps its gems');
  b.send('test:injure');
  await until(() => me(b).injuredUntil > b.state.time, 'injury syncs');
  await until(() => me(b).state === 'dead', 'injured victim drained completely', 4000);
  assert.equal(me(b).gems, 0);
  await until(() => credits.some(e => e.how === 'drain' && e.byId === a.sessionId && e.targetId === b.sessionId && e.out), 'last thief gets knockout credit');
  await until(() => me(b).state === 'alive' && me(b).spawnProtected, 'drained victim respawns protected', 3000);
  assert.equal(me(b).injuredUntil, 0);
});
scenario('injury stays fixed for seven seconds despite late hits and can reopen after expiry', async a => {
  a.send('test:setGems', { count: 100 }); a.send('test:protect', { ms: 0 }); a.send('test:injure');
  await until(() => me(a).injuredUntil > a.state.time, 'initial injury arrives');
  const deadline = me(a).injuredUntil;
  assert(deadline - a.state.time > 6800 && deadline - a.state.time <= 7000);
  await until(() => a.state.time >= deadline - 800, 'late-window setup', 7500);
  const before = a.state.time;
  a.send('test:injure');
  await until(() => a.state.time >= before + 100, 'late hit processed');
  assert.equal(me(a).injuredUntil, deadline, 'a late damaging-hit signal does not extend the timer');
  await until(() => a.state.time >= deadline, 'original deadline passes');
  assert.equal(me(a).gems, 100);
  a.send('test:injure');
  await until(() => me(a).injuredUntil > deadline, 'a later hit can start a fresh window');
});
scenario('rapid injury theft immediately takes meaningful gems from a comparable peer', async (a, join) => {
  const b = await join('Rapid theft target');
  const target = () => a.state.players.get(b.sessionId);
  a.send('test:setGems', { count: 100 }); b.send('test:setGems', { count: 100 });
  await until(() => me(a).gems === 100 && target()?.gems === 100, 'comparable sizes arrive');
  a.send('test:moveTo', { x: 1500, y: 1500 }); a.send('test:face', { angle: 0 });
  b.send('test:moveTo', { x: 1500 + me(a).width + 30, y: 1500 }); b.send('test:protect', { ms: 0 });
  await sleep(100); b.send('test:injure'); a.send('inhale');
  await until(() => target()?.injuredUntil > a.state.time, 'injury arrives');
  const deadline = target().injuredUntil;
  await until(() => target().gems <= 85, 'a short accurate connection removes at least 15% of the target', 1500);
  assert.equal(me(a).gems + target().gems, 200);
  assert.equal(target().injuredUntil, deadline, 'rapid transfer cannot extend the window');
});
scenario('releasing capture input keeps the captive; the next tap fires immediately', async (a, join) => {
  const kid = await capture(a, join);
  a.send('inhale'); await sleep(100); assert(!me(kid).flying && me(kid).capturedBy);
  a.send('exhale'); await sleep(50); assert(me(kid).capturedBy);
  a.send('tap'); await until(() => me(kid).flying, 'fresh tap fires with no loading');
});
scenario('healthy players are visibly pulled without injury or gem theft', async (a, join) => {
  const b = await join('Healthy pull target');
  const target = () => a.state.players.get(b.sessionId);
  a.send('test:setGems', { count: 100 }); b.send('test:setGems', { count: 100 });
  await until(() => me(a).gems === 100 && target()?.gems === 100, 'equal healthy sizes arrive');
  a.send('test:moveTo', { x: 1500, y: 1500 }); a.send('test:face', { angle: 0 });
  const x = 1500 + me(a).width * .8 + (80 + me(a).width * 2) * .5;
  b.send('test:moveTo', { x, y: 1500 }); b.send('test:protect', { ms: 0 });
  await until(() => Math.abs(target().x - x) < 1 && !target().spawnProtected, 'target is ready');
  a.send('inhale');
  await until(() => target().x < x - 15, 'a resistant healthy peer still receives a visible replicated tug', 1400);
  assert.equal(target().gems, 100); assert.equal(target().robbedTotal, 0);
  assert.equal(target().injuredUntil, 0); assert.equal(target().capturedBy, '');
  a.send('cancel'); await sleep(150); const stopped = target().x;
  await sleep(200); assert(Math.abs(target().x - stopped) < 1, 'release stops the tug');
});
scenario('a freed player starts clear and can move away before any repeat capture', async (a, join) => {
  const kid = await capture(a, join);
  await until(() => !me(kid).capturedBy, 'automatic ejection completes', 13000);
  const remaining = me(kid).launchSafeUntil - kid.state.time;
  assert(remaining > 3600 && remaining <= 4000, 'a complete four-second recovery starts on release');
  const cap = kid.state.players.get(a.sessionId);
  const distance = Math.hypot(me(kid).x + me(kid).width / 2 - cap.x - cap.width / 2, me(kid).y + me(kid).height / 2 - cap.y - cap.height / 2);
  assert(distance > (me(kid).width + cap.width) / 2, 'escape begins outside the captor');
  const y = me(kid).y;
  a.send('test:breath', { stamina: 1 }); a.send('inhale'); kid.send('steer', { x: 0, y: 1 });
  await sleep(2500);
  assert.equal(me(kid).capturedBy, ''); assert(me(kid).y > y + 400, 'the former captive gets room to leave');
});
scenario('a real gust pushes without taking away steering, turning or ordinary inhale', async (a, join) => {
  const target = await join('Gust target');
  a.send('test:moveTo', { x: 1000, y: 1000 });
  a.send('test:face', { angle: 0 });
  target.send('test:moveTo', { x: 1100, y: 1000 });
  target.send('test:protect', { ms: 0 });
  await sleep(100);
  a.send('tap');
  await until(() => me(target).puffVx > 0, 'the real gust applies air drift');
  assert(!me(target).stunned && !me(target).sliding);
  target.send('steer', { x: 0, y: 1 });
  target.send('inhale');
  await until(() => me(target).inhaling && me(target).y > 1010, 'steering and inhale remain usable during air drift', 500);
  assert.equal(me(target).inhaling, true, 'an unrelated inhale is immediately usable');
  assert(!me(target).stunned && !me(target).sliding);
  assert(me(target).y > 1010, 'steering remains active throughout the shove');
});
scenario('a small missile burns up after missing and respawns protected', async (a, join) => {
  const kid = await capture(a, join);
  a.send('exhale'); a.send('tap');
  await until(() => me(kid).flying, 'queued shot launches', 3500);
  await until(() => me(kid).state === 'dead' && !me(kid).flying, 'small missed shot burns up', 4500);
  assert(a.messages.some(m => m.type === 'credit' && m.data.how === 'burnup' && m.data.targetId === kid.sessionId && m.data.byId === a.sessionId));
  await until(() => me(kid).state === 'alive' && me(kid).spawnProtected, 'burned missile respawns protected', 3000);
});
scenario('a small armed shot chips a giant without injury and preserves shot attribution', async (a, join) => {
  const kid = await capture(a, join);
  const target = await join('Target');
  target.send('test:setGems', { count: 1000 });
  await sleep(100);
  target.send('test:moveTo', { x: 1270, y: 984.25 });
  target.send('test:protect', { ms: 0 });
  a.send('tap');
  await sleep(100);
  assert.equal(me(kid).flying, false, 'a premature tap does not fire');
  kid.send('steer', { x: 0, y: 1 });
  a.send('exhale'); a.send('tap');
  await until(() => a.messages.some(m => m.type === 'launch'), 'shot launched');
  await until(() => me(target).gems < 1000, 'shot damages the target despite the captive holding sideways');
  assert(me(target).state === 'alive' && me(target).gems >= 970, 'the giant retains at least 97% against a tiny shot');
  assert.equal(me(target).injuredUntil, 0, 'the small shot does not earn a full injury window');
  await until(() => a.messages.some(m => m.type === 'impact' && m.data.projectileId === kid.sessionId), 'impact event arrives');
  assert(a.messages.some(m => m.type === 'credit' && m.data.how === 'cannon' && m.data.byId === a.sessionId));
  await until(() => me(kid).state === 'dead' && !me(kid).flying, 'spent missile is knocked out over the network');
  await until(() => me(kid).state === 'alive' && me(kid).spawnProtected, 'spent missile respawns protected', 3000);
  target.send('test:moveTo', { x: 2500, y: 2500 });
  a.send('test:breath', { stamina: 1 });
  a.send('test:moveTo', { x: 800, y: 1000 });
  a.send('test:face', { angle: 0 });
  kid.send('test:moveTo', { x: 860, y: 1012.75 });
  await sleep(100);
  a.send('inhale');
  await sleep(300);
  assert.equal(me(kid).capturedBy, '', 'the original captor cannot immediately reuse the same bullet');
  assert(Math.abs(me(kid).x - 860) < 2, 'landing protection prevents suction as well as capture');
});
scenario('capture transfers exactly once and holds on a pre-transfer deadline', async (a, join) => {
  const kid = await join('Gem captive'), captive = () => a.state.players.get(kid.sessionId);
  a.send('test:setGems', {count:250}); kid.send('test:setGems', {count:100});
  await until(() => me(a).gems===250 && captive()?.gems===100, 'entry sizes');
  a.send('test:moveTo',{x:1000,y:1000}); a.send('test:face',{angle:0});
  kid.send('test:moveTo',{x:1000+me(a).width,y:1000+(me(a).height-captive().height)/2});kid.send('test:protect',{ms:0});
  await sleep(100);a.send('inhale');await until(()=>captive()?.capturedBy===a.sessionId,'captured');
  assert.equal(captive().gems,32);assert.equal(me(a).gems,318);
  const end=me(a).gulpEndsAt; a.send('cancel');await sleep(500);
  assert.equal(captive().gems,32);assert.equal(me(a).gulpEndsAt,end);
  await until(()=>!captive().capturedBy,'timeout',13000);assert.equal(captive().gems,32);assert.equal(me(a).gems,318);
});
scenario('a captor disconnecting releases the captive', async (a, join) => {
  const kid = await capture(a, join);
  await a.leave();
  await until(() => !me(kid).capturedBy, 'orphaned captive freed');
  assert.equal(me(kid).state, 'alive');
});
scenario('bots fill to the configured population and make room for humans', async (a, join) => {
  const bots = () => [...a.state.players.values()].filter(p => p.isBot);
  await until(() => a.state.players.size === 20, '20 total players');
  assert.equal(bots().length, 19);
  assert.equal(new Set(bots().map(p => p.name)).size, 19);
  const b = await join('Human');
  await until(() => bots().length === 18 && a.state.players.size === 20, 'bot makes room');
  await b.leave();
  await until(() => bots().length === 19, 'bot returns');
}, { testBots: undefined });
scenario('surges announce a location and then drop bonus gems', async a => {
  a.send('test:surge', {});
  await until(() => a.state.surgePhase === 'warning', 'warning synced');
  assert(a.state.surgeX > 0 && a.state.surgeY > 0);
  a.send('test:surge', { active: true });
  await until(() => a.state.surgePhase === 'active' && a.state.gems.size >= 10, 'active shower synced');
  assert(a.messages.some(m => m.type === 'surge' && m.data.phase === 'active'));
});
scenario('experimental traffic, bombs and shift geometry still activate explicitly', async a => {
  assert.equal(a.state.trafficWave, 'wave');
  await until(() => [...a.state.obstacles].some(o => o.vx || o.vy), 'lane traffic enters on a simulation tick');
  assert.equal(a.state.bombs.length, 6);
  a.send('test:shift', { phase: 'grace', msLeft: 5000 });
  await until(() => a.state.shiftPhase === 'grace' && a.state.floor.length === 100, 'experimental floor shown');
}, { testTraffic: 'always', testBombs: true, testShifts: true });
scenario('a dropped connection gets the same creature back, a deliberate exit does not wait', async (a, join) => {
  const peer = await join('Peer');
  a.send('test:setGems', { count: 9 });
  await until(() => me(a).gems === 9, 'size set');
  const { sessionId, reconnectionToken } = a;
  a.leave(false); // the socket drops without saying goodbye, like a lift or a network handoff
  await sleep(300);
  assert(peer.state.players.has(sessionId), 'the creature waits in the arena');
  const back = await new Client(url).reconnect(reconnectionToken);
  back.onMessage('*', () => {});
  try {
    assert.equal(back.sessionId, sessionId);
    await until(() => me(back)?.gems === 9, 'same creature, same size');
    const x = peer.state.players.get(sessionId).x;
    back.send('steer', { x: 1, y: 0 });
    await until(() => peer.state.players.get(sessionId).x > x + 5, 'steering works again');
    await peer.leave();
    await until(() => !back.state.players.has(peer.sessionId), 'leaving on purpose removes the creature at once', 600);
  } finally {
    await back.leave();
  }
});
scenario('message floods are disconnected', async a => {
  let code = null;
  a.onLeave(value => { code = value; });
  for (let i = 0; i < 3000; i++) a.send('steer', { x: i % 2 ? 1 : -1, y: 0 });
  await until(() => code !== null, 'flood disconnected');
  assert.equal(code, 4002);
});
