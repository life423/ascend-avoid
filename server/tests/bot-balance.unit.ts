import assert from 'node:assert/strict';
import { BOTS, WORLD } from '../constants/gameConstants.js';
import { BotBrain, pickBotSkill } from '../game/bots.js';
import { BotCannonAim } from '../game/botAim.js';
import { viewShort } from '../game/camera.js';
import { chooseSpawn, SPAWN_MIN_CLEARANCE_SHARE } from '../game/spawnSafety.js';
import { clearanceAt } from '../systems/turbines.js';
import { GameState } from '../schema/GameState.js';
import { balanceBots } from '../systems/bots.js';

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

// Every arena gets a mix of skill tiers, whatever order bots arrive in.
{
  const s = new GameState(0);
  s.botFill = BOTS.FILL_TO;
  s.addPlayer('person', 'Person', NOW);
  balanceBots(s, NOW);
  const counts = { clumsy: 0, average: 0, sharp: 0 };
  s.brains.forEach(brain => counts[brain.skill]++);
  assert.equal(s.brains.size, BOTS.FILL_TO - 1);
  assert(counts.clumsy >= 4 && counts.clumsy <= 6, `a few clumsy bots (${counts.clumsy})`);
  assert(counts.average >= 10 && counts.average <= 13, `most bots average (${counts.average})`);
  assert(counts.sharp >= 2 && counts.sharp <= 4, `a few sharp bots (${counts.sharp})`);
  assert.equal(pickBotSkill(quietArena()), 'average', 'a lone bot is average');
}

// Tiers change judgement, never rules: clumsy aim is worse and slower than sharp aim.
{
  const clumsy = new BotCannonAim(() => .5, BOTS.SKILLS.clumsy.aim, BOTS.SKILLS.clumsy.fireReact);
  const sharp = new BotCannonAim(() => .5, BOTS.SKILLS.sharp.aim, BOTS.SKILLS.sharp.fireReact);
  const observe = () => ({ id: 'target', angle: 0 });
  clumsy.update('c', NOW, NOW, 0, observe); sharp.update('c', NOW, NOW, 0, observe);
  const a = clumsy.update('c', NOW, NOW + 300, 0, observe), b = sharp.update('c', NOW, NOW + 300, 0, observe);
  assert(Math.abs(a.angle) > Math.abs(b.angle), 'a clumsy shot is further off target');
  const brain = withRandom(.9, () => new BotBrain('clumsy'));
  const first = brain.inhaleAim('prey', 1, 0, NOW, () => .9);
  const settled = brain.inhaleAim('prey', 1, 0, NOW + BOTS.INHALE_AIM_SETTLE_MS, () => .9);
  assert(Math.abs(Math.atan2(first.y, first.x)) > .2, 'a first inhale aim at someone new is off');
  assert(Math.abs(Math.atan2(settled.y, settled.x)) < 1e-9, 'and corrects over time, like a thumb on a stick');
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
  return { s, hunter, near, far, brain };
}

// A bot that just caught someone picks someone else next, and every bot spreads its attention.
{
  const { s, hunter, near, far, brain } = huntingArena();
  withRandom(.5, () => brain.think(hunter, s, NOW));
  assert.equal(brain.victim, near, 'the closer creature is the natural quarry');
  brain.noteCatch(near.sessionId, NOW);
  withRandom(.5, () => brain.think(hunter, s, NOW + 1000));
  assert.equal(brain.victim, far, 'right after a catch, it chases someone else');
  const later = NOW + BOTS.AFTER_CATCH_SHUN_MS + 2000;
  withRandom(.5, () => brain.think(hunter, s, later));
  withRandom(.5, () => brain.think(hunter, s, later + BOTS.SKILLS.average.noticeMs[1] + 50));
  assert.equal(brain.victim, near, 'and may come back to them later');

  const other = huntingArena();
  const rival = withRandom(.5, () => new BotBrain('average'));
  other.s.brains.set('rival', rival);
  rival.noteCatch(other.near.sessionId, NOW);
  withRandom(.5, () => other.brain.think(other.hunter, other.s, NOW + 500));
  assert.equal(other.brain.victim, other.far, 'a creature another bot just caught is less appealing to every bot');
}

