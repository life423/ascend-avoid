import assert from 'node:assert/strict';
import { GameState } from '../schema/GameState.js';
import { ROUND, WORLD } from '../constants/gameConstants.js';
import { enableRounds, endRound, roundSlotEnd, type RoundOver } from '../systems/rounds.js';
import { initializeWeaponSets } from '../systems/weapons.js';
import { allWeapons } from '../game/weaponKit.js';
import { enableRelic } from '../systems/relic.js';
import { enableCritters } from '../systems/critters.js';

const SLOT = ROUND.LENGTH_MS;
// 20:01:30 UTC: halfway into the 20:00 slot
const NOON = Date.UTC(2026, 11, 21, 20, 1, 30);

// Rounds end on the clock: :00, :03, :06...
assert.equal(roundSlotEnd(NOON), Date.UTC(2026, 11, 21, 20, 3, 0));
assert.equal(roundSlotEnd(Date.UTC(2026, 11, 21, 20, 3, 0)), Date.UTC(2026, 11, 21, 20, 6, 0), 'a slot boundary starts the next slot');

// Worlds don't play rounds unless the room switches them on, so tests and lessons are unchanged
assert.equal(new GameState(0).roundsOn, false);

{
  const s = new GameState(0);
  s.update(0, NOON);
  enableRounds(s, NOON);
  assert.equal(s.roundsOn, true);
  assert.equal(s.roundNumber, 1);
  assert.equal(s.roundPhase, 'playing');
  assert.equal(s.roundEndsAt - s.time, roundSlotEnd(NOON) - NOON, 'the first round ends at the next clock slot');
  const late = new GameState(0);
  const lateNow = roundSlotEnd(NOON) - 30_000;
  late.update(0, lateNow);
  enableRounds(late, lateNow);
  assert.equal(late.roundEndsAt - late.time, 30_000 + SLOT, 'too little left: the first round runs to the following slot');
}

/** A full live arena: bots, weapons, relic, the gem field. */
function liveArena(now: number) {
  const s = new GameState();
  initializeWeaponSets(s);
  enableRelic(s);
  enableCritters(s);
  s.update(0, now);
  enableRounds(s, now);
  const events: { type: string; data: Record<string, unknown> }[] = [];
  s.onEvent = (type, data) => events.push({ type, data });
  return { s, events };
}

