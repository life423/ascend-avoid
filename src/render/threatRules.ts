import type { SyncedGameState, SyncedPlayer } from '../types/synced'
import { INHALE } from '../../server/constants/combat'
import { canCatch } from '../../server/game/cannon'

/**
 * Pure rules behind the local threat cues (see threatCues.ts). Display only: these read the
 * server's own capture rule (canCatch) and airflow reach, and change nothing for anyone.
 */

/** A hunter catches creatures this many times narrower (the server's INHALE.EAT_RATIO). */
export const CATCH_RATIO = INHALE.EAT_RATIO

/** How far an inhaler's airflow reaches from its mouth, the same length the cone is drawn. */
export function inhaleReach(width: number): number {
  return INHALE.REACH + width * INHALE.REACH_PER_SIZE
}

/**
 * Opacity of the "can catch you" ring: 0 when the creature can't catch you, 1 once you are inside
 * its airflow's reach, fading out smoothly over a band beyond that so rings never pop.
 */
export function predatorAlpha(myWidth: number, otherWidth: number, surfaceDistance: number): number {
  if (!(myWidth > 0) || !canCatch(otherWidth, myWidth)) return 0
  const reach = inhaleReach(otherWidth), fade = reach * .8 + 200
  if (surfaceDistance <= reach) return 1
  return Math.max(0, Math.min(1, 1 - (surfaceDistance - reach) / fade))
}

type Body = Pick<SyncedPlayer, 'x' | 'y' | 'width' | 'height' | 'facing' | 'inhaling' | 'latchTarget' | 'breathingBlocked' | 'state'>

/**
 * Whether `hunter`'s inhale is pulling `prey` bodily: the same geometry as the server's stealWeight
 * (server/systems/inhale.ts), which applies body pull to every creature in the cone, not only the
 * focused latch. In the cone (any part of it, within reach of the mouth), touching its front, or latched.
 */
export function inAirflow(hunter: Body, prey: Body, preyId: string): boolean {
  if (!hunter.inhaling || hunter.breathingBlocked || hunter.state !== 'alive' || prey.state !== 'alive') return false
  if (hunter.latchTarget === preyId) return true
  const fx = Math.cos(hunter.facing), fy = Math.sin(hunter.facing)
  const hx = hunter.x + hunter.width / 2, hy = hunter.y + hunter.height / 2
  const px = prey.x + prey.width / 2, py = prey.y + prey.height / 2, radius = prey.width / 2
  const cx = px - hx, cy = py - hy, centers = Math.hypot(cx, cy)
  if (centers - (hunter.width + prey.width) / 2 <= INHALE.CONTACT_GAP
    && (centers < 1e-6 || (cx * fx + cy * fy) / centers >= Math.cos(INHALE.CONTACT_ARC * Math.PI / 180))) return true
  const dx = px - (hx + fx * hunter.width * .3), dy = py - (hy + fy * hunter.width * .3), d = Math.hypot(dx, dy)
  if (d - radius > inhaleReach(hunter.width)) return false
  if (d <= radius) return true
  const off = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dy * fy) / d)))
  return off <= INHALE.ARC * Math.PI / 180 + Math.asin(Math.min(1, radius / d))
}

/** Which creature that can catch you is pulling you in right now, if any. */
export function pullerOf(state: SyncedGameState, me: SyncedPlayer, localId: string): { id: string; player: SyncedPlayer } | null {
  if (me.state !== 'alive' || me.capturedBy || me.flying || me.spawnProtected) return null
  let found: { id: string; player: SyncedPlayer } | null = null
  state.players.forEach((p, id) => {
    if (found || id === localId || p.capturedBy || p.flying) return
    if (canCatch(p.width, me.width) && inAirflow(p, me, localId)) found = { id, player: p }
  })
  return found
}

export type ThreatChip = { kind: 'pulled' | 'caught'; text: string }

/** The one-line chip above you: being pulled by something that can catch you, or already caught. */
export function threatChip(state: SyncedGameState, me: SyncedPlayer | undefined, localId: string | null | undefined, nameOf: (id: string, p: SyncedPlayer) => string): ThreatChip | null {
  if (!me || !localId || me.state !== 'alive') return null
  if (me.capturedBy) {
    const captor = state.players.get(me.capturedBy)
    return { kind: 'caught', text: captor ? `Caught by ${nameOf(me.capturedBy, captor)}` : 'Caught!' }
  }
  if (me.flying) return null
  return pullerOf(state, me, localId) ? { kind: 'pulled', text: 'Pulled in! Swim sideways' } : null
}
