import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { GEMS, LIFE_GOAL, ROUND, STRUGGLE, WORLD } from '../constants/gameConstants.js';
import { GameState } from '../schema/GameState.js';
import { CritterSchema } from '../schema/CritterSchema.js';
import { enableRounds, endRound } from '../systems/rounds.js';
import { clearCapture, knockOutWithGems, updateInhales } from '../systems/inhale.js';
import { tapsToEscape, wriggle } from '../systems/struggle.js';
import { startLifeGoals, type GoalNotice } from '../systems/lifeGoals.js';

const NOW = 180_000;
function arena() {
  const s = new GameState(0);
  s.botFill = 0;
  s.weaponsOn = s.surgesOn = s.trafficHits = false;
  s.setTurbines('off');
  s.update(0, NOW);
  s.blackHoles.clear();
  s.loadedLandings = true;
  s.critters.push(new CritterSchema(700, 700));
  for (let i = 0; i < LIFE_GOAL.COLLECT; i++) s.addGem(500 + i * 60, 500);
  return s;
}

function draw(s: GameState, roll: number) {
  const random = Math.random;
  try { Math.random = () => roll; startLifeGoals(s); }
  finally { Math.random = random; }
}

function match(bot: boolean, roll: number) {
  const s = arena(), p = s.addPlayer('p', 'P', NOW), rival = s.addPlayer('r', 'R', NOW);
  p.isBot = bot;
  rival.setGems(250, WORLD.WIDTH, WORLD.HEIGHT);
  p.placeAt(1800, 1800);
  rival.placeAt(2400, 1800);
  enableRounds(s, NOW);
  draw(s, roll);
  const tick = (ms = 50) => s.update(ms / 1000, s.now + ms);
  function nextLife(next: number) {
    knockOutWithGems(s, p, s.now);
    tick();
    assert(s.spawn(p, s.now + WORLD.RESPAWN_DELAY_MS));
    draw(s, next);
    p.placeAt(1800, 1800);
    s.update(0, s.now + WORLD.RESPAWN_DELAY_MS);
  }
  function catchOne(ms = 50) {
    p.facing = 0;
    s.critters.push(new CritterSchema(p.x + p.width, p.y + p.width / 2));
    p.startInhale(s.now);
    tick(ms);
    p.stopInhale(s.now);
    assert.equal(p.mouth, 'critter');
  }
  function hit() {
    if (!p.mouth) catchOne();
    if (p.spitReadyAt > s.now) tick(p.spitReadyAt - s.now);
    rival.placeAt(p.x + p.width + 320, p.y + (p.width - rival.width) / 2);
    rival.dropProtection();
    const before = rival.gems;
    s.spit(p, 1, 0, s.now);
    tick(400);
    assert(rival.gems < before, 'the shot reached the rival');
  }
  function caught() {
    rival.placeAt(1000, 1000);
    p.placeAt(rival.x + rival.width * .8 - p.width / 2 + 1, rival.y + (rival.height - p.height) / 2);
    rival.dropProtection(); p.dropProtection(); rival.facing = 0;
    rival.startInhale(s.now);
    updateInhales(s, s.now, .01);
    assert.equal(p.capturedBy, 'r');
  }
  function paid(total = 5) {
    assert(p.lifeGoal?.notice.done);
    assert.equal(p.gems, total);
    tick();
    assert.equal(p.gems, total, 'paid once');
  }
  return { s, p, rival, tick, nextLife, catchOne, hit, caught, paid };
}

