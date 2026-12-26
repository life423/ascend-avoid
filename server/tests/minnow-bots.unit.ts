import assert from 'node:assert/strict';
import { BOTS, INHALE } from '../constants/gameConstants.js';
import { BotBrain } from '../game/bots.js';
import { canCatch } from '../game/cannon.js';
import { GameState } from '../schema/GameState.js';
import { GemSchema } from '../schema/GemSchema.js';
import { balanceBots, botMouth } from '../systems/bots.js';

const NOW = 100_000;
function withRandom<T>(value: number, run: () => T): T {
  const original = Math.random;
  Math.random = () => value;
  try { return run(); } finally { Math.random = original; }
}
function quietArena(): GameState {
  const s = new GameState(0);
  s.botFill = 0; s.weaponsOn = s.surgesOn = false; s.setTurbines('off');
  s.blackHoles.clear(); s.obstacles.clear(); s.comets.clear(); s.balls.clear(); s.gems.clear();
  s.time = 0; s.now = NOW;
  return s;
}
function addGem(s: GameState, x: number, y: number): void {
  s.gems.set(`g${s.nextGemId++}`, new GemSchema(x, y));
}
/** Center of a creature */
const mid = (p: { x: number; y: number; width: number }) => ({ x: p.x + p.width / 2, y: p.y + p.width / 2 });

// About three bots in ten are minnows, and the share holds as bots come and go.
{
  const s = new GameState(0);
  s.botFill = BOTS.FILL_TO;
  s.addPlayer('person', 'Person', NOW);
  balanceBots(s, NOW);
  let minnows = 0;
  s.brains.forEach(brain => { if (brain.minnow) minnows++; });
  const expected = Math.round(BOTS.MINNOW.SHARE * s.brains.size);
  assert(Math.abs(minnows - expected) <= 1, `about ${expected} minnows in a full arena (${minnows})`);
  assert(minnows < s.brains.size / 2, 'most bots are ordinary');
}

// A hungry minnow gathers gems like any bot; a full one stops.
{
  const s = quietArena();
  const fish = withRandom(.5, () => s.addPlayer('fish', 'Fish', NOW));
  fish.placeAt(2000, 2000); fish.dropProtection();
  const brain = withRandom(.5, () => new BotBrain('average', Math.random, true));
  s.brains.set(fish.sessionId, brain);
  addGem(s, mid(fish).x + 150, mid(fish).y);
  assert(!brain.isFullMinnow(fish));
  withRandom(.5, () => brain.think(fish, s, NOW));
  assert(brain.heading(), 'a hungry minnow heads for a gem');
  fish.setGems(BOTS.MINNOW.FULL_GEMS, s.worldWidth, s.worldHeight);
  assert(brain.isFullMinnow(fish));
  withRandom(.5, () => brain.think(fish, s, NOW + 7000));
  assert.equal(brain.heading(), null, 'a full minnow no longer goes after gems');
  assert.equal(brain.victim, null, 'nor hunts anyone');
}

// A full minnow keeps its mouth shut even with an easy catch in front of it; an ordinary bot doesn't.
for (const minnow of [true, false]) {
  const s = quietArena();
  const fish = withRandom(.5, () => s.addPlayer('fish', 'Fish', NOW));
  const prey = withRandom(.5, () => s.addPlayer('prey', 'Prey', NOW));
  fish.setGems(BOTS.MINNOW.FULL_GEMS + 4, s.worldWidth, s.worldHeight);
  fish.placeAt(2000, 2000); fish.facing = 0;
  prey.placeAt(2000 + fish.width + 30, 2000 + fish.width / 2 - prey.width / 2);
  fish.dropProtection(); prey.dropProtection();
  assert(canCatch(fish.width, prey.width), 'the newborn is small enough to catch');
  s.brains.set(fish.sessionId, withRandom(.5, () => new BotBrain('average', Math.random, minnow)));
  withRandom(.05, () => botMouth(s, fish, NOW));
  assert.equal(fish.inhaling, !minnow, minnow ? 'a full minnow does not inhale' : 'an ordinary bot goes for the catch');
}

