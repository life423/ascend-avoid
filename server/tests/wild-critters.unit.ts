import assert from 'node:assert/strict';
import { CRITTERS, GEMS } from '../constants/gameConstants.js';
import { GameState } from '../schema/GameState.js';
import { critterHitGems, enableCritters, sweepAlong, updateCritters } from '../systems/critters.js';
import { updateInhales } from '../systems/inhale.js';

// Hit size: a share within a floor and ceiling, never below the knockout line, same for everyone.
assert.equal(critterHitGems(0), 0);
assert.equal(critterHitGems(GEMS.SURVIVE_AT), 0, 'a nearly empty creature is never knocked out');
assert.equal(critterHitGems(GEMS.SURVIVE_AT + 1), 1);
assert.equal(critterHitGems(20), CRITTERS.HIT_MIN);
assert.equal(critterHitGems(200), Math.ceil(200 * CRITTERS.HIT_SHARE));
assert.equal(critterHitGems(9000), CRITTERS.HIT_MAX);
for (let g = 0; g < 2000; g += 3) { const l = critterHitGems(g); assert(l >= 0 && l <= CRITTERS.HIT_MAX && g - l >= Math.min(g, GEMS.SURVIVE_AT)); }

const NOW = 100000, W = 4200;
function world() {
  const s = new GameState(0); s.botFill = 0;
  s.weaponsOn = s.surgesOn = s.trafficHits = false; s.setTurbines('off');
  s.update(0, NOW); s.blackHoles.clear();
  const events: { type: string; data: Record<string, unknown> }[] = [];
  s.onEvent = (type, data) => events.push({ type, data });
  return { s, events };
}

// Off unless asked: unit worlds, practice and tests have none; enabling lays out the full count once.
{
  const { s } = world();
  assert.equal(s.critters.length, 0);
  enableCritters(s); enableCritters(s);
  assert.equal(s.critters.length, CRITTERS.COUNT);
  for (const c of s.critters) assert(c.x > 0 && c.y > 0 && c.x < W && c.y < W);
}

for (const bot of [false, true]) {
  const { s, events } = world();
  enableCritters(s);
  const newborn = s.addPlayer('small', 'Small', NOW); newborn.isBot = bot; newborn.dropProtection();
  newborn.placeAt(2000, 2100); newborn.facing = 0;
  const giant = s.addPlayer('giant', 'Giant', NOW); giant.setGems(300, W, W); giant.dropProtection();
  giant.placeAt(2500, 2100 + newborn.height / 2 - giant.height / 2);
  // Park every critter far away except one right in front of the newborn's mouth.
  s.critters.forEach((c, i) => { c.place(300 + i * 10, 300); c.turnAt = Infinity; });
  const critter = s.critters[0]; assert(critter);
  critter.place(2000 + newborn.width + 30, 2100 + newborn.height / 2);
  newborn.startInhale(NOW);
  for (let i = 0; i < 20 && newborn.mouth !== 'critter'; i++) updateInhales(s, NOW + i * 33, .033);
  assert.equal(newborn.mouth, 'critter', 'even a newborn inhales a critter into its mouth');
  assert.equal(critter.heldBy, newborn.sessionId);
  newborn.stopInhale(NOW + 700);
  // Spit at the giant: knocks the shared share loose, never a knockout, and the critter scampers off.
  const before = giant.gems;
  s.spit(newborn, 1, 0, NOW + 800);
  assert.equal(newborn.mouth, '');
  assert(critter.flying && critter.thrownBy === newborn.sessionId);
  for (let i = 0; i < 30 && critter.flying; i++) { s.time += 33; updateCritters(s, NOW + 800 + i * 33, .033); }
  assert.equal(before - giant.gems, critterHitGems(before), 'hit knocks the shared share loose');
  assert(critter.respawnAt > 0, 'the critter leaves after a hit and comes back later');
  assert(events.some(e => e.type === 'critterHit' && e.data.id === newborn.sessionId && e.data.targetId === giant.sessionId));
  assert(giant.state === 'alive');
  s.time = critter.respawnAt; updateCritters(s, NOW + 9000, .033);
  assert.equal(critter.respawnAt, 0); assert(critter.x > 0);
}

