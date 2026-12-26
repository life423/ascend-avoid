import { panelFade } from './hud'
import type { MultiplayerMode } from '../modes/MultiplayerMode'
import { GEMS, PLAYER_COLORS, RELIC, SHIFT } from '../../server/constants/gameConstants'
import { COMPACT, FONT, GOLD, drawCrown, roundedRect } from './style'
import { View } from './shared'
import type { SyncedGameState, SyncedPlayer, SyncedTurbine } from '../types/synced'
import { weaponRecipe } from './weaponStyle'
import { allWeapons, weaponProfile } from '../../server/game/weaponKit'
import { arenaCornerRadius } from '../../server/game/arenaBoundary'
import { ownsWeapon, ownershipStroke, ownershipShield, WEAPON_OWNERSHIP } from './weaponOwnership'
import { traceArena } from './arenaBoundary'
import { blackHoleLook, drawBlackHoleMarker } from './blackHoleStyle'
import { RELIC_STYLE, relicCometSeconds } from './relicComet'

const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null

function weaponMarker(ctx: CanvasRenderingContext2D, x: number, y: number, kind: string, own: boolean, charging = false, unit = 1): void {
    ctx.save(); ctx.translate(x, y); ctx.scale(unit, unit); ctx.fillStyle = '#1a1030';
    ctx.strokeStyle = kind === 'pulsar' ? '#dfa4ff' : weaponProfile(kind).color; ctx.lineWidth = 1.5;
    if (charging) ctx.setLineDash([2, 2]);
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
    if (kind === 'pulsar') {
        ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, 1.5, 0, Math.PI * 2); ctx.stroke();
    } else if (kind === 'pinwheel') {
        ctx.beginPath(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 5, Math.sin(a) * 5); } ctx.stroke();
    } else if (weaponProfile(kind).orbit) {
        ctx.strokeRect(-2, -4, 4, 8); ctx.strokeRect(-6, -2, 3, 4); ctx.strokeRect(3, -2, 3, 4);
    } else {
        ctx.beginPath(); ctx.moveTo(-4, 4); ctx.lineTo(0, -5); ctx.lineTo(4, 4); ctx.closePath(); ctx.stroke();
    }
    if (own) {
        ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ownershipStroke(ctx, WEAPON_OWNERSHIP.mint, 2, 1);
        ownershipShield(ctx, 6.5, 6.5, 6);
    }
    ctx.restore();
}

export function minimapLayout(mode: MultiplayerMode, canvas: HTMLCanvasElement, state: SyncedGameState) {
    const compact = COMPACT.matches, u = compact ? mode.cssScale : 1
    const size = compact ? (canvas.clientHeight < 500 ? 84 : Math.min(128, Math.max(96, canvas.clientWidth * .27))) * u
        : Math.round(Math.min(150, Math.max(84, Math.min(canvas.width, canvas.height) * .24)))
    const scale = size / Math.max(state.worldWidth, state.worldHeight)
    const width = state.worldWidth * scale, height = state.worldHeight * scale
    const dockX = canvas.width - width - mode.hudInsets.right - 26 * u
    const dockY = mode.hudInsets.top + 10 * u
    const x = compact ? dockX + 8 * u : canvas.width - width - mode.hudInsets.right - 12
    const bottomDock = !compact && !mode.controls?.touchDevice
    const y = compact ? dockY + 62 * u : bottomDock ? canvas.height - height - mode.hudInsets.bottom - 12 : Math.max(mode.hudInsets.top + 76, mode.chromeBottom + 24)
    return { x, y, width, height, scale, u, bottomDock }
}

