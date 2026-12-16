import type { MultiplayerMode } from '../modes/MultiplayerMode'
import { GEMS, SHIFT } from '../../server/constants/gameConstants'
import { launchDuration, launchPosition } from '../../server/game/turbine'
import { ANDROID_FIREFOX_RENDERING } from './browserRendering'
import { drawGem, drawLaunchPuff, gemColor, traceGemFace } from './world'
import { SMOOTHING, SNAP_DISTANCE } from './shared'
import type { SyncedGameState, SyncedGem } from '../types/synced'

export class GemRenderer {
    private drawnGems = new Map<string, { x: number; y: number }>()
    private fallingSince = new Map<string, number>()

    clear(): void {
        this.drawnGems.clear()
        this.fallingSince.clear()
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
        const present = new Set<string>()
        const localId = mode.multiplayerManager?.localSessionId
        const clock = mode.worldNow(state, timestamp)
        const gemsByColor = ANDROID_FIREFOX_RENDERING
            ? new Map<string, { x: number; y: number; radius: number }[]>()
            : null
        state.gems?.forEach((gem: SyncedGem, id: string) => {
            present.add(id)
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
            if (drawn.x < left || drawn.x > right || drawn.y < top || drawn.y > bottom) return
            if (gem.expiring && Math.floor(timestamp / 120) % 2) return // blinking before it vanishes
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
                drawGem(ctx, drawn.x, drawn.y - (1 - fall) * 90, radius, gemColor(id))
                return
            }
            this.fallingSince.delete(id)
            if (gem.locked && gem.owner === localId) {
                // Your own spilled gem: faded until you can grab it back
                ctx.globalAlpha = 0.35
                drawGem(ctx, drawn.x, drawn.y, radius, gemColor(id))
                ctx.globalAlpha = 1
                return
            }
            const color = gemColor(id)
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
            if (!present.has(id)) {
                this.drawnGems.delete(id)
                this.fallingSince.delete(id)
            }
        }
    }
}
