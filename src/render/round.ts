import type { MultiplayerMode } from '../modes/MultiplayerMode'
import type { SyncedGameState } from '../types/synced'
import { COMPACT, FONT, GOLD, HUD, HUD_FONT, drawCrown, roundedRect } from './style'
import { drawLifeGoal } from './lifeGoal'
import { panelFade } from './hud'
import { visibleName } from '../core/NameSafety'
import { gemFactor } from '../../server/game/roundTwist'
import { awardLines, clockText, rematchLine, resultLines, twistText } from '../ui/roundText'

export type { RoundResultView } from '../ui/roundText'

/** The round clock at the top: "Round 3 · 4:12", gold for the last 30 seconds, red for the last 10 */
export function drawRoundClock(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, state: SyncedGameState, timestamp: number): void {
    mode.hudRects.delete('goal')
    if (!state.roundsOn || state.roundPhase !== 'playing') return
    const left = state.roundEndsAt - mode.worldNow(state, timestamp)
    const compact = COMPACT.matches, u = compact ? mode.cssScale : 1
    const final = left <= 10_000, closing = left <= 30_000
    const label = compact ? `R${state.roundNumber}` : `Round ${state.roundNumber}`
    const time = clockText(left)
    ctx.save()
    ctx.textBaseline = 'middle'
    const labelFont = `700 ${(compact ? 11 : 12.5) * u}px ${FONT}`
    const timeFont = `800 ${(final ? 19 : compact ? 15 : 17) * u}px ${FONT}`
    ctx.font = labelFont
    const labelWidth = ctx.measureText(label).width
    ctx.font = timeFont
    const timeWidth = ctx.measureText(time).width
    const height = (compact ? 30 : 34) * u
    const width = labelWidth + timeWidth + 34 * u
    // Phones: in the top row, between the score and the menu; desktops: under the header
    const y = compact ? mode.hudInsets.top + 12 * u : Math.max(mode.hudInsets.top + 12, mode.chromeBottom + 12)
    const x = (canvas.width - width) / 2
    const pulse = final ? 1 + 0.06 * Math.max(0, Math.sin(timestamp / 80)) : 1
    // The clock and theme fade while you're behind them, like the score does
    const solid = ctx.globalAlpha * panelFade(mode, canvas, mode.multiplayerManager?.getLocalPlayer() ?? undefined, 'clock', { x, y, width, height: height + 30 * u }).text
    ctx.globalAlpha = solid
    ctx.translate(canvas.width / 2, y + height / 2)
    ctx.scale(pulse, pulse)
    ctx.translate(-canvas.width / 2, -(y + height / 2))
    roundedRect(ctx, x, y, width, height, height / 2)
    ctx.fillStyle = final ? 'rgba(120, 20, 28, 0.88)' : closing ? 'rgba(70, 48, 6, 0.88)' : HUD.glass
    ctx.fill()
    ctx.lineWidth = 1.5 * u
    ctx.strokeStyle = final ? 'rgba(255, 140, 140, 0.95)' : closing ? 'rgba(255, 209, 102, 0.9)' : HUD.rim
    ctx.stroke()
    ctx.textAlign = 'left'
    ctx.font = labelFont
    ctx.fillStyle = closing ? GOLD : HUD.muted
    ctx.fillText(label, x + 14 * u, y + height / 2)
    ctx.font = timeFont
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'right'
    ctx.fillText(time, x + width - 14 * u, y + height / 2 + 1 * u)
    ctx.restore()
    // Under the clock: what this round features, and gold while gems count double
    const twist = twistText(state.roundTwist)

    const double = gemFactor(state, mode.worldNow(state, timestamp)) > 1
    ctx.save()
    ctx.globalAlpha = solid
    const lines = !twist ? [] : double && state.roundTwist !== 'gems' ? [twist.name, 'Double gems!'] : [twist.name]
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.font = `700 ${(compact ? 12.5 : 15) * u}px ${HUD_FONT}`
    ctx.lineWidth = 3.5 * u
    ctx.strokeStyle = 'rgba(5, 12, 24, 0.85)'
    drawLifeGoal(mode, ctx, canvas, state, mode.worldNow(state, timestamp), y + height + (16 + lines.length * 18) * u)
    lines.forEach((line, index) => {
        const lineY = y + height + (13 + index * 17) * u
        ctx.strokeText(line, canvas.width / 2, lineY)
        ctx.fillStyle = index === 1 || state.roundTwist === 'gems' ? GOLD : '#ffffff'
        ctx.fillText(line, canvas.width / 2, lineY)
    })
    ctx.restore()
}

