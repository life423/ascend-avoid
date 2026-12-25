import { GOLD } from './style'
import type { MultiplayerMode } from '../modes/MultiplayerMode'
import { GEMS, SHIFT } from '../../server/constants/gameConstants'
import { launchDuration, launchPosition } from '../../server/game/turbine'
import { ANDROID_FIREFOX_RENDERING } from './browserRendering'
import { drawGem, drawLaunchPuff, traceGemFace } from './world'
import { SMOOTHING, SNAP_DISTANCE } from './shared'
import type { SyncedGameState, SyncedGem, SyncedPlayer } from '../types/synced'
import { collectorOf, drawMilestone, drawSparkle, MILESTONE_MS, MASS_VANISH, MAX_SLURPS, MAX_SPARKLES, pushCapped, slurpPose, SPARKLE_MS, type Body, type GemSlurp, type GemSparkle } from './gemCollect'

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
/** One sparkle per creature per this long, so a fast drain twinkles instead of strobing */
const SPARKLE_GAP_MS = 90

export class GemRenderer {
    private drawnGems = new Map<string, { x: number; y: number }>()
    private fallingSince = new Map<string, number>()
    /** Last frame's look of each gem that could be picked up, to animate it into whoever took it */
    private lastLook = new Map<string, { x: number; y: number; radius: number; color: string }>()
    private slurps: GemSlurp[] = []
    private sparkles: GemSparkle[] = []

    clear(): void {
        this.drawnGems.clear()
        this.fallingSince.clear()
        this.lastLook.clear()
        this.slurps = []
        this.sparkles = []
    }

    draw(
        mode: MultiplayerMode,
        ctx: CanvasRenderingContext2D,
        state: SyncedGameState,
        left: number,
        right: number,
        top: number,
        bottom: number,
        timestamp: number
    ): void {
        const localId = mode.multiplayerManager?.localSessionId
        const clock = mode.worldNow(state, timestamp)
        const gemsByColor = ANDROID_FIREFOX_RENDERING
            ? new Map<string, { x: number; y: number; radius: number }[]>()
            : null
        state.gems?.forEach((gem: SyncedGem, id: string) => {
            let drawn = this.drawnGems.get(id)
            const flying = gem.launchAt > 0 ? clock - gem.launchAt : -1
            if (flying >= 0 && flying < launchDuration(gem.launchSpeed) * 1000) {
                // Fired out of a turbine: exactly on its path (the same for everyone), with a short trail and a puff as it leaves
                const at = (ms: number) => launchPosition(gem.launchX, gem.launchY, gem.launchAngle, gem.launchSpeed, Math.max(0, ms) / 1000, state.worldWidth, state.worldHeight)
                const here = at(flying)
                drawn = { x: here.x, y: here.y }
                this.drawnGems.set(id, drawn)
                if (flying < 260) drawLaunchPuff(ctx, gem.launchX, gem.launchY, gem.launchAngle, flying / 260)
                for (let back = 2; back >= 1; back--) {
                    const ghost = at(flying - back * 35)
                    ctx.globalAlpha = 0.25 / back
                    drawGem(ctx, ghost.x, ghost.y, GEMS.RADIUS * (1 - back * 0.15))
                }
                ctx.globalAlpha = 1
            } else if (!drawn || Math.hypot(gem.x - drawn.x, gem.y - drawn.y) > SNAP_DISTANCE) {
                drawn = { x: gem.x, y: gem.y }
                this.drawnGems.set(id, drawn)
            } else {
                drawn.x += (gem.x - drawn.x) * SMOOTHING
                drawn.y += (gem.y - drawn.y) * SMOOTHING
            }
            if (drawn.x < left || drawn.x > right || drawn.y < top || drawn.y > bottom) { this.lastLook.delete(id); return }
            // Blinking before it vanishes: an expired gem fades out, it isn't slurped
            if (gem.expiring) { this.lastLook.delete(id); if (Math.floor(timestamp / 120) % 2) return }
            const phase = Number(id.slice(1)) || 0
            const radius = (GEMS.RADIUS + Math.min(6, (gem.value - 1) * 1.2)) * (1 + 0.08 * Math.sin(timestamp / 180 + phase))
            if (gem.falling) {
                // Still dropping: a shadow that grows as it comes down
                const since = this.fallingSince.get(id) ?? timestamp
                this.fallingSince.set(id, since)
                const fall = Math.min(1, (timestamp - since) / SHIFT.DROP_MS)
                ctx.fillStyle = `rgba(0, 0, 0, ${0.15 + 0.3 * fall})`
                ctx.beginPath()
                ctx.ellipse(drawn.x, drawn.y + radius * 0.6, radius * (0.4 + 0.8 * fall), radius * (0.2 + 0.35 * fall), 0, 0, Math.PI * 2)
                ctx.fill()
                drawGem(ctx, drawn.x, drawn.y - (1 - fall) * 90, radius, GOLD)
                return
            }
            this.fallingSince.delete(id)
            if (gem.locked && gem.owner === localId) {
                // Your own spilled gem: faded until you can grab it back
                ctx.globalAlpha = 0.35
                drawGem(ctx, drawn.x, drawn.y, radius, GOLD)
                ctx.globalAlpha = 1
                return
            }
            const color = GOLD
            if (!gem.expiring) {
                const look = this.lastLook.get(id)
                if (look) {
                    look.x = drawn.x
                    look.y = drawn.y
                    look.radius = radius
                } else this.lastLook.set(id, { x: drawn.x, y: drawn.y, radius, color })
            }
            if (gemsByColor) {
                let gems = gemsByColor.get(color)
                if (!gems) {
                    gems = []
                    gemsByColor.set(color, gems)
                }
                gems.push({ x: drawn.x, y: drawn.y, radius })
            } else {
                drawGem(ctx, drawn.x, drawn.y, radius, color)
            }
        })
        if (gemsByColor?.size) {
            // One opaque fill per color for ordinary gems. Preserve the full art for special states.
            ctx.save()
            for (const [color, gems] of gemsByColor) {
                ctx.beginPath()
                for (const { x, y, radius } of gems) traceGemFace(ctx, x, y, radius)
                ctx.fillStyle = color
                ctx.fill()
            }
            ctx.restore()
        }
        for (const id of this.drawnGems.keys()) {
            if (!state.gems?.has(id)) {
                this.drawnGems.delete(id)
                this.fallingSince.delete(id)
            }
        }
        this.startSlurps(mode, state, timestamp)
        this.drawSlurps(mode, ctx, state, timestamp)
    }

