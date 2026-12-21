export interface PickupEvent { amount: number; at: number }
export interface PickupLabel { amount: number; alpha: number; offsetY: number; fontSize: number; scale: number }

/** Gains (or losses) this close together count as one streak: the counter keeps climbing instead of restarting */
export const STREAK_GAP_MS = 600
/** How long the counter swells after each new gem lands */
export const POP_MS = 140

/**
 * Two quiet counters replace overlapping individual +1s; values still sum the actual live awards.
 * Each counter is a streak: it runs on while events keep arriving within STREAK_GAP_MS, pops a
 * little on every new one, grows slightly as the streak gets longer, and fades `duration` after
 * the last one.
 */
export function pickupLabels(events: PickupEvent[], now: number, duration: number, pixel: number, isLeader: boolean, reducedMotion: boolean): PickupLabel[] {
    const baseSize = Math.max(18, 12 * pixel)
    const lanes = [streakOf(events, now, duration, 1), streakOf(events, now, duration, -1)]
    const latest = Math.max(...lanes.map(lane => lane?.last ?? -Infinity))
    const lift = reducedMotion ? 0 : (now - latest) / duration * 24 * pixel
    return lanes.flatMap((lane, index) => {
        if (!lane) return []
        const t = (now - lane.last) / duration
        const age = now - lane.last
        const pop = reducedMotion || age >= POP_MS ? 0 : 0.3 * (1 - age / POP_MS)
        const grow = Math.min(0.3, (lane.count - 1) * 0.03)
        const fontSize = baseSize * (1 + grow)
        return [{ amount: lane.amount, alpha: 1 - t, fontSize, scale: 1 + pop,
            offsetY: (isLeader ? 64 : 22) + 8 * pixel + index * (baseSize * 1.3 + 4 * pixel) + lift }]
    })
}

/** The streak of one sign still on screen: the run of events ending at the newest one that has landed */
function streakOf(events: PickupEvent[], now: number, duration: number, sign: 1 | -1): { amount: number; count: number; last: number } | null {
    const landed = events
        .filter(event => Number.isFinite(event.amount) && Math.sign(event.amount) === sign && event.at <= now)
        .sort((a, b) => b.at - a.at)
    if (landed.length === 0 || now - landed[0].at >= duration) return null
    let amount = 0, count = 0, previous = landed[0].at
    for (const event of landed) {
        if (previous - event.at > STREAK_GAP_MS) break
        amount += event.amount; count++; previous = event.at
    }
    return { amount, count, last: landed[0].at }
}

/** Events worth keeping: anything still part of a streak that is on screen (or not landed yet) */
export function livePickups(events: PickupEvent[], now: number, duration: number, cap = 300): PickupEvent[] {
    const lastBySign = new Map<number, number>()
    for (const event of events) if (event.at <= now) lastBySign.set(Math.sign(event.amount), Math.max(lastBySign.get(Math.sign(event.amount)) ?? -Infinity, event.at))
    const kept = events.filter(event => {
        if (event.at > now) return true
        const last = lastBySign.get(Math.sign(event.amount)) ?? -Infinity
        return now - last < duration
    })
    if (kept.length <= cap) return kept
    // Over the cap: fold the oldest events into the oldest one kept of the same sign, so a long
    // streak's total stays exact (only its pop timing for those old gems is lost, and they're long past)
    const dropped = kept.slice(0, kept.length - cap), rest = kept.slice(kept.length - cap).map(event => ({ ...event }))
    for (const sign of [1, -1]) {
        const amount = dropped.reduce((sum, event) => Math.sign(event.amount) === sign ? sum + event.amount : sum, 0)
        if (amount === 0) continue
        const oldest = rest.find(event => Math.sign(event.amount) === sign)
        if (oldest) oldest.amount += amount
        else rest.unshift({ amount, at: Math.max(...dropped.filter(event => Math.sign(event.amount) === sign).map(event => event.at)) })
    }
    return rest
}

/** Streak sizes that earn a little extra flourish (a chime and a ring) */
export const STREAK_MILESTONES = [10, 25, 50, 100, 250, 500]

/** Running total of one streak of your own pickups; reports a milestone the moment it's crossed */
export class GemStreak {
    total = 0
    private lastAt = -Infinity
    add(amount: number, now: number): number | null {
        if (amount <= 0) return null
        if (now - this.lastAt > STREAK_GAP_MS) this.total = 0
        this.lastAt = now
        const before = this.total
        this.total += amount
        let crossed: number | null = null
        for (const mark of STREAK_MILESTONES) if (before < mark && this.total >= mark) crossed = mark
        return crossed
    }
    reset(): void { this.total = 0; this.lastAt = -Infinity }
}
