import type { View } from './shared'
import { clearTextSpot, textSpots, type HudRect } from './hudReadability'
import type { SyncedGameState, SyncedPlayer } from '../types/synced'

// Same values as ./style, which needs a browser window; kept here so the hint is testable in Node.
const FONT = 'Montserrat, system-ui, sans-serif'
const GOLD = '#ffd166'

/** Gems a player holds before the hint retires for good on this device */
export const GEM_HINT_GOAL = 10
const STORAGE_KEY = 'ascend.gemHint.v1'
/** How far the pointer looks for gems (world units, about a phone screen's reach) */
const SIGHT = 650
const RETARGET_MS = 300

/**
 * A first-life hint: a short line under your creature and a soft pointer toward the nearest gems,
 * until you hold GEM_HINT_GOAL gems once. It changes nothing in the match: no rule, speed or safety.
 */
export class GemHint {
    private done: boolean
    private target: { x: number; y: number } | null = null
    private targetAt = -Infinity

    constructor(storage: Pick<Storage, 'getItem'> | null = safeStorage()) {
        let stored: string | null = null
        try { stored = storage?.getItem(STORAGE_KEY) ?? null } catch { /* optional storage */ }
        this.done = stored === 'done'
    }

    get active(): boolean { return !this.done }

    /** Retire the hint once the player has held enough gems; remembered on this device. */
    observe(me: SyncedPlayer | undefined, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
        if (this.done || !me || me.state !== 'alive' || (Number(me.gems) || 0) < GEM_HINT_GOAL) return
        this.done = true
        try { storage?.setItem(STORAGE_KEY, 'done') } catch { /* optional storage */ }
    }

    /** The best gem in sight, judged like a player scanning the screen: bigger and closer is better. */
    static pick(state: Pick<SyncedGameState, 'gems'>, cx: number, cy: number): { x: number; y: number } | null {
        let best: { x: number; y: number } | null = null, bestWorth = 0
        state.gems.forEach(gem => {
            const d = Math.hypot(gem.x - cx, gem.y - cy)
            if (d > SIGHT) return
            const worth = (Number(gem.value) || 1) / (d + 60)
            if (worth > bestWorth) { bestWorth = worth; best = { x: gem.x, y: gem.y } }
        })
        return best
    }

    draw(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, view: View, state: SyncedGameState,
        me: SyncedPlayer, at: { x: number; y: number }, u: number, timestamp: number, alpha: number, obstacles: HudRect[] = []): void {
        if (this.done || alpha <= 0) return
        const cx = at.x + me.width / 2, cy = at.y + me.height / 2
        if (timestamp - this.targetAt > RETARGET_MS || !this.target) {
            this.target = GemHint.pick(state, cx, cy)
            this.targetAt = timestamp
        }
        const sx = canvas.width / 2 + (cx - view.x) * view.scale
        const sy = canvas.height / 2 + (cy - view.y) * view.scale
        const radius = me.width / 2 * view.scale
        const still = matchMedia('(prefers-reduced-motion: reduce)').matches
        const pulse = still ? 1 : .75 + .25 * Math.sin(timestamp / 260)
        ctx.save()
        const base = ctx.globalAlpha * alpha
        ctx.globalAlpha = base
        if (this.target) {
            const angle = Math.atan2(this.target.y - cy, this.target.x - cx)
            const gap = Math.hypot(this.target.x - cx, this.target.y - cy) * view.scale
            const reach = radius + (16 + (still ? 0 : 4 * Math.sin(timestamp / 180))) * u
            // Close enough to touch: the gem itself is the cue, so the pointer steps aside.
            if (gap > reach + 14 * u) {
                const px = sx + Math.cos(angle) * reach, py = sy + Math.sin(angle) * reach, size = 9 * u
                ctx.translate(px, py)
                ctx.rotate(angle)
                ctx.beginPath()
                ctx.moveTo(size, 0)
                ctx.lineTo(-size * .7, -size * .8)
                ctx.lineTo(-size * .3, 0)
                ctx.lineTo(-size * .7, size * .8)
                ctx.closePath()
                ctx.fillStyle = GOLD
                ctx.globalAlpha *= pulse
                ctx.shadowColor = 'rgba(0, 0, 0, .55)'
                ctx.shadowBlur = 4 * u
                ctx.fill()
                ctx.setTransform(1, 0, 0, 1, 0, 0)
                ctx.shadowBlur = 0
                ctx.globalAlpha = base
            }
        }
        const held = Math.max(0, Math.min(GEM_HINT_GOAL, Math.floor(Number(me.gems) || 0)))
        const text = `Collect gems to grow · ${held}/${GEM_HINT_GOAL}`
        ctx.font = `700 ${15 * u}px ${FONT}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        // Under you, or above you when there's no room below, never across your own creature
        const below = Math.min(canvas.height * .7, sy + radius + 54 * u)
        const above = sy - radius - 30 * u, line = 20 * u
        const spots = textSpots(sx, below >= sy + radius + 14 * u ? below : null, above, line, canvas.height, obstacles)
        const { x: tx, y: ty } = clearTextSpot(spots, ctx.measureText(text).width + 8 * u, line, canvas.width, 8 * u, obstacles)
        ctx.lineWidth = 4 * u
        ctx.strokeStyle = 'rgba(4, 12, 22, .85)'
        ctx.lineJoin = 'round'
        ctx.strokeText(text, tx, ty)
        ctx.fillStyle = '#fff4c2'
        ctx.fillText(text, tx, ty)
        ctx.restore()
    }
}

function safeStorage(): Storage | null {
    try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}