/** The whole world in a corner: everyone in it, and the part your screen shows */
export function drawMinimap(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, state: SyncedGameState, view: View, localId: string | null, leaderId: string | null) : void {
    const { x, y, width, height, scale, u } = minimapLayout(mode, canvas, state)
    mode.minimapBottom = y + height
    ctx.save()
    const solid = ctx.globalAlpha * (COMPACT.matches ? panelFade(mode, canvas, localId ? state.players.get(localId) : undefined, 'minimap', { x, y, width, height }).text : 1)
    ctx.globalAlpha = solid
    // One arena-shaped surface; a second panel frame makes the small map feel boxed in.
    ctx.lineWidth = 1.25 * u
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.45)'
    ctx.beginPath()
    traceArena(ctx, x, y, width, height, arenaCornerRadius(state.worldWidth, state.worldHeight) * scale)
    ctx.fillStyle = 'rgba(28, 18, 50, 0.9)'
    ctx.fill()
    ctx.stroke()
    // The camera can reach the wall; keep its viewport outline inside the rounded map.
    ctx.save()
    ctx.clip()
    if (state.floor) {
        // The (new) floor: the void is dark, or red while it's still coming
        const tile = width / SHIFT.GRID
        ctx.fillStyle = state.shiftPhase === 'grace' ? 'rgba(255, 90, 90, 0.35)' : 'rgba(0, 0, 0, 0.75)'
        for (let i = 0; i < state.floor.length; i++) {
            if (state.floor[i] === '0') ctx.fillRect(x + (i % SHIFT.GRID) * tile, y + Math.floor(i / SHIFT.GRID) * tile, tile, tile)
        }
    }
    const maxPlayerWidth = Math.min(state.worldWidth, state.worldHeight) * GEMS.SIZE_MAX_SHARE
    const dotRadius = (player: SyncedPlayer) => 2 + 6 * Math.min(1, player.width / maxPlayerWidth) ** .6
    // Physical footprints sit below the map symbols.
    ctx.save()
    ctx.globalAlpha *= .55
    ctx.lineWidth = u
    state.players.forEach((player, sessionId) => {
        if (player.state !== 'alive' || player.capturedBy || player.flying) return
        const radius = player.width * scale / 2
        if (radius <= dotRadius(player) + 1.5 * u) return
        const center = mode.centerOf(sessionId, player)
        ctx.strokeStyle = sessionId === localId ? '#ffffff' : PLAYER_COLORS[player.playerIndex % PLAYER_COLORS.length]
        ctx.beginPath()
        ctx.arc(x + center.x * scale, y + center.y * scale, radius, 0, Math.PI * 2)
        ctx.stroke()
    })
    ctx.restore()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
    ctx.strokeRect(
        x + (view.x - view.width / 2) * scale,
        y + (view.y - view.height / 2) * scale,
        view.width * scale,
        view.height * scale
    )
    ctx.restore()
    // Landmark rings sit below player dots so an approaching player never disappears beneath one.
    const worldTime = mode.worldNow(state, performance.now())
    state.blackHoles?.forEach(hole => {
        if (state.floor && state.floor[Math.floor(hole.y / state.worldHeight * SHIFT.GRID) * SHIFT.GRID + Math.floor(hole.x / state.worldWidth * SHIFT.GRID)] !== '1') return
        drawBlackHoleMarker(ctx, x + hole.x * scale, y + hole.y * scale, hole, blackHoleLook(hole, worldTime), u)
    })
    state.players.forEach((player: SyncedPlayer, sessionId: string) => {
        if (player.state !== 'alive') return
        const isLocal = sessionId === localId
        const center = mode.centerOf(sessionId, player)
        const mx = x + center.x * scale, my = y + center.y * scale
        const markerRadius = dotRadius(player)
        ctx.fillStyle = isLocal ? '#ffffff' : PLAYER_COLORS[player.playerIndex % PLAYER_COLORS.length]
        ctx.beginPath()
        ctx.arc(mx, my, markerRadius, 0, Math.PI * 2)
        ctx.fill()
        if (sessionId === leaderId) {
            drawCrown(ctx, mx, my - markerRadius - 2, 10)
        }
    })
    state.turbines?.forEach((turbine: SyncedTurbine) => {
        // Turbines: a ring, with a tick for where the intake points (gold while one is about to switch on)
        const tx = x + turbine.x * scale
        const ty = y + turbine.y * scale
        ctx.strokeStyle = turbine.phase === 'warning' ? 'rgba(255, 209, 102, 0.95)' : 'rgba(160, 220, 255, 0.95)'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(tx, ty, 3.5, 0, Math.PI * 2)
        ctx.moveTo(tx, ty)
        ctx.lineTo(tx + Math.cos(turbine.intake) * 7, ty + Math.sin(turbine.intake) * 7)
        ctx.stroke()
    })
    if (state.surgePhase === 'warning'  || state.surgePhase === 'active') {
        ctx.strokeStyle = GOLD
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(x + state.surgeX * scale, y + state.surgeY * scale, 7, 0, Math.PI * 2)
        ctx.stroke()
    }
    if (state.jackpotOn) {
        // The jackpot has a distinct gold diamond.
        const jx = x + state.jackpotX * scale
        const jy = y + state.jackpotY * scale
        ctx.fillStyle = GOLD
        ctx.beginPath()
        ctx.moveTo(jx, jy - 5)
        ctx.lineTo(jx + 4, jy)
        ctx.lineTo(jx, jy + 5)
        ctx.lineTo(jx - 4, jy)
        ctx.closePath()
        ctx.fill()
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
    for (const w of allWeapons(state)) {
        if (w.phase === 'waiting') continue;
        const own = ownsWeapon(w, localId), locked = Boolean(w.owner && !own);
        // A newcomer's map leaves out loose parts they haven't started collecting. Built weapons, which can
        // hit anyone, and every hazard and creature stay on it.
        if (w.phase === 'parts' && !own && mode.newcomer) continue;
        ctx.globalAlpha = solid * (locked ? .3 : 1);
        if (w.phase === 'parts') {
            const letters = weaponRecipe(w.kind).letters;
            ctx.font = `800 8px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            const markers = Array.from(w.parts).map(p => ({ part: p, x: x + p.x * scale, y: y + p.y * scale, rawX: x + p.x * scale, rawY: y + p.y * scale }));
            if (own) for (let pass = 0; pass < 8; pass++) for (let i = 0; i < markers.length; i++) for (let j = i + 1; j < markers.length; j++) {
                const a = markers[i], b = markers[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
                if (d >= 15) continue;
                const nx = d > .01 ? dx / d : Math.cos(j * 2), ny = d > .01 ? dy / d : Math.sin(j * 2), shift = (15 - d) / 2;
                a.x = Math.max(x + 7, Math.min(x + width - 7, a.x - nx * shift));
                a.y = Math.max(y + 7, Math.min(y + height - 7, a.y - ny * shift));
                b.x = Math.max(x + 7, Math.min(x + width - 7, b.x + nx * shift));
                b.y = Math.max(y + 7, Math.min(y + height - 7, b.y + ny * shift));
            }
            for (const { part, x: px, y: py, rawX, rawY } of markers) {
                if (own) {
                    ctx.strokeStyle = '#80fff1'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(rawX, rawY); ctx.lineTo(px, py); ctx.stroke();
                }
                ctx.fillStyle = '#1a1030'; ctx.strokeStyle = own ? '#80fff1' : '#c1cbdc'; ctx.lineWidth = own ? 2 : 1;
                ctx.beginPath(); ctx.arc(px, py, own ? 6 : 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                if (own && part.carriedBy !== localId) { ctx.fillStyle = '#80fff1'; ctx.fillText(letters[part.kind], px, py); }
            }
            if (!w.owner && (w.kind === 'pinwheel' || w.kind === 'pulsar')) weaponMarker(ctx, x + w.x * scale, y + w.y * scale, w.kind, false, false, u);
        } else {
            const wx = x + w.x * scale, wy = y + w.y * scale;
            weaponMarker(ctx, wx, wy, w.kind, own, w.phase === 'charging', u);
        }
    }
    ctx.globalAlpha = solid;
    drawRelicMapMarkers(ctx, state, x, y, scale, u, worldTime, localId)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.restore()
}

function drawRelicMapMarkers(ctx: CanvasRenderingContext2D, state: SyncedGameState, x: number, y: number, scale: number, unit: number, now: number, localId: string | null): void {
    const relic = state.relic, comet = state.relicComet
    const local = localId ? state.players.get(localId) : undefined
    const canHaul = local?.state === 'alive' && !local.isBot && local.width >= RELIC.MIN_WIDTH && !local.relicCometReady && !local.spawnProtected &&
        !local.flying && !local.capturedBy && !local.breathingBlocked && local.injuredUntil <= now
    const showRelic = relic?.phase === 'towed' || (relic?.phase === 'available' && canHaul)
    if (!showRelic && (!comet || comet.phase === 'idle')) return
    ctx.save()
    ctx.beginPath()
    traceArena(ctx, x, y, state.worldWidth * scale, state.worldHeight * scale, arenaCornerRadius(state.worldWidth, state.worldHeight) * scale)
    ctx.clip()
    ctx.lineWidth = 1.5 * unit
    if (showRelic) {
        if (relic.relayX > 0 && relic.relayY > 0) {
            const relayX = x + relic.relayX * scale, relayY = y + relic.relayY * scale
            ctx.beginPath()
            ctx.arc(relayX, relayY, 5.5 * unit, 0, Math.PI * 2)
            ctx.strokeStyle = RELIC_STYLE.relay
            ctx.stroke()
        }
        const rx = x + relic.x * scale, ry = y + relic.y * scale, r = 5 * unit
        ctx.beginPath()
        ctx.moveTo(rx - .5 * r, ry - .9 * r)
        ctx.lineTo(rx + .6 * r, ry - .8 * r)
        ctx.lineTo(rx + r, ry)
        ctx.lineTo(rx + .45 * r, ry + .9 * r)
        ctx.lineTo(rx - .6 * r, ry + .8 * r)
        ctx.lineTo(rx - r, ry)
        ctx.closePath()
        ctx.fillStyle = RELIC_STYLE.ink
        ctx.strokeStyle = RELIC_STYLE.relic
        ctx.fill()
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(rx - .35 * r, ry + .15 * r)
        ctx.lineTo(rx + .35 * r, ry - .15 * r)
        ctx.stroke()
    }
    if (comet?.phase === 'inbound' || comet?.phase === 'impact') {
        const cx = x + comet.x * scale, cy = y + comet.y * scale
        const r = Math.max(7 * unit, RELIC.OUTER_RADIUS * scale)
        ctx.strokeStyle = RELIC_STYLE.danger
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.moveTo(cx - 2.5 * unit, cy)
        ctx.lineTo(cx + 2.5 * unit, cy)
        ctx.moveTo(cx, cy - 2.5 * unit)
        ctx.lineTo(cx, cy + 2.5 * unit)
        ctx.stroke()
        const pulseAge = now - (comet.impactAt - RELIC.WARNING_MS)
        if (comet.phase === 'inbound' && !reducedMotion?.matches && pulseAge >= 0 && pulseAge < 420) {
            const progress = pulseAge / 420
            ctx.globalAlpha *= .7 * (1 - progress)
            ctx.lineWidth = unit
            ctx.beginPath()
            ctx.arc(cx, cy, r + (2 + 4 * progress) * unit, 0, Math.PI * 2)
            ctx.stroke()
        }
    }
    ctx.restore()
}

/** A short warning anchored to the map, clear of the arena center and touch controls. */
export function drawCometInbound(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, state: SyncedGameState, timestamp: number): void {
    const comet = state.relicComet
    if (comet?.phase !== 'inbound') return
    const map = minimapLayout(mode, canvas, state)
    const unit = mode.cssScale
    const height = 25 * unit
    const width = Math.min(148 * unit, canvas.width - mode.hudInsets.left - mode.hudInsets.right - 20 * unit)
    const x = Math.max(mode.hudInsets.left + 10 * unit, map.x + map.width - width)
    const y = map.bottomDock ? map.y - height - 8 * unit : map.y + map.height + 7 * unit
    if (width <= 30 * unit || y < mode.hudInsets.top || y + height > canvas.height - mode.hudInsets.bottom) return
    // Edge projectile arrows use this boundary to stay clear of the top-right dock.
    if (!map.bottomDock) mode.minimapBottom = Math.max(mode.minimapBottom, y + height)
    const text = `Comet inbound · ${relicCometSeconds(comet.impactAt, mode.worldNow(state, timestamp))}`
    ctx.save()
    roundedRect(ctx, x, y, width, height, height / 2)
    ctx.fillStyle = '#201922'
    ctx.strokeStyle = RELIC_STYLE.caution
    ctx.lineWidth = unit
    ctx.fill()
    ctx.stroke()
    ctx.font = `700 ${11 * unit}px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffe2db'
    ctx.fillText(text, x + width / 2, y + height / 2, width - 16 * unit)
    ctx.restore()
}
