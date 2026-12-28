import { ARENA_RULES, EXHALE, SHIFT } from '../../server/constants/gameConstants'
import { walk } from '../../server/game/movement'
import { puffDrift } from '../../server/game/puffImpulse'
import { constrainArena } from '../../server/game/arenaBoundary'
import { turbineBodyPush } from '../../server/game/turbine'
import { slideBlackHoleRims } from '../../server/game/blackHole'
import type { SyncedBlackHole, SyncedGameState, SyncedPlayer, SyncedTurbine } from '../types/synced'
import type { MultiplayerMode } from './MultiplayerMode'

/** Your drawn position jumps to the server's when they're this far apart (a respawn) */
const PREDICTION_SNAP = 150

type Point = { x: number; y: number }

/** Local movement between snapshots, reconciled against the delayed server position. */
export class MovementPrediction {
    /** Your walking velocity */
    private velocity = { x: 0, y: 0 }
    /** Where you were drawn over the last second, to compare with the server (which runs a round trip behind) */
    private history: { at: number; x: number; y: number }[] = []

    reset(): void {
        this.velocity = { x: 0, y: 0 }
        this.history = []
    }

    advance(
        mode: Pick<MultiplayerMode, 'multiplayerManager' | 'drawnPositions'>,
        state: SyncedGameState, me: SyncedPlayer, box: Point & { width: number; height: number },
        steer: Point, now: number, deltaTime: number
    ): Point {
        const rimFrom = { x: box.x, y: box.y }
        puffDrift(box, { x: me.puffVx, y: me.puffVy }, deltaTime, state.worldWidth, state.worldHeight)
        puffDrift(box, { x: me.gustVx, y: me.gustVy }, deltaTime, state.worldWidth, state.worldHeight, EXHALE.REAR_DRAG)
        walk(box, this.velocity, steer, deltaTime, state.worldWidth, state.worldHeight)
        // Creatures are solid: stop at anyone you walk into and slide along them, as the server does
        const myId = mode.multiplayerManager?.localSessionId
        state.players.forEach((other: SyncedPlayer, id: string) => {
            if (id === myId || other.state !== 'alive') return
            // Your captive is held where your mouth puts it (inside you), and a captor you're in isn't a wall:
            // no separation between those two, exactly as on the server (bodies.ts), or you'd be shoved out of
            // your own captive here and dragged back by the server every frame
            if (other.capturedBy === myId || me.capturedBy === id) return
            const at = mode.drawnPositions.get(id) ?? { x: other.x, y: other.y }
            const dx = box.x + box.width / 2 - (at.x + other.width / 2)
            const dy = box.y + box.height / 2 - (at.y + other.height / 2)
            const distance = Math.hypot(dx, dy)
            const overlap = (box.width + other.width) / 2 - distance
            if (overlap <= -ARENA_RULES.CONTACT_TOUCH || distance < 1e-6) return
            const nx = dx / distance
            const ny = dy / distance
            // The same small contact friction as the server; moving away peels off freely.
            const speed = Math.hypot(this.velocity.x, this.velocity.y)
            const toward = -(this.velocity.x * nx + this.velocity.y * ny)
            if (speed > 1e-6 && toward >= -0.2 * speed) {
                box.x -= (this.velocity.x + toward * nx) * deltaTime * ARENA_RULES.CONTACT_GRIP
                box.y -= (this.velocity.y + toward * ny) * deltaTime * ARENA_RULES.CONTACT_GRIP
            }
            // Soft bodies: a little squish before pushing back hard
            const excess = overlap - ARENA_RULES.CONTACT_SQUISH * Math.min(box.width, other.width)
            if (excess <= 0) return
            box.x += nx * excess
            box.y += ny * excess
            const into = -(this.velocity.x * nx + this.velocity.y * ny)
            if (into > 0) {
                this.velocity.x += into * nx
                this.velocity.y += into * ny
            }
        })

        state.turbines.forEach((turbine: SyncedTurbine) => {
            if (turbine.phase !== 'active') return
            const push = turbineBodyPush(box, turbine)
            box.x = Math.max(ARENA_RULES.EDGE_MARGIN, Math.min(state.worldWidth - box.width - ARENA_RULES.EDGE_MARGIN, box.x + push.x))
            box.y = Math.max(ARENA_RULES.EDGE_MARGIN, Math.min(state.worldHeight - box.height - ARENA_RULES.EDGE_MARGIN, box.y + push.y))
        })

        const holes = state.blackHoles?.filter((hole: SyncedBlackHole) => {
            if (!state.floor) return true
            const row = Math.floor(hole.y / state.worldHeight * SHIFT.GRID)
            const column = Math.floor(hole.x / state.worldWidth * SHIFT.GRID)
            return state.floor[row * SHIFT.GRID + column] === '1'
        }) ?? []
        const rim = slideBlackHoleRims(box, rimFrom.x, rimFrom.y, holes, state.worldWidth, state.worldHeight, deltaTime)
        box.x = rim.x
        box.y = rim.y
        constrainArena(box, state.worldWidth, state.worldHeight, this.velocity)

        // The server shows where you were about a round trip ago: quietly correct any drift from that
        this.history.push({ at: now, x: box.x, y: box.y })
        while (this.history.length > 1 && now - this.history[0].at > 1000) this.history.shift()
        const lag = (mode.multiplayerManager?.roundTripMs ?? 0) + 50
        // A patch describes one instant. Advancing the comparison on every render
        // makes even a perfectly steady walk brake until the next patch arrives.
        // After two missed patch intervals fall back to a moving comparison
        // so a stalled connection can't let the camera run away indefinitely.
        const received = Math.max(now - 100, mode.multiplayerManager?.snapshotAt || now)
        const target = received - lag
        const index = this.history.findIndex(entry => entry.at >= target)
        const after = this.history[index < 0 ? this.history.length - 1 : index]
        const before = index > 0 ? this.history[index - 1] : after
        const t = after.at > before.at ? (target - before.at) / (after.at - before.at) : 0
        const driftX = me.x - (before.x + (after.x - before.x) * t)
        const driftY = me.y - (before.y + (after.y - before.y) * t)
        const drift = Math.hypot(driftX, driftY)
        if (drift > PREDICTION_SNAP) {
            box.x = me.x
            box.y = me.y
            this.history = []
        } else if (drift > 1) {
            const gain = 1 - Math.pow(0.9, deltaTime * 60)
            const fixX = driftX * gain
            const fixY = driftY * gain
            box.x += fixX
            box.y += fixY
            for (const entry of this.history) {
                entry.x += fixX
                entry.y += fixY
            }
        }
        return { x: box.x, y: box.y }
    }
}