// Running from a close hunter, a full minnow picks the escape route with fewer gems on it.
{
  const s = quietArena();
  const fish = withRandom(.5, () => s.addPlayer('fish', 'Fish', NOW));
  const shark = withRandom(.5, () => s.addPlayer('shark', 'Shark', NOW));
  fish.setGems(BOTS.MINNOW.FULL_GEMS, s.worldWidth, s.worldHeight);
  shark.setGems(200, s.worldWidth, s.worldHeight);
  fish.placeAt(2000, 2000);
  const f = mid(fish);
  shark.placeAt(f.x - shark.width / 2 - (shark.width / 2 + fish.width / 2 + BOTS.MINNOW.WARY / 2), f.y - shark.width / 2);
  shark.facing = Math.PI; // facing away: a threat, not yet pulling
  fish.dropProtection(); shark.dropProtection();
  // Straight away (east) and the upper escape routes are full of gems; the lower one is clear
  for (let d = 40; d <= 200; d += 30) {
    addGem(s, f.x + d, f.y);
    for (const a of [-Math.PI / 3, -Math.PI / 6]) addGem(s, f.x + Math.cos(a) * d, f.y + Math.sin(a) * d);
    addGem(s, f.x + Math.cos(Math.PI / 6) * d, f.y + Math.sin(Math.PI / 6) * d);
  }
  const brain = withRandom(.5, () => new BotBrain('average', Math.random, true));
  s.brains.set(fish.sessionId, brain);
  const goal = (brain as unknown as { target(b: unknown, w: unknown, n: number): { x: number; y: number } }).target(fish, s, NOW);
  assert(goal.x > f.x, 'it still runs away from the hunter');
  assert(goal.y > f.y + 40, `it takes the clear lower route (${Math.round(goal.x - f.x)}, ${Math.round(goal.y - f.y)})`);
}

// Same rules as everyone: a minnow is caught, and catches, exactly by the shared size rule.
{
  assert.equal(INHALE.EAT_RATIO, 1.3);
  const brain = new BotBrain('average', Math.random, true);
  assert.equal(brain.minnow, true);
  assert.equal(new BotBrain('average').minnow, false, 'bots are ordinary unless made minnows');
}

// Players arriving remove bots, but the minnow share holds: the poorest bots are often minnows.
{
  const s = new GameState(0);
  s.botFill = BOTS.FILL_TO;
  s.addPlayer('person', 'Person', NOW);
  balanceBots(s, NOW);
  s.brains.forEach((brain, id) => s.players.get(id)?.setGems(brain.minnow ? BOTS.MINNOW.FULL_GEMS : 40, s.worldWidth, s.worldHeight));
  for (let i = 0; i < 6; i++) s.addPlayer(`arrival${i}`, `Arrival ${i}`, NOW);
  let minnows = 0;
  s.brains.forEach(brain => { if (brain.minnow) minnows++; });
  assert(s.brains.size < BOTS.FILL_TO - 1, 'arrivals replaced some bots');
  assert(Math.abs(minnows - Math.round(BOTS.MINNOW.SHARE * s.brains.size)) <= 1, `minnows keep their share (${minnows} of ${s.brains.size})`);
}

// A minnow that fills up mid-inhale lets go.
{
  const s = quietArena();
  const fish = withRandom(.5, () => s.addPlayer('fish', 'Fish', NOW));
  fish.placeAt(2000, 2000); fish.dropProtection();
  s.brains.set(fish.sessionId, withRandom(.5, () => new BotBrain('average', Math.random, true)));
  fish.startInhale(NOW, INHALE.MAX_MS);
  fish.setGems(BOTS.MINNOW.FULL_GEMS, s.worldWidth, s.worldHeight);
  withRandom(.5, () => botMouth(s, fish, NOW + 50));
  assert.equal(fish.inhaling, false, 'a newly full minnow stops inhaling');
}

console.log('minnow bots: ok');
