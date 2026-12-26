import type { MultiplayerMode } from '../modes/MultiplayerMode'
import { MOVING_SHOT } from '../../server/practice/definitions'
import { drawCannonHits } from './cannonHits'
import { drawCombatRewards } from './combatRewards'
import { BOMBS, RELIC } from '../../server/constants/gameConstants'
import { drawSurge } from './surge'
import { traceArena } from './arenaBoundary'
import { bounce } from './creatures'
import { drawBall, drawBomb, drawComet } from './world'
import { drawCritter } from './critters'
import type { View } from './shared'
import { drawGemBursts, drawBlasts, drawBursts, drawTheft } from './effects'
import { drawPuffs } from './gust'
import { drawBlackHoles } from './blackHoles'
import { drawTurbines, drawTurbineFlights } from './turbines'
import { drawFloor, drawShiftFloor, drawJackpot } from './floor'
import { captorOf, drawPlayer, drawShotGuide } from './players'
import { paintOrder } from './hudReadability'
import { drawObstacle } from './obstacles'
import { drawPickups } from './pickups'
import type { SyncedGameState, SyncedObstacle, SyncedPlayer } from '../types/synced'
import { drawCannon } from './cannon'
import { drawWeapons } from './weapons'
import { drawRelicComet } from './relicComet'
import { drawPredatorRings } from './threatCues'

const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)')