    /** Gems that were on screen last frame and are gone now went into someone: animate that */
    private startSlurps(mode: MultiplayerMode, state: SyncedGameState, timestamp: number): void {
        const gone: { x: number; y: number; radius: number; color: string }[] = []
        for (const [id, look] of this.lastLook) {
            if (state.gems?.has(id)) continue
            this.lastLook.delete(id)
            gone.push(look)
        }
        if (gone.length === 0 || gone.length > MASS_VANISH) return
        const bodies: Body[] = []
        state.players.forEach((player: SyncedPlayer, id: string) => {
            if (player.state !== 'alive' || player.capturedBy) return
            const at = mode.centerOf(id, player)
            bodies.push({ id, x: at.x, y: at.y, radius: player.width / 2 })
        })
        if (bodies.length === 0) return
        for (const look of gone) {
            const target = collectorOf(look, bodies)
            if (target) pushCapped(this.slurps, { ...look, target, at: timestamp }, MAX_SLURPS)
        }
    }

    /** Slurping gems head for their collector's centre (drawn under bodies, so they vanish into the mouth) */
    private drawSlurps(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, state: SyncedGameState, timestamp: number): void {
        if (this.slurps.length === 0) return
        const localId = mode.multiplayerManager?.localSessionId
        const still: GemSlurp[] = []
        for (const slurp of this.slurps) {
            const player = state.players.get(slurp.target)
            if (!player) continue
            const to = mode.centerOf(slurp.target, player)
            const pose = reducedMotion.matches ? null : slurpPose(slurp, to, timestamp)
            if (pose) {
                still.push(slurp)
                drawGem(ctx, pose.x, pose.y, pose.radius, slurp.color)
                continue
            }
            // Arrived (or no motion wanted): a sparkle at the collector, at most one per creature per beat
            let lastAt = -Infinity
            for (const sparkle of this.sparkles) if (sparkle.target === slurp.target && !sparkle.milestone) lastAt = Math.max(lastAt, sparkle.at)
            if (timestamp - lastAt >= SPARKLE_GAP_MS) {
                pushCapped(this.sparkles, { target: slurp.target, at: timestamp, local: slurp.target === localId }, MAX_SPARKLES)
            }
        }
        this.slurps = still
    }

    /** A ring for a long pickup streak, following the creature that earned it */
    celebrate(target: string, timestamp: number): void {
        pushCapped(this.sparkles, { target, at: timestamp, local: true, milestone: true }, MAX_SPARKLES)
    }

    /** The pickup sparkles, drawn above bodies (see drawArena) */
    drawSparkles(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, state: SyncedGameState, timestamp: number): void {
        if (this.sparkles.length === 0) return
        this.sparkles = this.sparkles.filter(sparkle => timestamp - sparkle.at < (sparkle.milestone ? MILESTONE_MS : SPARKLE_MS))
        ctx.save()
        for (const sparkle of this.sparkles) {
            const player = state.players.get(sparkle.target)
            if (!player || player.state !== 'alive') continue
            const at = mode.centerOf(sparkle.target, player)
            if (sparkle.milestone) drawMilestone(ctx, at.x, at.y, player.width / 2, (timestamp - sparkle.at) / MILESTONE_MS, reducedMotion.matches)
            else drawSparkle(ctx, at.x, at.y, player.width / 2, (timestamp - sparkle.at) / SPARKLE_MS, sparkle.local, reducedMotion.matches)
        }
        ctx.restore()
    }
}
