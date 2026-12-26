import assert from 'node:assert/strict';
import { BOTS, CRITTERS, WORLD } from '../constants/gameConstants.js';
import { GameState } from '../schema/GameState.js';
import type { PlayerSchema } from '../schema/PlayerSchema.js';
import { CritterSchema } from '../schema/CritterSchema.js';
import { earnCritter, enableCritters, updateCritters } from '../systems/critters.js';
import { botMouth } from '../systems/bots.js';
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
// Protection waits for your opening shot, for bots and people, then leaves time to get away; it never outlasts its limit
for (const bot of [false, true]) {
  const slow = arena(), p = slow.addPlayer('p', 'P', NOW); p.isBot = bot;
  assert.equal(p.protectionEndsAt, NOW + WORLD.OPENING_SHOT_MS);
  slow.spit(p, 1, 0, NOW + 5000); assert.equal(p.protectionEndsAt, NOW + 5000 + WORLD.OPENING_AFTER_MS);
  const quick = arena(), q = quick.addPlayer('q', 'Q', NOW); q.isBot = bot;
  quick.spit(q, 1, 0, NOW + 200); assert.equal(q.protectionEndsAt, NOW + Math.max(WORLD.SPAWN_PROTECTION_MS, 200 + WORLD.OPENING_AFTER_MS), 'an instant shot keeps the usual protection');
  q.mouth = 'critter'; quick.critters.push(new CritterSchema(-500, -500)); quick.critters.at(-1)?.hold('q');
  quick.spit(q, 1, 0, NOW + 3000); assert(q.protectionEndsAt <= NOW + WORLD.SPAWN_PROTECTION_MS, 'later critters add nothing');
}

// Hitting somebody who just landed takes nothing from them, but still pays the shooter a little
{
  const s = arena(); s.critters.clear();
  const target = s.addPlayer('t', 'T', NOW); target.setGems(40, W, W); target.placeAt(2300, 2000); s.gems.clear();
  const critter = new CritterSchema(2275, 2000 + target.height / 2); critter.launch(2275, 2000 + target.height / 2, 1, 0, 'someone', s.time); s.critters.push(critter);
  updateCritters(s, NOW, 1 / 30);
  assert.equal(target.gems, 40); assert.equal([...s.gems.values()].reduce((sum, gem) => sum + gem.value, 0), CRITTERS.HIT_MIN);
}

// A bot holding a critter reaches for the biggest creature around, person or bot, and leaves far-off ones alone
for (const [gap, fires] of [[BOTS.CRITTER_RANGE - 30, true], [BOTS.CRITTER_RANGE + 60, false]] as const) {
  const s = arena(); s.critters.clear();
  const bot = s.addPlayer('b', 'B', NOW), giant = s.addPlayer('g', 'G', NOW); bot.isBot = true;
  giant.setGems(300, W, W); giant.dropProtection(); bot.placeAt(1000, 1000);
  giant.placeAt(1000 + bot.width / 2 + gap, 1000 + bot.width / 2 - giant.height / 2);
  for (let i = 0; i < 400 && bot.mouth; i++) botMouth(s, bot, NOW + 1000);
  assert.equal(bot.mouth === '', fires);
}

// The shot you land with bends hard toward somebody roughly ahead, once, for bots and people; facing away still misses
for (const isBot of [false, true]) for (const [degrees, opening, hits] of [[50, true, true], [100, true, false], [50, false, false]] as const) {
  const s = arena(); s.critters.clear();
  const p = s.addPlayer('p', 'P', NOW), q = s.addPlayer('q', 'Q', NOW); p.isBot = isBot;
  p.placeAt(1500, 1500); q.placeAt(1800, 1500); q.dropProtection();
  assert.equal(p.openingShotLoaded, true);
  if (!opening) p.openingShotFired(NOW);
  let hit = false;
  s.onEvent = (name: string) => { if (name === 'critterHit') hit = true; };
  const angle = degrees * Math.PI / 180;
  s.spit(p, Math.cos(angle), Math.sin(angle), NOW);
  assert.equal(p.openingShotLoaded, false, 'only the first shot');
  for (let i = 0; i < 26; i++) updateCritters(s, NOW, 1 / 30);
  assert.equal(hit, hits, `${degrees} degrees off, ${opening ? 'opening' : 'later'} shot`);
}

// Inhale while facing a shot and you catch it, bots and people alike; from the side, not inhaling, or with a full mouth it's a hit
for (const isBot of [false, true]) for (const [facing, inhaling, full, caught] of [[0, true, false, true], [50, true, false, true], [90, true, false, false], [0, false, false, false], [0, true, true, false]] as const) {
  const s = arena(); s.critters.clear();
  const p = s.addPlayer('p', 'P', NOW), q = s.addPlayer('q', 'Q', NOW); q.isBot = isBot;
  p.placeAt(1800, 1500); q.placeAt(1500, 1500); q.dropProtection();
  if (!full) { q.mouth = ''; for (let i = s.critters.length - 1; i >= 0; i--) if (s.critters[i]?.heldBy === 'q') s.critters.splice(i, 1); }
  q.facing = facing * Math.PI / 180;
  if (inhaling) q.startInhale(NOW);
  const events: string[] = [];
  s.onEvent = (name: string, data: Record<string, unknown>) => { if (name === 'critterHit' || name === 'critterCaught') events.push(`${name} ${data.id}`); };
  s.spit(p, -1, 0, NOW);
  for (let i = 0; i < 26; i++) updateCritters(s, NOW, 1 / 30);
  assert.deepEqual(events, [caught ? 'critterCaught q' : 'critterHit p'], `${facing} degrees off, ${inhaling ? '' : 'not '}inhaling, ${full ? 'full' : 'empty'}`);
  if (!caught) continue;
  assert.equal(q.mouth, 'critter'); assert.equal(q.inhaling, false);
  s.spit(q, 1, 0, NOW);
  for (let i = 0; i < 26; i++) updateCritters(s, NOW, 1 / 30);
  assert.equal(events[1], 'critterHit q', 'and it goes back');
}

// The public arena is smaller, and everything in it, bots included, stays inside
{
  const size = WORLD.PUBLIC_SIZE, s = new GameState(undefined, size); enableCritters(s);
  assert.equal(s.worldWidth, size); assert.equal(s.worldHeight, size);
  s.loadedLandings = s.comebacks = true; s.addPlayer('p', 'P', NOW);
  for (let i = 0; i < 900; i++) s.update(1 / 30, NOW + i * 1000 / 30);
  assert(s.players.size > 10, 'filled with bots');
  for (const p of s.players.values()) assert(p.state !== 'alive' || p.capturedBy || p.x >= 0 && p.y >= 0 && p.x + p.width <= size && p.y + p.height <= size, 'creatures stay inside');
  for (const gem of s.gems.values()) assert(gem.x >= 0 && gem.y >= 0 && gem.x <= size && gem.y <= size, 'gems stay inside');
  for (const hole of s.blackHoles) assert(hole.x < size && hole.y < size);
  for (const fan of s.turbines) assert(fan.x < size && fan.y < size);
}
console.log('Fast start: loaded landings, kept gems, earned critters and curving shots passed for bots and people.');
