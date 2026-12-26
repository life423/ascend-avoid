import type { GameState } from '../schema/GameState.js';
import type { PlayerSchema } from '../schema/PlayerSchema.js';
import { GEMS, INHALE, PLAYER_STATE, RUSH, STRUGGLE } from '../constants/gameConstants.js';
import { sprayGems } from './gems.js';
import { free } from './inhale.js';

/** How many presses get you out: more the bigger the mouth is next to you. */
export function tapsToEscape(captureRatio: number): number {
  const share = (captureRatio - INHALE.EAT_RATIO) / (STRUGGLE.RATIO_MAX - INHALE.EAT_RATIO);
  return Math.round(STRUGGLE.TAPS_MIN + (STRUGGLE.TAPS_MAX - STRUGGLE.TAPS_MIN) * Math.max(0, Math.min(1, share)));
}

/** Gems a captor coughs up when its captive breaks free, never taking it below the knockout line. */
export function escapeSpill(captorGems: number): number {
  const spare = Math.floor(captorGems) - GEMS.SURVIVE_AT;
  if (spare <= 0) return 0;
  return Math.min(spare, STRUGGLE.SPILL_MAX, Math.max(STRUGGLE.SPILL_MIN, Math.ceil(captorGems * STRUGGLE.SPILL_SHARE)));
}

/** One press by a captive, person or bot. Returns true when it was the one that broke free. */
export function wriggle(state: GameState, captive: PlayerSchema, now: number): boolean {
  const captor = state.players.get(captive.capturedBy);
  if (!captor || captor.gulping !== captive.sessionId || captive.state !== PLAYER_STATE.ALIVE) return false;
  const effort = Math.max(0, Math.min(1, (now - captive.struggledAt) / STRUGGLE.TAP_GAP_MS));
  captive.struggledAt = now;
  captive.struggle = Math.min(1, captive.struggle + effort / tapsToEscape(captive.captureRatio));
  if (captive.struggle < 1 - 1e-6) return false;

  captor.gulping = ''; captor.captureNeedsRelease = false;
  // Out of the back, away from the mouth that held it
  free(state, captive, -Math.cos(captor.facing), -Math.sin(captor.facing), now, STRUGGLE.POP_PUSH);
  const x = captor.x + captor.width / 2, y = captor.y + captor.height / 2;
  const spill = captor.spawnProtected ? 0 : escapeSpill(captor.gems);
  if (spill > 0) {
    captor.setGems(captor.gems - spill, state.worldWidth, state.worldHeight);
    sprayGems(state, x, y, spill, now, captor.sessionId);
  }
  captive.roundEscapes++;
  captive.rush(now, RUSH.ESCAPE_MS);
  captor.stun(now, STRUGGLE.CAPTOR_DAZE_MS);
  state.onEvent?.('breakout', { id: captive.sessionId, name: captive.name, captorId: captor.sessionId, captor: captor.name, gems: spill, x, y, size: captor.width });
  return true;
}