/** Paint world layers under the camera transform, leaving the HUD in screen space. */
export function drawArena(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement,
    state: SyncedGameState, view: View, localId: string | null, leaderId: string | null,
    me: SyncedPlayer | undefined, timestamp: number): void {
    ctx.save()
    ctx.setTransform(
        view.scale, 0, 0, view.scale,
        canvas.width / 2 - view.x * view.scale,
        canvas.height / 2 - view.y * view.scale
    )
    drawFloor(ctx, state, view)
    ctx.save()
    ctx.beginPath()
    traceArena(ctx, 0, 0, state.worldWidth, state.worldHeight)
    ctx.clip()
    drawShiftFloor(mode, ctx, state, view, timestamp)
    const margin = 120
    const left = view.x - view.width / 2 - margin
    const right = view.x + view.width / 2 + margin
    const top = view.y - view.height / 2 - margin
    const bottom = view.y + view.height / 2 + margin
    drawBlackHoles(mode, ctx, state, timestamp)
    if (mode.isPractice && state.practice?.objectiveKind && state.practice.objectiveKind !== 'placement') {
        const objective = state.practice
        const target = state.players.get(objective.targetId)
        const x = target ? target.x + target.width / 2 : objective.objectiveX
        const y = target ? target.y + target.height / 2 : objective.objectiveY
        const radius = target ? target.width / 2 + 14 : objective.objectiveKind === 'hole' ? 80 : objective.objectiveKind === 'relic' ? RELIC.RADIUS + 14 : objective.objectiveKind === 'relay' ? RELIC.RELAY_RADIUS + 14 : 24
        ctx.save(); ctx.strokeStyle = objective.lesson === 'defense' ? '#ff9b88' : '#ffe3a3'; ctx.lineWidth = 2 / view.scale
        ctx.setLineDash([8 / view.scale, 5 / view.scale]); ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke(); ctx.restore()
        if (objective.stage === 'lead' && objective.failures && objective.phase === 'waiting' && me?.gulping && target) {
            // Only coach the middle of a pass. At a turn the old direction would mislead.
            const ahead = Math.sign(target.movementVx) * (radius + 5)
            if (ahead && Math.abs(x + ahead - objective.objectiveX) < MOVING_SHOT.halfSpan) {
                ctx.save()
                ctx.beginPath()
                ctx.arc(x + ahead, y, 6 / view.scale, 0, Math.PI * 2)
                ctx.lineWidth = 5 / view.scale
                ctx.strokeStyle = '#07121f'
                ctx.stroke()
                ctx.lineWidth = 2.5 / view.scale
                ctx.strokeStyle = '#ffd166'
                ctx.stroke()
                ctx.restore()
            }
        }
    }
    drawTurbines(mode, ctx, state, timestamp)
    drawCannon(mode, ctx, state, timestamp)
    mode.gems.draw(mode, ctx, state, left, right, top, bottom, timestamp)
    drawGemBursts(mode, ctx)
    drawJackpot(mode, ctx, state, localId, timestamp)
    drawSurge(mode, ctx, state, timestamp)
    const lead = mode.trafficLead(timestamp)
    state.obstacles.forEach((obstacle: SyncedObstacle) => {
        const x = obstacle.x + (obstacle.vx ?? 0) * lead
        const y = obstacle.y + (obstacle.vy ?? 0) * lead
        if (x > right || x + obstacle.width < left || y > bottom || y + obstacle.height < top) return
        drawObstacle(mode, ctx, { x, y, width: obstacle.width, height: obstacle.height, variant: obstacle.variant }, timestamp)
    })
    const rolling = state.trafficWave === 'wave'
    state.balls?.forEach((ball) => {
        // Out of the world between traffic waves (and rolling straight out as one ends)
        const r = ball.radius
        if (ball.x < -r || ball.y < -r || ball.x > state.worldWidth + r || ball.y > state.worldHeight + r) return
        const x = rolling ? bounce(ball.x, (ball.vx ?? 0) * lead, r, state.worldWidth - r) : ball.x + (ball.vx ?? 0) * lead
        const y = rolling ? bounce(ball.y, (ball.vy ?? 0) * lead, r, state.worldHeight - r) : ball.y + (ball.vy ?? 0) * lead
        if (x + ball.radius < left || x - ball.radius > right || y + ball.radius < top || y - ball.radius > bottom) return
        drawBall(ctx, x, y, ball.radius)
    })
    state.bombs?.forEach((bomb) => {
        if (bomb.x < -100) return // in someone's mouth, or about to turn up again
        const x = bomb.x + (bomb.vx ?? 0) * lead
        const y = bomb.y + (bomb.vy ?? 0) * lead
        const reach = BOMBS.BLAST_RADIUS + 20
        if (x + reach < left || x - reach > right || y + reach < top || y - reach > bottom) return
        const fuseLeft = bomb.explodesAt > 0 ? bomb.explodesAt - mode.worldNow(state, timestamp) : null
        drawBomb(ctx, x, y, bomb.radius, fuseLeft, timestamp)
    })
    state.critters?.forEach((critter) => {
        if (critter.x < -100) return // in someone's mouth, or about to turn up again
        const x = critter.x + (critter.vx ?? 0) * lead
        const y = critter.y + (critter.vy ?? 0) * lead
        const reach = critter.radius * 4
        if (x + reach < left || x - reach > right || y + reach < top || y - reach > bottom) return
        drawCritter(ctx, x, y, critter.radius, critter.kind, critter.facing, critter.flying, timestamp)
    })
    state.comets?.forEach((comet) => {
        const x = comet.x + (comet.vx ?? 0) * lead
        const y = comet.y + (comet.vy ?? 0) * lead
        const reach = comet.radius * 6
        if (x + reach < left || x - reach > right || y + reach < top || y - reach > bottom) return
        drawComet(ctx, x, y, comet.radius, comet.vx ?? 0, comet.vy ?? 0)
    })
    drawWeapons(mode, ctx, state, timestamp)
    // The local guide sits behind every creature, regardless of player draw order.
    if (me?.gulping && localId && state.players.has(me.gulping) && state.practice?.phase !== 'ready') {
        drawShotGuide(mode, ctx, me, view.scale)
    }
    const present = new Set<string>()
    for (const [sessionId, player] of paintOrder(state.players, localId)) {
        present.add(sessionId)
        if (captorOf(state, player, sessionId)) continue // held in a mouth: its captor draws it there (see drawPlayer)
        drawPlayer(mode, ctx, player, sessionId, sessionId === localId, sessionId === leaderId, timestamp)
    }
    // Display only: mark creatures wide enough to catch you (the server's own canCatch rule).
    drawPredatorRings(mode, ctx, state, me, localId, view.scale, timestamp, REDUCED_MOTION.matches)
    if (!mode.isPractice || state.practice?.lesson === 'asteroid') drawRelicComet(mode, ctx, state, timestamp)
    for (const id of mode.drawnPositions.keys()) {
        if (!present.has(id)) mode.drawnPositions.delete(id)
    }
    for (const id of mode.drawnSizes.keys()) {
        if (!present.has(id)) mode.drawnSizes.delete(id)
    }
    for(const id of mode.contactShapes.keys())if(!present.has(id))mode.contactShapes.delete(id)
    for (const id of mode.flows.keys()) {
        if (!present.has(id)) mode.flows.delete(id)
    }
    for (const id of mode.gemPops.keys()) {
        if (!present.has(id)) mode.gemPops.delete(id)
    }
    for (const id of mode.captures.keys()) {
        if (!present.has(id)) mode.captures.delete(id)
    }
    for (const id of mode.emerges.keys()) {
        if (!present.has(id)) mode.emerges.delete(id)
    }

    drawTheft(mode, ctx, state, timestamp)
    drawTurbineFlights(mode, ctx, state, timestamp)
    drawBlasts(mode, ctx, timestamp)
    drawPuffs(mode, ctx, timestamp)
    drawCannonHits(mode, ctx, state, timestamp)
    drawBursts(mode, ctx, timestamp)
    mode.gems.drawSparkles(mode, ctx, state, timestamp)
    drawPickups(mode, ctx, me, timestamp, localId === leaderId)
    // Return gems and shatter fragments stay visible above bodies and other world effects.
    drawCombatRewards(mode, ctx, state, timestamp)
    ctx.restore()
}