/** "Round 4 · Go!" for a moment when play resumes */
export function drawRoundGo(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement): void {
    const go = mode.roundGo
    if (!go) return
    const age = performance.now() - go.at
    const twist = twistText(go.twist)
    const showMs = twist ? 3200 : 1600
    if (age > showMs) { mode.roundGo = null; return }
    // Your own hit or catch is the bigger news
    if (mode.banner) return
    const title = twist ? `${twist.name}!` : 'Go!'
    const hint = twist ? twist.hint : `Round ${go.round} · most gems at the buzzer wins`
    const pop = age < 180 ? 1.4 - (age / 180) * 0.4 : 1
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = Math.max(0, Math.min(1, (showMs - age) / 400))
    ctx.translate(canvas.width / 2, canvas.height * 0.32)
    ctx.scale(pop, pop)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    const size = Math.round(Math.min(canvas.height * 0.09, canvas.width * 0.11))
    ctx.font = `700 ${size}px ${HUD_FONT}`
    ctx.lineWidth = Math.max(4, size * 0.14)
    ctx.strokeStyle = 'rgba(5, 12, 24, 0.85)'
    ctx.strokeText(title, 0, 0, canvas.width * 0.92)
    ctx.fillStyle = GOLD
    ctx.fillText(title, 0, 0, canvas.width * 0.92)
    ctx.font = `800 ${Math.round(size * 0.34)}px ${FONT}`
    ctx.lineWidth = Math.max(3, size * 0.08)
    ctx.strokeText(hint, 0, size * 0.78, canvas.width * 0.9)
    ctx.fillStyle = '#ffffff'
    ctx.fillText(hint, 0, size * 0.78, canvas.width * 0.9)
    ctx.restore()
}

