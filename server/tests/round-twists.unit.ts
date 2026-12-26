import assert from 'node:assert/strict';
import { GameState } from '../schema/GameState.js';
import { CRITTERS, ROUND, ROUND_TWISTS } from '../constants/gameConstants.js';
import { gemFactor } from '../game/roundTwist.js';
import { enableCritters } from '../systems/critters.js';
import { endRound, enableRounds, roundAwards, roundSlotEnd } from '../systems/rounds.js';
import { applyTwist, enableTwists, twistFor } from '../systems/twists.js';
import { collectGems, sprayGems } from '../systems/gems.js';

const NOW = Date.UTC(2026, 11, 26, 12, 0, 1);
const end = roundSlotEnd(NOW);
// Every twist comes round once in ORDER.length rounds, and arenas agree because it follows the clock
const seen = new Set(Array.from({ length: ROUND_TWISTS.ORDER.length }, (_, i) => twistFor(end + i * ROUND.LENGTH_MS)));
assert.equal(seen.size, ROUND_TWISTS.ORDER.length); assert.equal(twistFor(end), twistFor(end + ROUND_TWISTS.ORDER.length * ROUND.LENGTH_MS));

assert(!seen.has('weapons'), 'Weapon Workshop sits out of the rotation');

const state = new GameState(0); state.botFill = 0; state.fieldGemTarget = 0; state.surgesOn = false; state.blackHoles.clear(); state.setTurbines('off'); state.update(0, NOW);
enableCritters(state); enableRounds(state, NOW); enableTwists(state, end);
const me = state.addPlayer('me', 'Me', NOW), bot = state.addPlayer('bot', 'Bot', NOW); bot.isBot = true;
let now = NOW;
for (let i = 0; i < ROUND_TWISTS.ORDER.length; i++) {
  const twist = state.roundTwist;
  assert.equal(state.weaponsOn, twist === 'weapons', 'weapons only in their own round');
  assert.equal(state.relic.phase !== 'disabled', twist === 'comet', 'the relic only in its own round');
  const critters = twist === 'critters' ? ROUND_TWISTS.CRITTERS : CRITTERS.COUNT;
  assert(state.critters.length >= critters && state.critters.length <= critters + 2, 'the usual critters, plus at most the one each creature lands with');
  me.roundHits = 2; bot.roundHits = 5; me.roundEscapes = 1;
  assert.deepEqual(roundAwards(state).map(a => [a.kind, a.id, a.count]), [['hits', 'bot', 5], ['escapes', 'me', 1]]);
  now = NOW + (state.roundEndsAt - state.time) + state.time; state.time = state.roundEndsAt;
  const over = endRound(state, now);
  assert.equal(over.next, state.roundTwist); assert.notEqual(over.next, twist, 'the next round is a different one');
  assert.deepEqual(roundAwards(state), [], 'counts start again');
  state.update(1 / 30, now + ROUND.RESULTS_MS + 100);
  assert.equal(state.roundPhase, 'playing');
}
// Weapon Workshop still works when it's asked for
applyTwist(state, 'weapons', 0); assert(state.weaponsOn); applyTwist(state, 'zoom', 0); assert(!state.weaponsOn);
// Double gems: at the start, at the finish, and all through a Gem Rush
const round = { roundTwist: 'weapons', roundPhase: 'playing', roundStartedAt: 0, roundEndsAt: ROUND.LENGTH_MS };
assert.equal(gemFactor(round, 1000), 2); assert.equal(gemFactor(round, ROUND.LENGTH_MS / 2), 1); assert.equal(gemFactor(round, ROUND.LENGTH_MS - 1000), 2);
assert.equal(gemFactor({ ...round, roundTwist: 'gems' }, ROUND.LENGTH_MS / 2), 2); assert.equal(gemFactor({ ...round, roundTwist: '' }, 1000), 1); assert.equal(gemFactor({ ...round, roundPhase: 'results' }, 1000), 1);
// Only gems lying in the field double; gems knocked out of someone are worth exactly what they were
state.gems.clear(); state.roundStartedAt = state.time; me.spawnProtected = false; me.resetGems(0, 4200, 4200); me.placeAt(1000, 1000);
state.addGem(1010, 1010); const value = [...state.gems.values()][0]?.value ?? 0;
collectGems(state, me, now + 60_000); assert.equal(me.gems, value * 2);
sprayGems(state, 1010, 1010, 6, now, 'bot'); state.gems.forEach(gem => gem.moveTo(me.x + 5, me.y + 5));
collectGems(state, me, now + 1500); assert.equal(me.gems, value * 2 + 6);
console.log('Round twists: rotation, one feature a round, awards, double gems and spill conservation passed.');
