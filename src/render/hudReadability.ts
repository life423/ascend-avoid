export interface HudRect { x: number; y: number; width: number; height: number }
export interface HudFocus { x: number; y: number; radius: number }

/** Screen-space face and the first stretch of active airflow, never the whole giant body. */
export function hudFocus(x: number, y: number, width: number, facing: number, scale: number, inhaling: boolean, pixel: number): HudFocus[] {
    const dx = Math.cos(facing), dy = Math.sin(facing), size = width * scale
    const points = [{ x: x + dx * size * .21, y: y + dy * size * .21, radius: size * .28 + 6 * pixel }]
    if (inhaling) {
        const reach = Math.min(width * .35, 160) * scale
        for (const t of [.5, 1]) points.push({ x: x + dx * (size * .3 + reach * t), y: y + dy * (size * .3 + reach * t), radius: Math.min(size * .1, 32 * scale) + 6 * pixel })
    }
    return points
}

/** Continuous coverage avoids a binary on/off edge when the camera or face turns slightly. */
export function hudObstruction(rect: HudRect, focus: HudFocus[], pixel: number): number {
    return focus.reduce((coverage, point) => {
        const dx = Math.max(rect.x - point.x, 0, point.x - rect.x - rect.width)
        const dy = Math.max(rect.y - point.y, 0, point.y - rect.y - rect.height)
        const edge = 12 * pixel
        return Math.max(coverage, Math.max(0, Math.min(1, (point.radius + edge - Math.hypot(dx, dy)) / (Math.min(point.radius, 28 * pixel) + edge))))
    }, 0)
}

/**
 * How solid a panel's own text stays at this glass alpha. A giant's face shows around the letters, so
 * they stay fully opaque; a creature small enough to hide behind the panel gets the whole panel faded.
 */
export function hudTextAlpha(glass: number, bodyPixels: number, pixel: number): number {
    const small = Math.max(0, Math.min(1, (150 * pixel - bodyPixels) / (60 * pixel)))
    return 1 - small * (1 - glass) * .9
}

/**
 * Where a line about your creature can go: under it, over it, then clear of everything at the top or
 * bottom of the screen. Leave `below` out when there's no room under it.
 */
export function textSpots(x: number, below: number | null, above: number, height: number, screenHeight: number, obstacles: HudRect[]): { x: number; y: number }[] {
    const upper = obstacles.filter(o => o.y + o.height < screenHeight / 2), lower = obstacles.filter(o => o.y >= screenHeight / 2)
    const spots = [...(below === null ? [] : [{ x, y: below }]), { x, y: above }]
    if (below !== null && upper.length) spots.push({ x, y: Math.max(below, Math.max(...upper.map(o => o.y + o.height)) + height * .75) })
    if (lower.length) spots.push({ x, y: Math.min(above, Math.min(...lower.map(o => o.y)) - height * .75) })
    return spots.filter(spot => spot.y > height / 2)
}

/** A line of text on the first spot that clears every obstacle, kept inside the screen; else the last spot. */
export function clearTextSpot(spots: { x: number; y: number }[], width: number, height: number, screenWidth: number, margin: number, obstacles: HudRect[]): { x: number; y: number } {
    const half = Math.min(width / 2, screenWidth / 2 - margin)
    const kept = spots.map(spot => ({ x: Math.max(margin + half, Math.min(screenWidth - margin - half, spot.x)), y: spot.y }))
    return kept.find(spot => obstacles.every(o => spot.x + half <= o.x || spot.x - half >= o.x + o.width ||
        spot.y + height / 2 <= o.y || spot.y - height / 2 >= o.y + o.height)) ?? kept[kept.length - 1]
}

/** Fade the glass and rim; see hudTextAlpha for the glyphs. No HUD moves, including reduced motion. */
export class HudBackingFade {
    alpha = 1
    private target = 1
    private clearAfter = 0
    private at: number | null = null
    update(coverage: number, now: number): number {
        const elapsed = this.at === null ? 16 : Math.max(0, Math.min(100, now - this.at))
        this.at = now
        if (coverage > .01) {
            this.target = 1 - .78 * Math.min(1, coverage)
            this.clearAfter = now + 180
        } else if (now >= this.clearAfter) this.target = 1
        const duration = this.target < this.alpha ? 140 : 300
        this.alpha += (this.target - this.alpha) * (1 - Math.exp(-elapsed / duration))
        return this.alpha
    }
}

/** Biggest creatures go down first and you go on top, so a giant never hides anyone smaller, least of all you. */
export function paintOrder<T extends { width: number }>(players: { forEach(each: (player: T, id: string) => void): void }, localId: string | null | undefined): [string, T][] {
    const order: [string, T][] = []
    players.forEach((player, id) => { order.push([id, player]) })
    return order.sort((a, b) => Number(a[0] === localId) - Number(b[0] === localId) || b[1].width - a[1].width)
}
