import assert from 'node:assert/strict';
import { GameState } from '../schema/GameState.js';
import { GEMS, STRUGGLE, CANNON } from '../constants/gameConstants.js';
import { updateInhales, fireCaptive } from '../systems/inhale.js';
import { escapeSpill, tapsToEscape, wriggle } from '../systems/struggle.js';

const NOW = 100000;
function caught(bots = false, captorGems = 250) {
  const state = new GameState(0); state.botFill = 0; state.fieldGemTarget = 0; state.surgesOn = false; state.weaponsOn = false; state.setTurbines('off'); state.update(0, NOW);
  const captor = state.addPlayer('captor', 'Captor', NOW), captive = state.addPlayer('captive', 'Captive', NOW);
  captor.isBot = captive.isBot = bots;
  captor.setGems(captorGems, 4200, 4200); captive.setGems(10, 4200, 4200);
  captor.placeAt(1000, 1000); captive.placeAt(captor.x + captor.width * .8 - captive.width / 2 + 1, captor.y + (captor.height - captive.height) / 2);
  captor.spawnProtected = captive.spawnProtected = false; captor.facing = 0;
  captor.startInhale(NOW); updateInhales(state, NOW, .01);
  assert.equal(captive.capturedBy, 'captor'); assert.equal(captive.struggle, 0);
  return { state, captor, captive };
}

// A bigger mouth takes more presses, within fixed bounds
assert.equal(tapsToEscape(1.3), STRUGGLE.TAPS_MIN); assert.equal(tapsToEscape(4), STRUGGLE.TAPS_MAX); assert.equal(tapsToEscape(40), STRUGGLE.TAPS_MAX);

for (const bots of [false, true]) {
  const { state, captor, captive } = caught(bots);
  const events: string[] = []; state.onEvent = type => events.push(type);
  const taps = tapsToEscape(captive.captureRatio), total = captor.gems + captive.gems;
  let now = NOW, free = false;
  for (let i = 0; i < taps; i++) {
    now += STRUGGLE.TAP_GAP_MS;
    assert.equal(free, false); free = wriggle(state, captive, now);
    assert.equal(wriggle(state, captive, now + 10), false, 'presses faster than a thumb count once');
  }
  assert(free, 'the last press breaks free, the same for people and bots');
  assert.equal(captive.capturedBy, ''); assert.equal(captor.gulping, ''); assert.equal(captive.struggle, 0);
  assert(captor.stunned, 'the captor is dazed for a moment');
  assert(captive.x + captive.width / 2 < captor.x, 'out of the back, not in front of the mouth');
  assert(captive.recaptureAfter >= now + CANNON.ESCAPE_SAFE_MS, 'nobody can swallow it again at once');
  let loose = 0; state.gems.forEach(gem => { loose += gem.value; });
  assert.equal(captor.gems + captive.gems + loose, total, 'gems are only knocked loose, never made or lost');
  assert(loose > 0); assert(events.includes('breakout'));
  assert.equal(wriggle(state, captive, now + 1000), false, 'a free creature has nothing to wriggle out of');
}
// A captor that fires first wins, and a new catch starts from nothing
{
  const { state, captor, captive } = caught();
  for (let i = 1; i < 6; i++) wriggle(state, captive, NOW + i * 200);
  assert(captive.struggle > .3); captor.captureNeedsRelease = false;
  assert(fireCaptive(state, captor, NOW + 1300)); assert(captive.flying); assert.equal(captive.struggle, 0);
  assert.equal(wriggle(state, captive, NOW + 1500), false);
}
assert.equal(escapeSpill(GEMS.SURVIVE_AT), 0); assert.equal(escapeSpill(100000), STRUGGLE.SPILL_MAX);
console.log('Struggle: press counts, thumb limit, pop-out, captor daze, gem conservation and firing first passed.');
