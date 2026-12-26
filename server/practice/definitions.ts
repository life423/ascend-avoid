/** Scenario identifiers and geometry only; instructional copy belongs to the client. */
export const PRACTICE_LESSONS = ['basics', 'combat', 'defense', 'blackhole', 'weapon', 'asteroid'] as const;
export type PracticeLesson = typeof PRACTICE_LESSONS[number];
export const PRACTICE_STAGES: Record<PracticeLesson, readonly string[]> = {
  basics: ['bonk', 'grow', 'snatch', 'capture'],
  combat: ['shatter', 'lead', 'wound', 'finish'],
  weapon: ['collect', 'place', 'effect'],
  blackhole: ['capture', 'shoot'],
  defense: ['rear-cover', 'injured-escape'],
  asteroid: ['hook', 'tow', 'strike'],
};
/**
 * The guided tutorial covers only the core loop: hit a giant, grow, capture, shoot, escape. The other
 * lessons stay one tap away in the lesson list for when a player meets those systems in the arena.
 */
export const CORE_LESSONS: readonly PracticeLesson[] = ['basics', 'combat', 'defense'];
export function nextCoreLesson(lesson: string): PracticeLesson | undefined {
  const index = CORE_LESSONS.findIndex(id => id === lesson);
  return index < 0 ? undefined : CORE_LESSONS[index + 1];
}
export function isPracticeLesson(value: unknown): value is PracticeLesson {
  return typeof value === 'string' && PRACTICE_LESSONS.some(id => id === value);
}
export const PRACTICE_ARENA = { width: 1600, height: 2000, x: 560, y: 800, idleMs: 10 * 60_000, finishedMs: 60_000 } as const;
/** The first thing anyone does: one tap spits a loaded critter at a giant dead ahead, and its gems fly out. */
export const CRITTER_LESSON = { critterGap: 85, critterKind: 5, giantGems: 420, giantX: 250, growBy: 20, rewardMs: 1100, nudgeMs: 7000 } as const;
export const COMBAT_LESSON = { targetX: 240, targetY: -80, closeEnough: 220 } as const;
// A predictable crossing, with room for a second pass during an ordinary capture.
export const MOVING_SHOT = { halfSpan: 170, distance: 320, pace: .42, retryPace: .28 } as const;
export const BLACK_HOLE_LESSON = { x: 1080, y: PRACTICE_ARENA.y, height: 2000, rewardMs: 2400 } as const;
export const DEFENSE_LESSON = { width: 4200, height: 4200, learnerX: 900, injuredGap: 600, pursuitMs: 250 } as const;

export const ASTEROID_LESSON = { width: 4200, height: 4200, gems: 33_000, x: 900, y: 1000, relicX: 1800, relicY: 1000, relayX: 2600, relayY: 2500, targetX: 1300, targetY: 2700, targetGems: 10_000 } as const;