for (const bot of [false, true]) {
  {
    const { s, p, tick, paid } = match(bot, 0);
    assert.equal(p.lifeGoal?.notice.kind, 'gems');
    for (const gem of s.gems.values()) {
      gem.moveTo(p.x + p.width / 2, p.y + p.width / 2);
      tick();
    }
    paid(15);
  }
  {
    const { s, p, tick, catchOne, paid } = match(bot, .3);
    assert.equal(p.lifeGoal?.notice.kind, 'catch');
    tick();
    assert.equal(p.gems, 0, 'landing loaded is not a catch');
    s.spit(p, -1, 0, s.now);
    catchOne();
    paid();
  }
  {
    const { s, p, rival, hit, paid } = match(bot, .6);
    assert.equal(p.lifeGoal?.notice.kind, 'bigger');
    p.setGems(30, s.worldWidth, s.worldHeight);
    rival.setGems(10, s.worldWidth, s.worldHeight);
    hit();
    assert.equal(p.gems, 30, 'smaller rival');
    rival.setGems(31, s.worldWidth, s.worldHeight);
    assert(rival.width > p.width);
    hit();
    assert(rival.width < p.width, 'compare before the spill');
    paid(35);
  }
  {
    const { s, p, hit, nextLife, paid } = match(bot, .99);
    assert.equal(p.lifeGoal?.notice.kind, 'hits', 'escape is not a first goal');
    s.countCritterHit('p', '');
    s.countCritterHit('p', 'p');
    hit();
    assert.equal(p.gems, 0, 'one rival hit');
    nextLife(0);
    assert.equal(p.lifeGoal?.notice.kind, 'gems');
    nextLife(.6);
    assert.equal(p.lifeGoal?.notice.kind, 'hits');
    hit();
    assert.equal(p.gems, 0, 'hits reset each life');
    hit();
    paid();
  }
  for (const escape of [false, true]) {
    const { s, p, nextLife, caught, paid, tick } = match(bot, 0);
    nextLife(.99);
    assert.equal(p.lifeGoal?.notice.kind, 'escape');
    caught();
    if (!escape) {
      clearCapture(s, 'r', s.now);
      tick();
      assert(!p.capturedBy && !p.lifeGoal?.notice.done);
      continue;
    }
    const events: string[] = [];
    s.onEvent = type => events.push(type);
    const taps = tapsToEscape(p.captureRatio);
    for (let i = 1; i <= taps; i++) wriggle(s, p, s.now + i * STRUGGLE.TAP_GAP_MS);
    assert(events.includes('breakout'));
    s.update(0, s.now + taps * STRUGGLE.TAP_GAP_MS);
    paid();
  }
}

for (const practice of [false, true]) {
  const s = arena();
  if (practice) enableRounds(s, NOW);
  s.practice.enabled = practice;
  const p = s.addPlayer('p', 'P', NOW);
  s.update(.03, NOW + 30);
  assert.equal(p.lifeGoal, null);
}

{
  const s = arena();
  enableRounds(s, NOW);
  s.botFill = 2;
  const p = s.addPlayer('p', 'P', NOW);
  assert(p.lifeGoal && [...s.players.values()].some(other => other.isBot && other.lifeGoal));
  const first = p.lifeGoal.notice.kind;
  knockOutWithGems(s, p, NOW);
  s.update(.03, NOW + WORLD.RESPAWN_DELAY_MS + 1);
  const next = p.lifeGoal.notice.kind;
  assert.notEqual(next, first);
  endRound(s, s.now);
  assert(!p.lifeGoal);
  s.update(.03, s.now + ROUND.RESULTS_MS);
  const fresh = s.players.get('p')?.lifeGoal;
  assert(fresh && fresh.notice.round === 2 && !fresh.notice.done);
  assert.notEqual(fresh.notice.kind, next);
}

for (const left of [15_000, 1000]) {
  const s = arena();
  enableRounds(s, NOW);
  s.roundEndsAt = left;
  const p = s.addPlayer('p', 'P', NOW);
  assert.equal(p.lifeGoal, null);
  for (const gem of s.gems.values()) gem.moveTo(p.x + p.width / 2, p.y + p.width / 2);
  s.update(.05, NOW + 50);
  assert.equal(p.lifeGoal, null);
  assert.equal(p.gems, 10);
}

{
  const { s, p, catchOne } = match(false, .3);
  p.resetGems(1e8, WORLD.WIDTH, WORLD.HEIGHT);
  s.spit(p, -1, 0, NOW);
  catchOne(0);
  assert.equal(p.gems, 1e8 + 5);
  assert(p.width <= WORLD.WIDTH * GEMS.SIZE_MAX_SHARE);
}

{
  const { goalText, showCompletion } = createRequire(__filename)('../../src/ui/lifeGoal.ts');
  const goal: GoalNotice = { kind: 'catch', round: 1, at: 0, done: false };
  assert.equal(goalText(goal, true), 'Hold INHALE to catch a critter');
  assert.equal(goalText(goal, false), 'Hold Space to catch a critter');
  const done = { ...goal, done: true }, me = { state: 'alive' };
  assert.equal(goalText(done, true), 'Goal done! +5 gems');
  for (const field of ['capturedBy', 'flying', 'sliding', 'stunned', 'recovering', 'puffVx']) {
    assert(!showCompletion(done, { ...me, [field]: 1 }, true, 5000));
  }
  assert(!showCompletion(done, me, false, 6000));
  assert(showCompletion(done, me, true, 8000));
  assert(showCompletion(done, me, true, 8000 + LIFE_GOAL.DONE_MS - 1));
  assert(!showCompletion(done, me, true, 8000 + LIFE_GOAL.DONE_MS));
  const dropped = { ...done };
  assert(!showCompletion(dropped, { state: 'dead' }, true, 100));
  assert(!showCompletion(dropped, me, true, 200));
}
console.log('Life goals passed');
