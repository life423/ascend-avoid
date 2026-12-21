/**
 * Display-only juice for gem pickups: the gem the server just removed is drawn being slurped into
 * whoever grabbed it, then a small sparkle pops at their mouth. Nothing here changes what anyone
 * collects; it only animates gems that already left the synced state.
 *
 * Cheap on low-end Android WebView: no gradients, no shadowBlur, a handful of paths per effect
 * and hard caps on how many run at once. Colours come from the gem itself (plus white), so this
 * keeps working if the gem art changes.
 */

/** How long a picked-up gem takes to reach its collector's centre */
export const SLURP_MS = 150
/** How long the sparkle at the collector lasts */
export const SPARKLE_MS = 220
/** A gem that vanishes this far past a body's edge was not picked up by it (expired, round reset...) */
export const SLURP_REACH = 46
/** Caps, so a giant hoovering a field can't flood the frame */
export const MAX_SLURPS = 24
export const MAX_SPARKLES = 16
/** More gems than this vanishing in one frame is a reset or a room change, not pickups */
export const MASS_VANISH = 40

export interface GemSlurp { x: number; y: number; radius: number; color: string; target: string; at: number }
export interface GemSparkle { target: string; at: number; local: boolean; milestone?: boolean }
/** How long a streak milestone's ring lasts */
export const MILESTONE_MS = 480

export interface Body { id: string; x: number; y: number; radius: number }

/** Whose body a vanished gem went into: the nearest one it was touching (or close to), if any */
export function collectorOf(gem: { x: number; y: number; radius: number }, bodies: Body[]): string | null {
    let best: string | null = null
    let bestGap = Infinity
    for (const body of bodies) {
        const gap = Math.hypot(gem.x - body.x, gem.y - body.y) - body.radius - gem.radius
        if (gap <= SLURP_REACH && gap < bestGap) { best = body.id; bestGap = gap }
    }
    return best
}

/** Where a slurping gem is drawn, t from 0 (where it was) to 1 (at the collector's centre) */
export function slurpPose(slurp: GemSlurp, to: { x: number; y: number }, now: number): { x: number; y: number; radius: number; t: number } | null {
    const t = (now - slurp.at) / SLURP_MS
    if (t < 0 || t >= 1) return null
    // Ease in: it hangs for a beat, then gets sucked in fast
    const pull = t * t
    return {
        x: slurp.x + (to.x - slurp.x) * pull,
        y: slurp.y + (to.y - slurp.y) * pull,
        radius: slurp.radius * (1 - 0.65 * pull) * (1 + 0.25 * Math.sin(Math.PI * Math.min(1, t * 2.5))),
        t,
    }
}

export function pushCapped<T>(list: T[], item: T, cap: number): void {
    list.push(item)
    if (list.length > cap) list.splice(0, list.length - cap)
}

/**
 * The sparkle where gems land: four short rays and a thin ring that spring out and fade.
 * Your own pickups are a bit bigger than other creatures'.
 */
export function drawSparkle(ctx: CanvasRenderingContext2D, x: number, y: number, bodyRadius: number, t: number, local: boolean, reducedMotion: boolean): void {
    if (t < 0 || t >= 1) return
    const fade = 1 - t
    // Rays spring out from just inside the rim, so they read on any size of creature
    const reach = bodyRadius * 0.85 + (reducedMotion ? 8 : 2 + 14 * Math.sqrt(t)) * (local ? 1 : 0.7)
    const ray = (local ? 9 : 6) * (reducedMotion ? 1 : 1 - 0.5 * t)
    ctx.globalAlpha = 0.9 * fade
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = local ? 2.5 : 1.75
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (let i = 0; i < 4; i++) {
        const angle = Math.PI / 4 + (i * Math.PI) / 2
        const cos = Math.cos(angle), sin = Math.sin(angle)
        ctx.moveTo(x + cos * reach, y + sin * reach)
        ctx.lineTo(x + cos * (reach + ray), y + sin * (reach + ray))
    }
    ctx.stroke()
    if (local) {
        ctx.globalAlpha = 0.45 * fade
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(x, y, reach + ray * 0.5, 0, Math.PI * 2)
        ctx.stroke()
    }
    ctx.globalAlpha = 1
}

/** A streak milestone: a bright ring that springs off the creature's rim and follows it as it fades */
export function drawMilestone(ctx: CanvasRenderingContext2D, x: number, y: number, bodyRadius: number, t: number, reducedMotion: boolean): void {
    if (t < 0 || t >= 1) return
    const ease = 1 - (1 - t) ** 3
    const radius = bodyRadius + (reducedMotion ? 14 : 6 + 34 * ease)
    ctx.globalAlpha = 0.85 * (1 - t)
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 3.5 * (1 - 0.6 * t)
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.globalAlpha = 1
}