/** The results pause: who won, the podium, where you finished, and the countdown to the next round */
export function drawRoundResults(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, state: SyncedGameState, timestamp: number, localId: string | null): void {
    if (!state.roundsOn || state.roundPhase !== 'results') return
    const cached = mode.roundResult && mode.roundResult.nextAt === state.roundEndsAt ? mode.roundResult : null
    // Filtered every frame like the leaderboard, so safe names or a newly hidden name apply immediately
    const result = cached && { ...cached, standings: cached.standings.map(entry => ({ ...entry, name: visibleName(entry.id, entry.name, entry.id === localId) })),
        awards: cached.awards?.map(entry => ({ ...entry, name: visibleName(entry.id, entry.name, entry.id === localId) })) }
    const lines = resultLines(result, localId)
    const awards = lines.winnerGems ? awardLines(result?.awards, localId) : []
    const again = result ? rematchLine(result.standings, localId, mode.roundRivals) : ''
    const next = twistText(state.roundTwist)
    const seconds = Math.max(1, Math.ceil((state.roundEndsAt - mode.worldNow(state, timestamp)) / 1000))
    const w = canvas.width, h = canvas.height
    const unit = Math.min(w / 360, h / 640, 2.2 * Math.max(1, mode.cssScale))
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = 'rgba(5, 12, 24, 0.72)'
    ctx.fillRect(0, 0, w, h)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const fit = w * 0.88
    let y = h * (awards.length ? 0.2 : 0.3)
    // A solid card behind the result, so creatures and names underneath never show through the text
    const contentHeight = 56 * unit + (lines.winnerGems ? 44 * unit : 0) + 22 * unit + lines.places.length * 26 * unit + (lines.you ? 36 * unit : 0) + (again ? 26 * unit : 0) + (awards.length ? 16 * unit + awards.length * 26 * unit : 0)
    const nextY = y + contentHeight + 46 * unit
    const cardWidth = Math.min(w - 24 * unit, 340 * unit)
    roundedRect(ctx, (w - cardWidth) / 2, y - 30 * unit, cardWidth, nextY - y + 70 * unit, 18 * unit)
    ctx.fillStyle = 'rgba(20, 12, 40, 0.95)'
    ctx.fill()
    ctx.lineWidth = 1.5 * unit
    ctx.strokeStyle = HUD.rim
    ctx.stroke()
    ctx.fillStyle = HUD.muted
    ctx.font = `800 ${15 * unit}px ${FONT}`
    ctx.fillText(lines.heading.toUpperCase(), w / 2, y, fit)
    y += 56 * unit
    if (lines.winnerGems) { drawCrown(ctx, w / 2, y - 16 * unit, 30 * unit); y += 14 * unit }
    ctx.fillStyle = GOLD
    ctx.font = `700 ${32 * unit}px ${HUD_FONT}`
    ctx.fillText(lines.winner, w / 2, y, fit)
    if (lines.winnerGems) {
        y += 30 * unit
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
        ctx.font = `700 ${16 * unit}px ${FONT}`
        ctx.fillText(lines.winnerGems, w / 2, y, fit)
    }
    y += 22 * unit
    for (const place of lines.places) {
        y += 26 * unit
        const rowWidth = Math.min(fit, 260 * unit), rowX = (w - rowWidth) / 2
        roundedRect(ctx, rowX, y - 12 * unit, rowWidth, 24 * unit, 12 * unit)
        ctx.fillStyle = place.you ? HUD.youRow : 'rgba(255, 255, 255, 0.07)'
        ctx.fill()
        ctx.font = `700 ${13 * unit}px ${FONT}`
        ctx.textAlign = 'left'
        ctx.fillStyle = 'rgba(207, 216, 220, 0.85)'
        ctx.fillText(place.place, rowX + 12 * unit, y)
        ctx.fillStyle = place.you ? HUD.you : HUD.text
        ctx.fillText(place.name, rowX + 48 * unit, y, rowWidth - 120 * unit)
        ctx.textAlign = 'right'
        ctx.fillStyle = place.you ? HUD.you : GOLD
        ctx.fillText(place.gems, rowX + rowWidth - 12 * unit, y)
        ctx.textAlign = 'center'
    }
    if (lines.you) {
        y += 36 * unit
        ctx.fillStyle = HUD.you
        ctx.font = `700 ${14 * unit}px ${FONT}`
        ctx.fillText(lines.you, w / 2, y, fit)
    }
    if (again) {
        y += 26 * unit
        ctx.fillStyle = GOLD
        ctx.font = `700 ${14 * unit}px ${FONT}`
        ctx.fillText(again, w / 2, y, fit)
    }
    if (awards.length) y += 16 * unit
    for (const award of awards) {
        y += 26 * unit
        const rowWidth = Math.min(fit, 290 * unit), rowX = (w - rowWidth) / 2
        ctx.font = `700 ${13 * unit}px ${HUD_FONT}`
        ctx.textAlign = 'left'
        ctx.fillStyle = '#9df5ff'
        ctx.fillText(award.title, rowX, y)
        ctx.font = `700 ${12.5 * unit}px ${FONT}`
        ctx.textAlign = 'right'
        ctx.fillStyle = award.you ? HUD.you : '#ffffff'
        ctx.fillText(award.text, rowX + rowWidth, y, rowWidth - 120 * unit)
        ctx.textAlign = 'center'
    }
    y = nextY
    ctx.fillStyle = '#ffffff'
    ctx.font = `800 ${18 * unit}px ${FONT}`
    ctx.fillText(next ? `${next.name} in ${seconds}` : `Next round in ${seconds}`, w / 2, y, fit)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)'
    ctx.font = `500 ${12.5 * unit}px ${FONT}`
    ctx.fillText(next ? next.hint : 'Everyone starts again from zero', w / 2, y + 26 * unit, fit)
    ctx.restore()
}
