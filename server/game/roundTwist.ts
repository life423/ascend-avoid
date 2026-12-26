import { ROUND_TWISTS } from '../constants/world.js';

interface RoundView { roundTwist: string; roundPhase: string; roundStartedAt: number; roundEndsAt: number }

/** What a gem lying in the field is worth at world time `time`, times its value: shared by the server and the round clock. */
export function gemFactor(round: RoundView, time: number): number {
  if (!round.roundTwist || round.roundPhase !== 'playing') return 1;
  return round.roundTwist === 'gems' || round.roundEndsAt - time <= ROUND_TWISTS.FINAL_MS || time - round.roundStartedAt < ROUND_TWISTS.FAST_START_MS ? 2 : 1;
}

/** Everybody's top speed this round, times the usual. */
export function roundPace(twist: string): number {
  return twist === 'zoom' ? ROUND_TWISTS.ZOOM_SPEED : 1;
}
