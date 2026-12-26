import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { GEMS, LIFE_GOAL, ROUND, WORLD } from '../constants/gameConstants.js';
import { GameState } from '../schema/GameState.js';
import { CritterSchema } from '../schema/CritterSchema.js';
import { enableRounds, endRound } from '../systems/rounds.js';
import { exhale, knockOutWithGems } from '../systems/inhale.js';
import { startLifeGoals, type GoalNotice } from '../systems/lifeGoals.js';

const NOW = 180_000;
function arena(rounds = true) {
  const s = new GameState(0);
  s.botFill = 0;
  s.weaponsOn = s.surgesOn = s.trafficHits = false;
  s.setTurbines('off');
  s.update(0, NOW);
  s.blackHoles.clear();
  s.loadedLandings = true;
  if (rounds) enableRounds(s, NOW);
  return s;
}

for (const practice of [false, true]) {
  const s = arena(practice);
  s.practice.enabled = practice;
  const p = s.addPlayer('p', 'P', NOW);
  s.update(.03, NOW + 30);
  assert.equal(p.lifeGoal, null);
}

{
  const s = arena();
  s.botFill = 2;
  const p = s.addPlayer('p', 'P', NOW);
  const bot = [...s.players.values()].find(other => other.isBot);
  assert(p.lifeGoal && bot?.lifeGoal);
  const first = p.lifeGoal.notice.kind;
  knockOutWithGems(s, p, NOW);
  s.update(.03, NOW + WORLD.RESPAWN_DELAY_MS + 1);
  assert.equal(p.state, 'alive');
  const next = p.lifeGoal.notice.kind;
  assert.notEqual(next, first);
  endRound(s, s.now);
  assert(!p.lifeGoal);
  s.update(.03, s.now + ROUND.RESULTS_MS);
  const fresh = s.players.get('p')?.lifeGoal;
  assert(fresh && fresh.notice.round === 2 && !fresh.notice.done);
  assert.notEqual(fresh.notice.kind, next);
}

// Draw each ticket from the same stocked arena, then play it without a room.
const kinds = ['puff', 'spit', 'move', 'gems', 'catch'] as const;
for (const bot of [false, true]) for (const [index, kind] of kinds.entries()) {
  const s = arena(false), p = s.addPlayer('p', 'P', NOW);
  p.isBot = bot;
  p.placeAt(1800, 1800);
  const wild = new CritterSchema(700, 700);
  s.critters.push(wild);
  for (let i = 0; i < LIFE_GOAL.COLLECT; i++) s.addGem(500 + i * 60, 500);
  enableRounds(s, NOW);
  const random = Math.random;
  try {
    Math.random = () => (index + .5) / kinds.length;
    startLifeGoals(s);
  } finally { Math.random = random; }
  assert.equal(p.lifeGoal?.notice.kind, kind);
  const tick = () => s.update(.05, s.now + 50);
  tick();
  assert.equal(p.gems, 0, 'landing loaded is not a catch');
  if (kind === 'move') {
    p.steer(1, 0);
    for (let i = 0; i < 60; i++) tick();
  } else if (kind === 'gems') {
    for (const gem of s.gems.values()) {
      gem.moveTo(p.x + p.width / 2, p.y + p.width / 2);
      tick();
    }
  } else {
    s.spit(p, 1, 0, s.now);
    tick();
    if (kind === 'puff') {
      while (s.now < p.spitReadyAt) tick();
      const events: string[] = [];
      s.onEvent = type => events.push(type);
      exhale(s, p, s.now);
      tick();
      assert.deepEqual(events, ['exhale']);
    }
    if (kind === 'catch') {
      wild.place(p.x + p.width, p.y + p.width / 2);
      p.startInhale(s.now);
      tick();
      assert.equal(p.mouth, 'critter');
    }
  }
  assert(p.lifeGoal?.notice.done, kind);
  const expected = (kind === 'gems' ? LIFE_GOAL.COLLECT : 0) + 5;
  assert.equal(p.gems, expected);
  tick();
  assert.equal(p.gems, expected, 'paid once');
}

{
  const s = arena(false);
  const p = s.addPlayer('p', 'P', NOW);
  enableRounds(s, NOW);

  const random = Math.random;
  try { Math.random = () => 0; startLifeGoals(s); }
  finally { Math.random = random; }
  assert.equal(p.lifeGoal?.notice.kind, 'puff');
  p.resetGems(1e8, WORLD.WIDTH, WORLD.HEIGHT);
  s.spit(p, 1, 0, NOW);
  exhale(s, p, NOW + 500);
  s.update(0, NOW + 500);
  assert.equal(p.gems, 1e8 + 5);
  assert(p.width <= WORLD.WIDTH * GEMS.SIZE_MAX_SHARE);
}

{
  const s = arena();
  s.roundEndsAt = 1000;
  const p = s.addPlayer('p', 'P', NOW);
  const goal = p.lifeGoal?.notice;
  assert(goal?.quick);
  assert(goal.kind === 'spit' || goal.kind === 'move');
  p.placeAt(1800, 1800);
  p.steer(1, 0);
  s.spit(p, 1, 0, NOW);
  s.update(.05, NOW + 50);
  assert.equal(p.gems, 5);
}

// Keep browser source outside the server build.
function wording() {
  const path = '../../src/ui/lifeGoal.ts';
  const { goalText } = createRequire(__filename)(path);
  const goal: GoalNotice = { kind: 'spit', round: 1, at: 0, done: false };
  assert.equal(goalText(goal, true, true, false), 'Tap SPIT');
  assert.match(goalText(goal, false, true, false), /Space/);
  assert.equal(goalText({ ...goal, done: true }, true, false, true), 'Goal done! +5');
  assert.match(goalText({ ...goal, kind: 'catch' }, true, false, false), /INHALE/);
  assert.equal(goalText({ ...goal, done: true }, true, false, false), 'Goal done! +5 gems');
}
wording();
console.log('Life goals passed');
