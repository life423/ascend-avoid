import { LIFE_GOAL as GOAL } from '../../server/constants/gameConstants'
import type { GoalNotice } from '../../server/systems/lifeGoals'
import type { SyncedPlayer } from '../types/synced'

export function goalText(goal: GoalNotice, touch: boolean): string {
    if (goal.done) return `Goal done! +${GOAL.REWARD} gems`
    switch (goal.kind) {
        case 'gems': return `Collect ${GOAL.COLLECT} gems`
        case 'catch': return `Hold ${touch ? 'INHALE' : 'Space'} to catch a critter`
        case 'bigger': return 'Hit someone bigger'
        case 'hits': return 'Land two hits'
        case 'escape': return 'Wriggle free once'
    }
}

// Count only time the gold line can be seen. Each notice belongs to one life.
const timers = new WeakMap<GoalNotice, { shown: number; since: number | null }>()

export function showCompletion(goal: GoalNotice, me: SyncedPlayer, clear: boolean, now: number): boolean {
    let timer = timers.get(goal)
    if (!timer) {
        timer = { shown: 0, since: null }
        timers.set(goal, timer)
    }
    if (me.state !== 'alive') timer.shown = GOAL.DONE_MS
    if (timer.since !== null) timer.shown += Math.max(0, now - timer.since)
    const visible = clear && timer.shown < GOAL.DONE_MS && !me.capturedBy && !me.flying && !me.sliding &&
        !me.stunned && !me.recovering && !me.puffVx && !me.puffVy && !me.gustVx && !me.gustVy
    timer.since = visible ? now : null
    return visible
}