// A spat critter that hits nobody lands and wanders again; a dropped holder releases its critter.
{
  const { s } = world();
  enableCritters(s);
  const p = s.addPlayer('p', 'P', NOW); p.dropProtection(); p.placeAt(2000, 2000);
  const c = s.critters[0]; assert(c);
  c.hold(p.sessionId); p.mouth = 'critter';
  s.spit(p, 0, 1, NOW);
  for (let i = 0; i < 60 && c.flying; i++) { s.time += 33; updateCritters(s, NOW + i * 33, .033); }
  assert(!c.flying && c.respawnAt === 0 && c.x > 0, 'lands and stays in play');
  c.hold(p.sessionId); p.mouth = 'critter';
  p.knockOut(NOW + 3000);
  updateCritters(s, NOW + 3000, .033);
  assert.equal(c.heldBy, ''); assert(c.x > 0, 'released where its holder was');
}

// A thrower can't hit itself, and protected creatures keep their gems.
{
  const { s } = world();
  enableCritters(s);
  const p = s.addPlayer('p', 'P', NOW); p.setGems(100, W, W); p.dropProtection(); p.placeAt(2000, 2000);
  const q = s.addPlayer('q', 'Q', NOW); q.setGems(100, W, W); q.placeAt(2000 + p.width + 20, 2000 + p.height / 2 - q.height / 2); q.spawnProtected = true;
  const c = s.critters[0]; assert(c); c.hold(p.sessionId); p.mouth = 'critter';
  s.spit(p, 1, 0, NOW);
  for (let i = 0; i < 30; i++) { s.time += 33; updateCritters(s, NOW + i * 33, .033); }
  assert.equal(p.gems, 100); assert.equal(q.gems, 100);
}
// A critter touching your front is caught with no aiming (the same contact rule creatures use); one behind you is not.
for (const [angle, caught] of [[80, true], [170, false]] as const) {
  const { s } = world();
  enableCritters(s);
  const p = s.addPlayer('p', 'P', NOW); p.dropProtection(); p.placeAt(2000, 2000); p.facing = 0;
  s.critters.forEach((o, i) => { o.place(300 + i * 10, 300); o.turnAt = Infinity; });
  const c = s.critters[0]; assert(c);
  const r = p.width / 2 + c.radius + 1, a = angle * Math.PI / 180;
  c.place(p.x + p.width / 2 + Math.cos(a) * r, p.y + p.height / 2 + Math.sin(a) * r);
  p.startInhale(NOW);
  updateInhales(s, NOW + 33, .033);
  assert.equal(p.mouth === 'critter', caught, `critter touching at ${angle} degrees`);
}

// The flight step is swept: a fast or late tick that jumps clean over a small creature still hits it.
assert.equal(sweepAlong(0, 0, 100, 0, 50, 5, 10) < 1, true);
assert.equal(sweepAlong(0, 0, 100, 0, 50, 30, 10), Infinity);
assert.equal(sweepAlong(0, 0, 100, 0, 200, 0, 10), Infinity);
{
  const { s } = world();
  enableCritters(s);
  const p = s.addPlayer('p', 'P', NOW); p.setGems(100, W, W); p.dropProtection(); p.placeAt(1500, 2000);
  const q = s.addPlayer('q', 'Q', NOW); q.setGems(100, W, W); q.dropProtection(); q.placeAt(2000, 2000);
  const c = s.critters[0]; assert(c);
  s.critters.forEach((o, i) => { if (o !== c) { o.place(300 + i * 10, 300); o.turnAt = Infinity; } });
  c.hold(p.sessionId); p.mouth = 'critter';
  s.spit(p, 1, 0, NOW);
  // Put it just before q on a glancing line, then take one long (delayed) tick that ends past q.
  c.x = q.x - c.radius - 5; c.y = q.y + q.height / 2 - q.width / 2 + 3;
  s.time += 100; updateCritters(s, NOW + 100, (q.width + 3 * c.radius + 20) / Math.hypot(c.vx, c.vy));
  assert(q.gems < 100, 'a glancing pass across the circle within one step still hits');
}
console.log('Wild critters: front contact catch, swept hits, hit share/floor/ceiling/no knockout, opt-in layout, newborn catch and spit for humans and bots, landing, release, self and protection passed.');