// New arrivals are noticed after a person's reaction time, not on the very next decision.
{
  const { s, hunter, near, far, brain } = huntingArena();
  far.placeAt(-9000, -9000);
  near.placeAt(-9000, -9000);
  withRandom(.5, () => brain.think(hunter, s, NOW));
  assert.equal(brain.victim, null);
  near.placeAt(2000 + hunter.width + 120, 2000 + hunter.width / 2 - near.width / 2);
  withRandom(.5, () => brain.think(hunter, s, NOW + 400));
  assert.equal(brain.victim, null, 'a creature that just came into view is not pounced on at once');
  withRandom(.5, () => brain.think(hunter, s, NOW + 400 + BOTS.SKILLS.average.noticeMs[1] + 50));
  assert.equal(brain.victim, near, 'once noticed, it is fair game');
}

// Satisfied bots stop hunting small creatures, so ordinary upkeep slims them instead of snowballing.
{
  const { s, hunter, near, brain } = huntingArena();
  hunter.setGems(brain.content + 50, s.worldWidth, s.worldHeight);
  near.placeAt(hunter.x + hunter.width + 120, hunter.y + hunter.width / 2 - near.width / 2);
  withRandom(.5, () => brain.think(hunter, s, NOW));
  assert(brain.isContent(hunter, s));
  assert.equal(brain.victim, null, 'a satisfied bot leaves small creatures alone');
  assert(BOTS.SKILLS.sharp.content[1] < 3000, 'even the greediest bots are satisfied well before thousands of gems');
}

// Respawns never fall back to the wall: in a packed arena the spot stays clear of phone touch controls.
function packedArena(count: number) {
  const s = quietArena();
  const players = withRandom(.5, () => Array.from({ length: count }, (_, i) => s.addPlayer(`p${i}`, `P${i}`, NOW)));
  players.forEach((p, i) => {
    p.setGems(3000, s.worldWidth, s.worldHeight);
    p.placeAt(500 + (i % 6) * 640, 500 + Math.floor(i / 6) * 700);
    p.state = 'alive'; p.dropProtection();
  });
  const newcomer = s.addPlayer('newcomer', 'Newcomer', NOW);
  newcomer.placeAt(-9000, -9000);
  return { s, newcomer };
}
for (const count of [24, 30]) {
  const { s, newcomer } = packedArena(count);
  let spawned = 0;
  for (const waited of [0, 1000, 2000, 3000, 6000]) for (let attempt = 0; attempt < 6; attempt++) {
    const spot = chooseSpawn(s, newcomer, false, waited);
    if (!spot) continue;
    spawned++;
    const cx = spot.x + newcomer.width / 2, cy = spot.y + newcomer.height / 2;
    const edge = Math.min(cx, cy, s.worldWidth - cx, s.worldHeight - cy);
    assert(edge >= viewShort(newcomer.width) / 2, `spawn ${Math.round(edge)} from the wall would sit under the touch controls`);
    assert(clearanceAt(s, cx, cy, newcomer, s.leader()) >= WORLD.SPAWN_CLEARANCE * SPAWN_MIN_CLEARANCE_SHARE);
  }
  if (count === 24) assert(spawned > 0, 'a crowded but not full arena still finds an interior spot once the wait relaxes clearance');
}
{
  // Waiting players are retried and eventually placed inside, not left on the joining screen.
  const { s, newcomer } = packedArena(24);
  newcomer.state = 'spawning'; newcomer.respawnAt = NOW;
  for (let t = 0; t <= 4000 && newcomer.state !== 'alive'; t += 250) s.spawn(newcomer, NOW + t);
  assert.equal(newcomer.state, 'alive');
}

console.log('Bot balance passed: skill mix, fallible aim, spread-out hunting, reaction time, satisfied bots and interior respawns.');
