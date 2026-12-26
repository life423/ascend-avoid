import { LIFE_GOAL as GOAL } from '../../server/constants/gameConstants'
import type { GoalNotice } from '../../server/systems/lifeGoals'

export function goalText(goal: GoalNotice, touch: boolean, loaded: boolean, short: boolean): string {
    if (goal.done) return short ? `Goal done! +${GOAL.REWARD}` : `Goal done! +${GOAL.REWARD} gems`
    switch (goal.kind) {
        case 'gems': return `Collect ${GOAL.COLLECT} gems`
        case 'move': return goal.quick ? 'Start moving' : `Move for ${GOAL.MOVE_MS / 1000}s`
        case 'spit': return touch ? 'Tap SPIT' : 'Tap Space to spit'
        case 'catch':
            if (loaded) return short && touch ? 'SPIT, then catch' : `Tap ${touch ? 'SPIT' : 'Space'}, then catch a critter`
            return short && touch ? 'INHALE a critter' : `Hold ${touch ? 'INHALE' : 'Space'} to catch a critter`
        case 'puff':
            if (loaded) return touch ? 'Tap SPIT, then puff' : 'Tap Space twice to puff'
            return touch ? 'Tap INHALE to puff' : 'Tap Space to puff'
    }
}