{
  let now = NOON;
  const { s, events } = liveArena(now);
  const human = s.addPlayer('human', 'Human', now);
  const dt = 1 / 20;
  // Play a minute so bots grow, fight and spill gems
  for (let i = 0; i < 20 * 60; i++) { now += 50; s.update(dt, now); }
  human.resetGems(37, s.worldWidth, s.worldHeight);
  human.steer(1, 0);
  // Knock one bot out right before the buzzer: it is brought back with everyone else
  const bots = [...s.players.values()].filter(p => p.isBot);
  assert(bots.length >= 10, 'the arena is filled with bots');
  const downed = bots[0];
  downed.knockOut(now);
  const before = [...s.players.values()].map(p => ({ id: p.sessionId, gems: p.gems })).sort((a, b) => b.gems - a.gems);
  const best = before[0];
  assert(best.gems > 0);

  // Hold a critter (if this arena has them) into the buzzer
  const critter = s.critters.at(0);
  assert(critter, 'the live arena has critters');
  if (!critter.heldBy) { critter.respawnAt = 0; critter.hold('human'); human.mouth = 'critter'; }
  // The buzzer
  s.roundEndsAt = s.time + 1;
  now += 50; s.update(dt, now);
  const over = events.find(e => e.type === 'roundOver')?.data as unknown as RoundOver;
  assert(over, 'the round announces its result');
  assert.equal(over.round, 1);
  assert.equal(over.standings.length, s.players.size, 'everyone in the arena is ranked');
  assert.equal(over.standings[0].id, best.id, 'the most gems at the buzzer wins');
  for (let i = 1; i < over.standings.length; i++) assert(over.standings[i - 1].gems >= over.standings[i].gems, 'most gems first');
  assert.equal(over.standings.find(r => r.id === 'human')?.gems, 37);
  assert.equal(s.roundPhase, 'results');
  assert.equal(over.nextAt, s.roundEndsAt);

  // Everyone, bot or person, starts over exactly the same way
  for (const p of s.players.values()) {
    assert.equal(p.gems, 0, `${p.name} starts the new round with no gems`);
    assert.equal(p.capturedBy, '');
    assert.equal(p.gulping, '');
    assert.equal(p.inhaling, false);
    if (p.state === 'alive') {
      assert(p.spawnProtected, `${p.name} is protected through the results`);
      assert(p.protectionEndsAt >= now + ROUND.RESULTS_MS, `protection outlasts the pause: ${p.name} ${p.protectionEndsAt - now} bot=${p.isBot}`);
    }
  }
  assert.equal(downed.state, 'alive', 'a knocked-out creature rejoins for the new round');
  assert.equal(new Set([...s.players.values()].map(p => p.width)).size, 1, 'every body is back to newborn size');
  const protections = new Set([...s.players.values()].filter(p => p.state === 'alive').map(p => p.protectionEndsAt));
  assert.equal(protections.size, 1, 'the same protection for every creature');
  for (const w of allWeapons(s)) {
    assert.equal(w.phase, 'waiting', 'weapons are released afresh');
    assert.equal(w.owner, '');
    assert.equal(w.parts.length, 0);
  }
  assert(![...s.gems.values()].some(g => g.sprayed), 'last round\'s spills are gone');
  assert.equal(s.relic.carrierId, '');
  assert(s.critters.every(c => !c.heldBy && !c.flying), 'no critter is carried into the new round');
  assert([...s.players.values()].every(p => p.mouth !== 'critter'));

  // The results pause: nobody moves, people and bots alike
  // (A creature still waiting for a clear spot is placed later in the pause, as any spawn is)
  const at = new Map([...s.players.values()].filter(p => p.state === 'alive').map(p => [p.sessionId, { x: p.x, y: p.y }]));
  assert(at.size >= s.players.size / 2, `most creatures are placed at once: ${at.size} of ${s.players.size}`);
  human.steer(1, 0);
  for (let i = 0; i < 20 * 3; i++) { now += 50; s.update(dt, now); }
  for (const p of s.players.values()) {
    const was = at.get(p.sessionId);
    assert.equal(p.gems, 0, 'nobody can collect a head start');
    if (!was) continue;
    assert.equal(p.state, 'alive', 'nobody is hurt during the results');
    assert(Math.hypot(p.x - was.x, p.y - was.y) < 2, `${p.name} waits during the results: moved ${Math.hypot(p.x - was.x, p.y - was.y).toFixed(1)} from ${was.x.toFixed(0)},${was.y.toFixed(0)} to ${p.x.toFixed(0)},${p.y.toFixed(0)} state=${p.state} fly=${p.flying}`);
  }
  assert.equal(human.steering().x, 0);
  // Anyone still waiting for a clear spot is placed well before play resumes
  for (let i = 0; i < 20 * 2; i++) { now += 50; s.update(dt, now); }
  assert([...s.players.values()].every(p => p.state === 'alive'), `everyone is in place before the round starts: ${[...s.players.values()].filter(p => p.state !== 'alive').length} waiting`);

  // Play resumes; the round after ends on the clock
  for (let i = 0; i < 20 * 5 && s.roundPhase === 'results'; i++) { now += 50; s.update(dt, now); }
  assert.equal(s.roundPhase, 'playing');
  assert.equal(s.roundNumber, 2);
  assert(events.some(e => e.type === 'roundStart' && e.data.round === 2));
  const wallEnd = now + (s.roundEndsAt - s.time);
  assert.equal(wallEnd % SLOT, 0, 'the next round ends on a clock slot');
  assert(wallEnd - now >= ROUND.MIN_FIRST_MS && wallEnd - now <= SLOT + ROUND.MIN_FIRST_MS, 'a real round, never a stub');
  for (const p of s.players.values()) if (p.state === 'alive') assert(p.protectionEndsAt - now >= WORLD.SPAWN_PROTECTION_MS - 100, 'the usual spawn protection after the pause');

  // Bots move again
  const after = new Map([...s.players.values()].map(p => [p.sessionId, { x: p.x, y: p.y }]));
  for (let i = 0; i < 20 * 3; i++) { now += 50; s.update(dt, now); }
  const moved = [...s.players.values()].filter(p => {
    const was = after.get(p.sessionId);
    return p.isBot && was !== undefined && Math.hypot(p.x - was.x, p.y - was.y) > 20;
  });
  assert(moved.length >= bots.length / 2, 'bots play again once the round starts');
}

{
  // Someone joining during the results waits with everyone, equally protected
  let now = NOON;
  const { s } = liveArena(now);
  s.roundEndsAt = s.time + 1;
  now += 50; s.update(0.05, now);
  assert.equal(s.roundPhase, 'results');
  const late = s.addPlayer('late', 'Late', now);
  if (late.state === 'alive') assert(late.protectionEndsAt >= now + (s.roundEndsAt - s.time), `a new arrival is protected until play resumes (${late.protectionEndsAt - now} vs ${s.roundEndsAt - s.time})`);
}

{
  // Field gems inside a turbine and a surge in progress don't survive into the pause
  let now = NOON;
  const { s } = liveArena(now);
  s.addPlayer('p', 'P', now);
  now += 50; s.update(0.05, now);
  const turbine = s.turbines.at(0) ?? (s.placeTurbine(1000, 1000, 0, true), s.turbines.at(0));
  assert(turbine);
  const field = s.fieldGems;
  s.addFlight(turbine, '', turbine.x, turbine.y, 1, true, turbine.x, turbine.y);
  s.addFlight(turbine, '', turbine.x, turbine.y, 1, false, turbine.x, turbine.y);
  const added = [...s.flights.keys()];
  s.surgePhase = 'active'; s.surgeAt = s.time + 20_000; s.surgeShowerAt = s.time; s.surgeX = s.surgeY = 2100;
  endRound(s, now);
  assert.equal(s.roundPhase, 'results');
  assert.equal(s.fieldGems, field - 1, 'a counted gem lost with its turbine flight is uncounted from the field');
  assert(added.every(id => !s.flights.has(id)), 'flights in progress at the buzzer are cleared');
  assert.equal(s.surgePhase, 'waiting', 'a surge in progress ends at the buzzer');
  assert(s.surgeAt >= s.roundEndsAt, 'the next surge waits for the new round');
  for (let i = 0; i < 20 * 6; i++) { now += 50; s.update(0.05, now); }
  assert.equal(s.jackpotOn, false, 'no jackpot lands during the pause');
  assert([...s.players.values()].every(p => p.gems === 0), 'nobody gains gems during the pause');
}

console.log('rounds: ok');
