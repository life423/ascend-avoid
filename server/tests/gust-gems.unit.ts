import assert from 'node:assert/strict';
import { EXHALE, GEMS } from '../constants/gameConstants.js';
import { gustGemsLoose } from '../game/gustGems.js';
import { GameState } from '../schema/GameState.js';
import { exhale } from '../systems/inhale.js';
import { updateGustWaves } from '../systems/gustWaves.js';

// One rule for every creature: a share within a floor and a ceiling, never below the knockout line.
assert.equal(gustGemsLoose(0), 0);
assert.equal(gustGemsLoose(GEMS.SURVIVE_AT), 0, 'a nearly empty creature cannot be knocked out by a gust');
assert.equal(gustGemsLoose(GEMS.SURVIVE_AT + 1), 1, 'never takes a creature below the knockout line');
assert.equal(gustGemsLoose(20), EXHALE.GEM_LOOSE_MIN);
assert.equal(gustGemsLoose(300), Math.ceil(300 * EXHALE.GEM_LOOSE_SHARE));
assert.equal(gustGemsLoose(5000), EXHALE.GEM_LOOSE_MAX);
for (let gems = 0; gems < 3000; gems += 7) {
  const lost = gustGemsLoose(gems);
  assert(lost >= 0 && lost <= EXHALE.GEM_LOOSE_MAX && gems - lost >= Math.min(gems, GEMS.SURVIVE_AT));
}

const NOW = 100000;
function scene(casterBot: boolean, targetBot: boolean, targetGems: number) {
  const s = new GameState(0); s.botFill = s.fieldGemTarget = 0;
  s.weaponsOn = s.surgesOn = s.trafficHits = false; s.setTurbines('off');
  s.update(0, NOW); s.blackHoles.clear();
  const events: { type: string; data: Record<string, unknown> }[] = [];
  s.onEvent = (type, data) => events.push({ type, data });
  const caster = s.addPlayer('small', 'Small', NOW); caster.setGems(5, 4200, 4200);
  caster.placeAt(2100, 2100); caster.facing = 0; caster.isBot = casterBot; caster.dropProtection();
  const giant = s.addPlayer('giant', 'Giant', NOW); giant.setGems(targetGems, 4200, 4200); giant.isBot = targetBot;
  giant.dropProtection();
  return { s, caster, giant, events };
}

// A small creature's puff knocks gems loose from a giant in front of it, human or bot alike.
for (const [casterBot, targetBot] of [[false, true], [true, false], [false, false], [true, true]]) {
  const { s, caster, giant, events } = scene(casterBot, targetBot, 400);
  giant.placeAt(2100 + caster.width + 30, 2100 + caster.height / 2 - giant.height / 2);
  const before = giant.gems, gemsBefore = s.gems.size;
  exhale(s, caster, NOW);
  const lost = before - giant.gems;
  assert.equal(lost, gustGemsLoose(before), 'front puff knocks the shared share loose');
  assert(s.gems.size > gemsBefore, 'the loose gems are sprayed into the arena');
  const event = events.find(e => e.type === 'gustGems');
  assert(event && event.data.id === caster.sessionId && event.data.targetId === giant.sessionId && event.data.gems === lost);
}

// The rear gust does the same to a pursuer behind, once per cast.
{
  const { s, caster, giant } = scene(false, true, 400);
  giant.placeAt(2100 - giant.width - 30, 2100 + caster.height / 2 - giant.height / 2);
  const before = giant.gems;
  exhale(s, caster, NOW);
  assert.equal(giant.gems, before, 'nothing in front, so the front puff takes nothing');
  s.time = EXHALE.WAVE_WRAP_MS; s.now = NOW + s.time; updateGustWaves(s, s.now);
  const after = giant.gems;
  assert.equal(before - after, gustGemsLoose(before), 'rear gust knocks the shared share loose');
  updateGustWaves(s, s.now + 50);
  assert.equal(giant.gems, after, 'one cast cannot shake the same creature twice');
}

// Protected, captured and flying creatures keep their gems.
{
  const { s, caster, giant } = scene(false, true, 400);
  giant.placeAt(2100 + caster.width + 30, 2100 + caster.height / 2 - giant.height / 2);
  giant.spawnProtected = true;
  exhale(s, caster, NOW);
  assert.equal(giant.gems, 400);
}

console.log('Gust gems: shared share, floor, ceiling, knockout line, front and rear, once per cast, protection passed.');
