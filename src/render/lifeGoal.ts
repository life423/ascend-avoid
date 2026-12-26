import type { MultiplayerMode } from '../modes/MultiplayerMode'
import type { SyncedGameState } from '../types/synced'
import { LIFE_GOAL as GOAL } from '../../server/constants/gameConstants'
import { goalText, showCompletion } from '../ui/lifeGoal'
import { COMPACT, GOLD, HUD_FONT, HUD } from './style'

export function drawLifeGoal(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement,
    state: SyncedGameState, now: number, y: number): void {
    const manager = mode.multiplayerManager, goal = manager?.lifeGoal, me = manager?.getLocalPlayer()
    if (!goal || goal.round !== state.roundNumber || !me) return
    if (!goal.done && (me.state !== 'alive' || me.capturedBy || me.flying)) return
    const age = now - goal.at
    const compact = COMPACT.matches, u = compact ? mode.cssScale : 1
    const quiet = !goal.done && age >= GOAL.INTRO_MS
    const size = (compact ? quiet ? 11 : 13 : quiet ? 13 : 16) * u
    const board = mode.hudRects.get('leaderboard'), map = mode.hudRects.get('minimap')
    const left = board ? board.x + board.width + 8 * u : mode.hudInsets.left
    const right = compact && map ? map.x - 8 * u : canvas.width - left
    let width = right - left, x = (left + right) / 2
    ctx.save()
    ctx.font = `700 ${size}px ${HUD_FONT}`
    const text = goalText(goal, !!mode.controls?.touchDevice)
    const measured = ctx.measureText(text).width
    if (width < measured) {
        y = Math.max(y, mode.minimapBottom + 18 * u, board ? board.y + board.height + 18 * u : 0)
        x = canvas.width / 2
        width = canvas.width * .9
    }
    width = Math.min(width, measured)
    let clear = ctx.globalAlpha > 0 && !document.hidden
    // Leave room for the creature and the shot warning beside it, even at a wall.
    const view = mode.renderView, at = mode.predicted ?? me
    if (view) {
        const dx = canvas.width / 2 + (at.x + me.width / 2 - view.x) * view.scale - x
        const dy = canvas.height / 2 + (at.y + me.width / 2 - view.y) * view.scale - y
        if (Math.hypot(Math.max(0, Math.abs(dx) - width / 2), dy) < me.width / 2 * view.scale + 96 * mode.cssScale) clear = false
    }
    if (goal.done ? !showCompletion(goal, me, clear, performance.now()) : !clear) {
        ctx.restore()
        return
    }
    mode.hudRects.set('goal', { x: x - width / 2, y: y - size, width, height: size * 2 })
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 3.5 * u
    ctx.strokeStyle = HUD.outline
    ctx.fillStyle = goal.done ? GOLD : quiet ? HUD.muted : '#ffffff'
    ctx.strokeText(text, x, y, width)
    ctx.fillText(text, x, y, width)
    ctx.restore()
}
