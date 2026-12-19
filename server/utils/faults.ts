/** How many uncaught exceptions in how long mean the process is broken rather than unlucky */
export const FAULT_LIMIT = { COUNT: 5, WINDOW_MS: 60_000 } as const;

/** A readable line for anything that was thrown or rejected */
export function describeFault(reason: unknown): string {
  return reason instanceof Error ? reason.stack || reason.message : String(reason);
}

/** note() records one fault and returns true once FAULT_LIMIT.COUNT have happened within FAULT_LIMIT.WINDOW_MS */
export function faultCounter(limit: { COUNT: number; WINDOW_MS: number } = FAULT_LIMIT): { note(now: number): boolean } {
  let recent: number[] = [];
  return {
    note(now: number): boolean {
      recent = [...recent.filter(at => now - at < limit.WINDOW_MS), now];
      return recent.length >= limit.COUNT;
    },
  };
}
