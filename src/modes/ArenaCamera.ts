import type { MultiplayerMode } from './MultiplayerMode'
import { MOVING_SHOT } from '../../server/practice/definitions'
import { RELIC, WORLD } from '../../server/constants/gameConstants'
import { CameraRig, InhaleFraming, constrainArenaView, type CameraSubject } from '../../server/game/camera'
import type { View } from '../render/shared'
import type { SyncedGameState, SyncedPlayer } from '../types/synced'

export class ArenaCamera {
    rig = new CameraRig()
    center: { x: number; y: number } | null = null
    private lastRenderAt = 0
    private inhaleFraming = new InhaleFraming()
    private cameraFrom: { x: number; y: number } | null = null
    private cameraVelocity = { x: 0, y: 0 }
    private haulFrameArea = 0
    private haulFrameSize = ''

    resetTracking(): void {
        this.rig = new CameraRig()
        this.cameraFrom = null
        this.cameraVelocity = { x: 0, y: 0 }
    }

    /**
     * Follow your player. Every screen sees the same amount of world (WORLD.VIEW_AREA), shaped
     * to the screen within the aspect limits; a screen outside them sees less, never more.
     */
    update(mode: MultiplayerMode, canvas: HTMLCanvasElement, canvasBox: DOMRect, state: SyncedGameState, me: SyncedPlayer | undefined, timestamp: number): View {
        const aspect = Math.min(WORLD.MAX_VIEW_ASPECT, Math.max(WORLD.MIN_VIEW_ASPECT, canvas.width / canvas.height))
        // The soft-follow rig (game/camera): it leads your movement a little (and your facing, more while
        // inhaling), follows on a spring, and zooms by how big you should look and the threat horizon
        const dt = this.lastRenderAt ? (timestamp - this.lastRenderAt) / 1000 : 0
        let subject: CameraSubject | null = null
        if (me && me.state === 'alive') {
            const position = mode.predicted ?? me
            const middleX = position.x + me.width / 2
            const middleY = position.y + me.height / 2
            if (this.cameraFrom && dt > 0) {
                const blend = 1 - Math.exp(-10 * Math.min(0.1, dt))
                this.cameraVelocity.x += ((middleX - this.cameraFrom.x) / dt - this.cameraVelocity.x) * blend
                this.cameraVelocity.y += ((middleY - this.cameraFrom.y) / dt - this.cameraVelocity.y) * blend
            }
            this.cameraFrom = { x: middleX, y: middleY }
            subject = { x: middleX, y: middleY, vx: this.cameraVelocity.x, vy: this.cameraVelocity.y, width: me.width, facing: mode.localFacing, inhaling: Boolean(me.inhaling) }
        }
        this.rig.update(subject, dt)
        const short = this.rig.short || 600
        let scale = Math.max(canvas.width / (canvas.width >= canvas.height ? short * aspect : short), canvas.height / (canvas.width >= canvas.height ? short : short / aspect))
        this.center = this.rig.short ? { x: this.rig.x, y: this.rig.y } : (this.center ?? { x: state.worldWidth / 2, y: state.worldHeight / 2 })
        let framing = this.center
        if (me && mode.isPractice && state.practice?.lesson === 'asteroid' && ['hook', 'tow'].includes(state.practice.stage)) {
            // The carrier and real cargo take priority; the cargo's cyan arrow points to a distant relay.
            const position = mode.predicted ?? me, radius = me.width / 2 + 20, cargo = state.relic, cargoRadius = RELIC.RADIUS + 20
            const left = Math.min(position.x + me.width / 2 - radius, cargo.x - cargoRadius)
            const right = Math.max(position.x + me.width / 2 + radius, cargo.x + cargoRadius)
            const top = Math.min(position.y + me.height / 2 - radius, cargo.y - cargoRadius)
            const bottom = Math.max(position.y + me.height / 2 + radius, cargo.y + cargoRadius)
            const towing = state.practice.stage === 'tow' // lean toward the relay, so it comes into view sooner
            const pixels = canvas.width / Math.max(1, canvasBox.width), margin = 12 * pixels
            const controls = mode.controls?.touchBounds() ?? [], portrait = canvas.height > canvas.width
            const toolbarTop = Math.min(canvas.height - margin, ...controls.map(b => (b.top - canvasBox.top) * pixels - margin))
            const reserve = portrait ? Math.min(canvas.height * .4, 230 * pixels) : Math.min(canvas.width * .35, 260 * pixels)
            const areas = portrait ? [
                { left: margin, right: canvas.width - margin, top: margin, bottom: Math.max(margin + 1, toolbarTop - reserve) },
                { left: margin, right: canvas.width - margin, top: margin + reserve, bottom: toolbarTop },
            ] : [
                { left: margin, right: canvas.width - reserve - margin, top: margin, bottom: canvas.height - margin },
                { left: reserve + margin, right: canvas.width - margin, top: margin, bottom: canvas.height - margin },
            ]
            areas.push({ left: margin, right: canvas.width - margin, top: margin, bottom: canvas.height - margin })
            const key = `${canvas.width}/${canvas.height}`
            if (key !== this.haulFrameSize) { this.haulFrameSize = key; this.haulFrameArea = 0 }
            let fallback: View | null = null
            for (const index of [this.haulFrameArea, ...areas.map((_, i) => i).filter(i => i !== this.haulFrameArea)]) {
                const area = areas[index]
                // A giant's ordinary wide camera can be below the map-fill floor; frame this private pair directly.
                const fit = Math.min((area.right - area.left) / (right - left), (area.bottom - area.top) / (bottom - top)) * (portrait ? 1 : .68)
                if (!(fit > 0)) continue
                const minX = right - (area.right - canvas.width / 2) / fit, maxX = left - (area.left - canvas.width / 2) / fit
                const minY = bottom - (area.bottom - canvas.height / 2) / fit, maxY = top - (area.top - canvas.height / 2) / fit
                const candidate = constrainArenaView({
                    // Use all valid pan space: centering the pair can needlessly hit a rounded-map corner.
                    x: Math.max(minX, Math.min(maxX, towing ? cargo.relayX : state.worldWidth / 2)),
                    y: Math.max(minY, Math.min(maxY, towing ? cargo.relayY : state.worldHeight / 2)),
                    width: canvas.width / fit, height: canvas.height / fit, scale: fit,
                }, state.worldWidth, state.worldHeight, subject ?? undefined)
                fallback = candidate
                const x = (world: number) => canvas.width / 2 + (world - candidate.x) * candidate.scale
                const y = (world: number) => canvas.height / 2 + (world - candidate.y) * candidate.scale
                if (x(left) >= area.left - 1 && x(right) <= area.right + 1 && y(top) >= area.top - 1 && y(bottom) <= area.bottom + 1) {
                    this.haulFrameArea = index; this.lastRenderAt = timestamp
                    return this.inhaleFraming.update(candidate, null, dt, state.worldWidth, state.worldHeight)
                }
            }
            if (fallback) { this.lastRenderAt = timestamp; return this.inhaleFraming.update(fallback, null, dt, state.worldWidth, state.worldHeight) }
        }
        if (me && mode.isPractice && state.practice?.objectiveKind && state.practice.objectiveKind !== 'placement') {
            const objective = state.practice, target = state.players.get(objective.framingTargetId || objective.targetId)
            const x = target ? target.x + target.width / 2 : objective.objectiveX
            const y = target ? target.y + target.height / 2 : objective.objectiveY
            const radius = target ? target.width / 2 + 30 + (objective.lesson === 'basics' ? 40 : 0) : objective.objectiveKind === 'hole' ? 96 : objective.objectiveKind === 'relic' ? RELIC.RADIUS + 30 : objective.objectiveKind === 'relay' ? RELIC.RELAY_RADIUS + 30 : 44
            // Beside the giant, keep its crown clear of the lesson card; further off, just follow the gems.
            const beside = objective.stage !== 'grow' || !!target && Math.hypot(x - me.x - me.width / 2, y - me.y - me.height / 2) < 450
            if (objective.objectiveKind === 'hole' || objective.lesson === 'combat' || objective.lesson === 'asteroid' || objective.lesson === 'defense' || objective.lesson === 'basics' && beside || objective.lesson === 'weapon' && !!target) {
                // Fit both subjects in the visible arena below the lesson, not behind its panel.
                const playerX = me.x + me.width / 2, playerY = me.y + me.height / 2, playerRadius = me.width / 2 + 24
                // Frame the whole crossing so tracking a rival doesn't also move the camera.
                const span = objective.stage === 'lead' ? MOVING_SHOT.halfSpan : 0
                const centerX = span ? objective.objectiveX : x
                const left = Math.min(playerX - playerRadius, centerX - span - radius)
                const right = Math.max(playerX + playerRadius, centerX + span + radius)
                const top = Math.min(playerY - playerRadius, y - radius), bottom = Math.max(playerY + playerRadius, y + radius)
                const box = canvas.getBoundingClientRect(), pixels = canvas.width / Math.max(1, box.width)
                const margin = 12 * pixels
                const panelBottom = Math.max(margin, ((mode.game.practiceUI?.occupiedBottom ?? box.top) - box.top + 12) * pixels)
                const arenaBottom = Math.min(canvas.height - margin, ((mode.game.practiceUI?.actionsTop ?? Infinity) - box.top - 12) * pixels)
                scale = Math.min(scale, (canvas.width - 2 * margin) / (right - left), Math.max(1, arenaBottom - panelBottom) / (bottom - top))
                const minX = right - (canvas.width / 2 - margin) / scale, maxX = left + (canvas.width / 2 - margin) / scale
                const minY = bottom - (arenaBottom - canvas.height / 2) / scale, maxY = top - (panelBottom - canvas.height / 2) / scale
                framing = { x: Math.max(minX, Math.min(maxX, framing.x)), y: Math.max(minY, Math.min(maxY, framing.y)) }
            } else {
                scale = Math.min(scale, canvas.width / (2 * (Math.abs(x - this.center.x) + radius)), canvas.height / (2 * (Math.abs(y - this.center.y) + radius)))
            }
        }
        const width = canvas.width / scale
        const height = canvas.height / scale
        this.lastRenderAt = timestamp

        // Every viewport stays filled with playable map, including held death views and ultrawide screens.
        const contained = constrainArenaView({ ...framing, width, height, scale }, state.worldWidth, state.worldHeight, subject ?? undefined)
        // Tutorial objective framing takes precedence; ordinary play gets a bounded pan, never inhale zoom.
        return this.inhaleFraming.update(contained, mode.isPractice ? null : subject, dt, state.worldWidth, state.worldHeight)
    }
}
