import assert from 'node:assert/strict';
import { CRITTERS, WORLD } from '../constants/gameConstants.js';
import { GameState } from '../schema/GameState.js';
import type { PlayerSchema } from '../schema/PlayerSchema.js';
import { CritterSchema } from '../schema/CritterSchema.js';
import { earnCritter, enableCritters, updateCritters } from '../systems/critters.js';
import { comebackGems, finishWithReward, knockOutWithGems } from '../systems/inhale.js';

const NOW = 100_000, W = WORLD.WIDTH;
function arena(on = true) {
  const s = new GameState(0); s.botFill = 0; s.fieldGemTarget = 0;
  s.weaponsOn = s.surgesOn = s.trafficHits = false; s.setTurbines('off');
  s.update(0, NOW); s.blackHoles.clear(); enableCritters(s);
  s.loadedLandings = s.comebacks = on;
  return s;
}
const held = (s: GameState, p: PlayerSchema) => s.critters.filter(critter => critter.heldBy === p.sessionId).length;

// Landing loaded is a public-arena rule only
{
  const s = arena(false), p = s.addPlayer('p', 'P', NOW);
  assert.equal(p.mouth, ''); assert.equal(comebackGems(s, 100), 0);
}

// Everyone lands with one critter, near a giant and facing it, bots included
for (const bot of [false, true]) {
  const s = arena(), giant = s.addPlayer('giant', 'Giant', NOW);
  giant.setGems(300, W, W); giant.placeAt(2000, 2000); giant.dropProtection();
  // The leader gets a wider berth, so the target is someone else
  const king = s.addPlayer('king', 'King', NOW); king.setGems(900, W, W); king.placeAt(3600, 3600);
  const p = s.addPlayer('p', 'P', NOW); p.isBot = bot;
  assert.equal(p.mouth, 'critter'); assert.equal(held(s, p), 1);
  const dx = giant.x + giant.width / 2 - p.x - p.width / 2, dy = giant.y + giant.height / 2 - p.y - p.height / 2;
  assert(Math.hypot(dx, dy) - giant.width / 2 < CRITTERS.START_AIM_RANGE, 'someone bigger is in range');
  assert(Math.abs(Math.atan2(dy, dx) - p.facing) < .01, 'and straight ahead');

  // Knocked out, both keep the same share, up to the limit, and land loaded again
  p.setGems(40, W, W); knockOutWithGems(s, p, NOW); assert.equal(p.gems, 0);
  assert.equal([...s.gems.values()].reduce((sum, gem) => sum + gem.value, 0), 20, 'the rest bursts out: nothing is made or lost');
  s.spawn(p, NOW + 3000); assert.equal(p.gems, 20); assert.equal(p.mouth, 'critter'); assert.equal(held(s, p), 1);
  assert.equal(p.pendingCombatGems, 0, 'paid once');
  king.setGems(0, W, W); p.dropProtection(); p.setGems(900, W, W);
  const before = giant.gems; finishWithReward(s, p, 'giant', NOW, 'mouth');
  assert.equal(giant.gems, before + 900 - WORLD.COMEBACK_MAX, 'whoever got it gets the rest');
  s.spawn(p, NOW + 9000); assert.equal(p.gems, WORLD.COMEBACK_MAX);
}

// Collecting gems flushes out one dazed critter just ahead, not while your mouth is full and not too often
for (const bot of [false, true]) {
  const s = arena(), p = s.addPlayer('p', 'P', NOW); p.isBot = bot; p.placeAt(2000, 2000); p.facing = 0;
  s.critters.clear();
  earnCritter(s, p, 500); assert.equal(s.critters.length, 0, 'mouth full'); p.mouth = '';
  p.critterGems = 0; earnCritter(s, p, CRITTERS.EARN_GEMS - 1); assert.equal(s.critters.length, 0);
  earnCritter(s, p, 1); assert.equal(s.critters.length, 1);
  const critter = [...s.critters].at(-1); assert(critter && critter.x > p.x + p.width && critter.dazedUntil > s.time);
  const x = critter.x; updateCritters(s, NOW, 1 / 30); assert.equal(critter.x, x, 'it sits still at first');
  s.critters.clear(); earnCritter(s, p, 500); assert.equal(s.critters.length, 0, 'not straight away');
  s.time = p.critterEarnAt; s.critters.push(new CritterSchema(p.x + 150, p.y)); earnCritter(s, p, 500); assert.equal(s.critters.length, 1, 'one is near already');
}

// A flying critter bends toward someone nearly ahead, and leaves someone well off to the side alone
for (const [y, bends] of [[2060, true], [2300, false]] as const) {
  const s = arena(false); s.critters.clear();
  const target = s.addPlayer('t', 'T', NOW); target.dropProtection(); target.placeAt(2300, y);
  const critter = new CritterSchema(2000, 2000); critter.launch(2000, 2000, 1, 0, 'someone', s.time); s.critters.push(critter);
  updateCritters(s, NOW, 1 / 30);
  assert.equal(critter.vy > 0, bends);
}
console.log('Fast start: loaded landings, kept gems, earned critters and curving shots passed for bots and people.');
