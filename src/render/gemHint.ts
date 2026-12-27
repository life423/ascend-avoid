import type { View } from './shared'
import { clearTextSpot, textSpots, type HudRect } from './hudReadability'
import { canCatch } from '../../server/game/cannon'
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
        const held = Math.max(0, Math.min(GEM_HINT_GOAL, Math.floor(Number(me.gems) || 0)))
        drawHint(ctx, canvas, view, me, at, this.target, `Collect gems to grow · ${held}/${GEM_HINT_GOAL}`, u, timestamp, alpha, obstacles)
    }
}

const CRITTER_KEY = 'ascend.critterHint.v1'
/** How far off (world units) a critter is still worth pointing at */
const CRITTER_SIGHT = 420

/**
 * The next first-life hint: point at a wild critter near you, then, while you hold it, at someone
 * bigger to spit it at. It retires for good on this device once a critter of yours hits somebody.
 * Display only, like GemHint: critters are the same for everyone.
 */
export class CritterHint {
    private done: boolean

    constructor(storage: Pick<Storage, 'getItem'> | null = safeStorage()) {
        let stored: string | null = null
        try { stored = storage?.getItem(CRITTER_KEY) ?? null } catch { /* optional storage */ }
        this.done = stored === 'done'
    }

    /** Your critter hit someone: you know how it works now. */
    finish(storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
        if (this.done) return
        this.done = true
        try { storage?.setItem(CRITTER_KEY, 'done') } catch { /* optional storage */ }
    }

    /** What to say and point at right now, or null when there's no critter around (or nothing left to teach). */
    pick(state: Pick<SyncedGameState, 'critters' | 'players'>, me: SyncedPlayer, cx: number, cy: number, sight: number, touch: boolean): { text: string; target: { x: number; y: number } | null } | null {
        if (this.done || me.mouth && me.mouth !== 'critter') return null
        let target: { x: number; y: number } | null = null, nearest = Infinity
        if (me.mouth === 'critter') {
            state.players.forEach(other => {
                if (other.state !== 'alive' || other.capturedBy || other.flying || other === me) return
                const x = other.x + other.width / 2, y = other.y + other.height / 2, d = Math.hypot(x - cx, y - cy)
                // Someone a bit bigger who can lose gems first, then anybody in sight, and giants last
                const rank = d + sight * (other.width >= me.width * 2 ? 2 : other.width > me.width && !other.spawnProtected ? 0 : 1)
                if (d < sight && rank < nearest) { nearest = rank; target = { x, y } }
            })
            return { target, text: !target ? 'Find someone to spit it at' : touch ? 'Face them and tap SPIT!' : 'Face them and tap Space to spit!' }
        }
        for (const critter of state.critters ?? []) {
            if (critter.flying || critter.x < 0 || critter.y < 0) continue
            const d = Math.hypot(critter.x - cx, critter.y - cy)
            if (d < CRITTER_SIGHT && d < nearest) { nearest = d; target = { x: critter.x, y: critter.y } }
        }
        return target ? { target, text: touch ? 'Hold INHALE to catch the critter' : 'Hold Space to catch the critter' } : null
    }
}

const PREY_KEY = 'ascend.preyHint.v1'
/** How far from your edge someone you could swallow is worth pointing at */
const PREY_SIGHT = 450
/** After a quiet spell it looks this far instead */
const PREY_QUIET_SIGHT = 750

/**
 * Once you've outgrown somebody nearby, say so: point at the nearest creature you're wide enough to
 * swallow. After your first few catches on this device it only speaks up when nothing has happened to you for a while,
 * and then looks further. Display only, and the same canCatch rule as the server's.
 */
export class PreyHint {
    static readonly CATCHES = 3
    static readonly QUIET_MS = 8000
    private caught = 0
    private lastAction = 0

    constructor(storage: Pick<Storage, 'getItem'> | null = safeStorage()) {
        try { this.caught = Number(storage?.getItem(PREY_KEY)) || 0 } catch { /* optional storage */ }
    }

    noteCatch(storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
        if (this.caught >= PreyHint.CATCHES) return
        this.caught++
        try { storage?.setItem(PREY_KEY, String(this.caught)) } catch { /* optional storage */ }
    }

    /** Something happened to you: a hit, a catch, a knockout */
    noteAction(now: number): void { this.lastAction = now }

    pick(state: Pick<SyncedGameState, 'players'>, me: SyncedPlayer, cx: number, cy: number, touch: boolean, now: number): { text: string; target: { x: number; y: number } } | null {
        const quiet = now - this.lastAction > PreyHint.QUIET_MS
        if (me.mouth || this.caught >= PreyHint.CATCHES && !quiet) return null
        let found: { text: string; target: { x: number; y: number } } | null = null, nearest = (quiet ? PREY_QUIET_SIGHT : PREY_SIGHT) + me.width / 2
        state.players.forEach(other => {
            if (other === me || other.state !== 'alive' || other.capturedBy || other.flying || other.spawnProtected || !canCatch(me.width, other.width)) return
            const x = other.x + other.width / 2, y = other.y + other.height / 2, d = Math.hypot(x - cx, y - cy)
            if (d < nearest) { nearest = d; found = { target: { x, y }, text: `You can swallow ${other.name || 'them'}! Hold ${touch ? 'INHALE' : 'Space'}` } }
        })
        return found
    }
}

/** A line of text by your creature and a soft pointer toward `target`. */
export function drawHint(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, view: View, me: SyncedPlayer, at: { x: number; y: number },
    target: { x: number; y: number } | null, text: string, u: number, timestamp: number, alpha: number, obstacles: HudRect[]): void {
    const cx = at.x + me.width / 2, cy = at.y + me.height / 2
    const sx = canvas.width / 2 + (cx - view.x) * view.scale
    const sy = canvas.height / 2 + (cy - view.y) * view.scale
    const radius = me.width / 2 * view.scale
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const pulse = still ? 1 : .75 + .25 * Math.sin(timestamp / 260)
    ctx.save()
    const base = ctx.globalAlpha * alpha
    ctx.globalAlpha = base
    if (target) {
        const angle = Math.atan2(target.y - cy, target.x - cx)
        const gap = Math.hypot(target.x - cx, target.y - cy) * view.scale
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

function safeStorage(): Storage | null {
    try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}
