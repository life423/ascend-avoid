/** Spotting a wild critter near you, for the one-time "here's how to catch it" notice. Pure, so it's unit-tested. */

/** Units from your body's edge within which a free critter counts as near (about a phone screen's half-width). */
export const CRITTER_SPOT_RANGE = 260

type Body = { x: number; y: number; width: number; height: number }
type Critter = { x: number; y: number; heldBy?: string; flying?: boolean }

/** Whether any free critter (not held, not flying, not parked off the map) is within range of your body. */
export function critterNear(critters: Iterable<Critter> | undefined, me: Body, range: number): boolean {
    if (!critters) return false
    const cx = me.x + me.width / 2, cy = me.y + me.height / 2
    for (const c of critters) {
        if (c.heldBy || c.flying || c.x < 0 || c.y < 0) continue
        if (Math.hypot(c.x - cx, c.y - cy) - me.width / 2 <= range) return true
    }
    return false
}
