import type { MultiplayerMode } from '../modes/MultiplayerMode'
import type { SyncedGameState, SyncedPlayer } from '../types/synced'
import { FONT, roundedRect } from './style'
import { inAirflow, predatorAlpha, pullerOf, threatChip } from './threatRules'

/**
 * Display-only threat readability for the local player. Nothing here changes a rule, a timer or
 * what anyone (bot or player) can do; it only draws what the server's own rules already imply.
 *
 * 1. A coral ring on every nearby creature that is wide enough to catch you (canCatch, the same
 *    rule the server uses), stronger the closer it gets and pulsing while its airflow holds you.
 * 2. A short chip above you while a creature that can catch you is pulling you in, or holds you.
 */

const DANGER_COLOR = '#ff896f'
const OUTLINE = '#07131f'

/** World-space rings, drawn above creatures. */
export function drawPredatorRings(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, state: SyncedGameState, me: SyncedPlayer | undefined,
  localId: string | null, scale: number, timestamp: number, reducedMotion: boolean): void {
  if (!me || !localId || me.state !== 'alive' || me.capturedBy || me.flying || mode.isPractice) return
  const mine = mode.centerOf(localId, me), myRadius = me.width / 2
  const pixel = 1 / scale
  state.players.forEach((p, id) => {
    if (id === localId || p.state !== 'alive' || p.capturedBy || p.flying) return
    const at = mode.centerOf(id, p), radius = (mode.drawnSizes.get(id)?.size ?? p.width) / 2
    const gap = Math.hypot(at.x - mine.x, at.y - mine.y) - radius - myRadius
    const alpha = predatorAlpha(me.width, p.width, gap)
    if (alpha <= .01) return
    const pulling = inAirflow(p, me, localId)
    const pulse = pulling && !reducedMotion ? .5 + .5 * Math.sin(timestamp / 90) : 0
    const r = radius + (6 + 3 * pulse) * pixel
    ctx.save()
    ctx.globalAlpha *= (.45 + .55 * alpha) * (pulling ? 1 : .85)
    ctx.beginPath(); ctx.arc(at.x, at.y, r, 0, Math.PI * 2)
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = (pulling ? 8 : 6) * pixel; ctx.stroke()
    ctx.strokeStyle = DANGER_COLOR; ctx.lineWidth = (pulling ? 4.5 : 3) * pixel; ctx.stroke()
    ctx.restore()
  })
}

/** Screen-space chip above the local creature (or the mouth that holds it). */
export function drawThreatChip(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, state: SyncedGameState,
  me: SyncedPlayer | undefined, localId: string | null | undefined, nameOf: (id: string, p: SyncedPlayer) => string): void {
  const view = mode.renderView
  if (!view || !me || !localId || mode.isPractice) return
  const chip = threatChip(state, me, localId, nameOf)
  if (!chip) return
  const u = mode.cssScale
  // While held, sit above the captor's own name label rather than on it.
  const captor = chip.kind === 'caught' ? state.players.get(me.capturedBy) : undefined
  const anchorId = captor ? me.capturedBy : localId, anchor = captor ?? me
  const at = mode.centerOf(anchorId, anchor), r = (mode.drawnSizes.get(anchorId)?.size ?? anchor.width) / 2 * view.scale
  const sx = canvas.width / 2 + (at.x - view.x) * view.scale, sy = canvas.height / 2 + (at.y - view.y) * view.scale
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.font = `800 ${14 * u}px ${FONT}`
  const w = ctx.measureText(chip.text).width + 22 * u, h = 26 * u
  const top = Math.max(mode.chromeBottom, mode.hudInsets.top) + 8 * u
  const x = Math.max(mode.hudInsets.left + 8 * u, Math.min(canvas.width - mode.hudInsets.right - 8 * u - w, sx - w / 2))
  // Keep the chip off the creature pulling you: when it's above you, sit below your body instead.
  const puller = chip.kind === 'pulled' ? pullerOf(state, me, localId) : null
  const pullerAbove = puller ? mode.centerOf(puller.id, puller.player).y < at.y : false
  const below = Math.min(canvas.height - mode.hudInsets.bottom - h - 8 * u, sy + r + 14 * u)
  const y = pullerAbove ? below : Math.max(top, sy - r - 26 * u - h - 14 * u)
  ctx.fillStyle = 'rgba(7, 19, 31, 0.86)'; roundedRect(ctx, x, y, w, h, h / 2); ctx.fill()
  ctx.strokeStyle = DANGER_COLOR; ctx.lineWidth = 2 * u; ctx.stroke()
  ctx.fillStyle = DANGER_COLOR; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(chip.text, x + w / 2, y + h / 2 + u)
  if (chip.kind === 'caught') {
    // The escape meter: fills with every press, with a small bounce on each one
    const share = Math.max(0, Math.min(1, Number(me.struggle) || 0)), mw = 170 * u, mh = 34 * u
    const beat = Math.max(0, 1 - (performance.now() - mode.wriggledAt) / 120) * .06
    const mx = canvas.width / 2, my = Math.min(canvas.height * .7, sy + r + 46 * u)
    ctx.translate(mx, my); ctx.scale(1 + beat, 1 + beat)
    ctx.fillStyle = 'rgba(7, 19, 31, 0.9)'; roundedRect(ctx, -mw / 2, -mh / 2, mw, mh, mh / 2); ctx.fill()
    if (share > 0) {
      ctx.save(); roundedRect(ctx, -mw / 2, -mh / 2, mw, mh, mh / 2); ctx.clip()
      ctx.fillStyle = '#1f9d8f'; ctx.fillRect(-mw / 2, -mh / 2, mw * share, mh); ctx.restore()
    }
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.5 * u; roundedRect(ctx, -mw / 2, -mh / 2, mw, mh, mh / 2); ctx.stroke()
    ctx.fillStyle = '#ffffff'; ctx.font = `800 ${14 * u}px ${FONT}`
    ctx.fillText('Tap fast to escape!', 0, u)
  }
  ctx.restore()
}
