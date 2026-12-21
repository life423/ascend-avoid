import assert from 'node:assert/strict';
import { BOTS, CANNON } from '../constants/gameConstants.js';
import { BotBrain } from '../game/bots.js';
import { cannonTargetAppeal } from '../game/botAim.js';
import { creatureSize } from '../game/creatureSize.js';
import { GameState } from '../schema/GameState.js';
import { GemSchema } from '../schema/GemSchema.js';
import { updateBots } from '../systems/bots.js';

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
function huntingArena() {
  const s = quietArena();
  const hunter = withRandom(.5, () => s.addPlayer('hunter', 'Hunter', NOW));
  const near = withRandom(.5, () => s.addPlayer('near', 'Near', NOW));
  const far = withRandom(.5, () => s.addPlayer('far', 'Far', NOW));
  hunter.setGems(200, s.worldWidth, s.worldHeight);
  hunter.placeAt(2000, 2000);
  near.placeAt(2000 + hunter.width + 120, 2000 + hunter.width / 2 - near.width / 2);
  far.placeAt(2000 - 260 - far.width, 2000 + hunter.width / 2 - far.width / 2);
  for (const p of [hunter, near, far]) p.dropProtection();
  const brain = withRandom(.5, () => new BotBrain('average'));
  s.brains.set(hunter.sessionId, brain);
  hunter.isBot = true;
  return { s, hunter, near, far, brain };
}

// Bots steer like a thumb on a stick: straight at a diagonal goal, not in right angles.
{
  const s = quietArena();
  const bot = withRandom(.5, () => s.addPlayer('bot', 'Bot', NOW));
  bot.isBot = true; bot.placeAt(2000, 2000); bot.dropProtection();
  const brain = withRandom(.5, () => new BotBrain('average'));
  s.brains.set(bot.sessionId, brain);
  const cx = bot.x + bot.width / 2, cy = bot.y + bot.height / 2;
  s.gems.set('diagonal', new GemSchema(cx + 300, cy + 300));
  const compass = withRandom(.5, () => brain.think(bot, s, NOW));
  assert(compass === 'right' || compass === 'down', 'the compass decision is unchanged');
  assert(brain.steering.x > .6 && brain.steering.y > .6, `steers along the diagonal (${brain.steering.x.toFixed(2)}, ${brain.steering.y.toFixed(2)})`);
  assert(Math.abs(Math.hypot(brain.steering.x, brain.steering.y) - 1) < 1e-9, 'a full push, never faster than anyone can steer');
  withRandom(.5, () => updateBots(s, NOW + 1000));
  const way = bot.steering();
  assert(way.x > .6 && way.y > .6, 'the shared movement input is the same diagonal');
}

// Nothing to go for: it stays put, as before.
{
  const s = quietArena();
  const bot = withRandom(.5, () => s.addPlayer('bot', 'Bot', NOW));
  bot.isBot = true; bot.placeAt(2000, 2000); bot.dropProtection();
  const brain = withRandom(.5, () => new BotBrain('average'));
  const move = withRandom(.5, () => brain.think(bot, s, NOW));
  if (move === null) assert.deepEqual(brain.steering, { x: 0, y: 0 });
  else assert(Math.abs(Math.hypot(brain.steering.x, brain.steering.y) - 1) < 1e-9);
}

// A chase still goes by compass hops: a straight-line chase out-hunts people at the same speed.
{
  const { s, hunter, near, brain } = huntingArena();
  near.placeAt(hunter.x + hunter.width + 200, hunter.y + hunter.width + 200);
  withRandom(.5, () => brain.think(hunter, s, NOW));
  if (brain.victim) assert(brain.steering.x === 0 || brain.steering.y === 0, 'chasing steers along one axis at a time');
}

// Grudges: whoever caught or robbed a bot becomes the one it most wants to hunt, for a while.
{
  const { s, hunter, near, far, brain } = huntingArena();
  withRandom(.5, () => brain.think(hunter, s, NOW));
  assert.equal(brain.victim, near, 'the closer creature is the natural quarry');
  brain.noteWronged(far.sessionId, NOW);
  withRandom(.5, () => brain.think(hunter, s, NOW + 1000));
  assert.equal(brain.victim, far, 'a grudge outweighs a shorter trip');
  assert.equal(brain.grudgeAgainst(NOW + BOTS.GRUDGE_MS + 1), null, 'and it fades');
}
{
  const { s, hunter, far, brain } = huntingArena();
  far.robbing = `${hunter.sessionId}`;
  withRandom(.5, () => updateBots(s, NOW));
  assert.equal(brain.grudgeAgainst(NOW), far.sessionId, 'being robbed starts a grudge (person or bot alike)');
  far.robbing = '';
  hunter.capturedBy = 'near';
  withRandom(.5, () => updateBots(s, NOW + 2000));
  assert.equal(brain.grudgeAgainst(NOW + 2000), 'near', 'being caught starts one too');
}

// A knockout is worth what it takes off the board: a loaded bot prefers finishing a rich creature to a poor one.
{
  const speed = 1250, ammo = CANNON.PAYLOAD_SIZE;
  const poor = cannonTargetAppeal(5, creatureSize(5), ammo, speed, 300, 120);
  const rich = cannonTargetAppeal(BOTS.RICH_PREY_GEMS, creatureSize(BOTS.RICH_PREY_GEMS), creatureSize(1000), speed, 300, 120);
  assert(rich > poor, `finishing a rich creature beats finishing a newborn (${rich.toFixed(0)} vs ${poor.toFixed(0)})`);
  assert(poor < 1000 * BOTS.KO_FLOOR_GEMS / BOTS.RICH_PREY_GEMS + 200, 'a newborn knockout is a small prize');
}

console.log('Bot liveliness passed: stick steering, grudges from catches and thefts, knockout worth by gems.');
