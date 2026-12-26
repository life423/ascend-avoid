import { CRITTERS, ROUND, ROUND_TWISTS } from '../constants/gameConstants.js';
import type { RoundTwist } from '../constants/gameConstants.js';
import type { GameState } from '../schema/GameState.js';
import { setCritterCount } from './critters.js';
import { enableRelic } from './relic.js';
import { resetWeaponsForRound } from './weapons.js';

/** Which twist the round ending at `endsAtWall` plays: it follows the clock, so every arena shares it. */
export function twistFor(endsAtWall: number): RoundTwist {
  const slot = Math.round(endsAtWall / ROUND.LENGTH_MS), count = ROUND_TWISTS.ORDER.length;
  return ROUND_TWISTS.ORDER[((slot % count) + count) % count] ?? 'gems';
}

/** Switch featured rounds on (public arenas), starting with the round in progress. */
export function enableTwists(state: GameState, endsAtWall: number): void {
  state.twistsOn = true;
  state.loadedLandings = true;
  state.comebacks = true;
  applyTwist(state, twistFor(endsAtWall), 0);
}

/** Lay out the arena for a twist; its extras arrive `delayMs` from now (after the results pause). */
export function applyTwist(state: GameState, twist: RoundTwist, delayMs: number): void {
  state.roundTwist = twist;
  resetWeaponsForRound(state, delayMs);
  state.weaponsOn = twist === 'weapons';
  if (twist === 'comet') {
    enableRelic(state);
    state.relic.availableAt += delayMs;
  } else state.relic.phase = 'disabled';
  setCritterCount(state, twist === 'critters' ? ROUND_TWISTS.CRITTERS : CRITTERS.COUNT);
}
