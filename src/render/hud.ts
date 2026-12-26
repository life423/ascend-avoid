import { knockoutText, wrapText } from '../ui/knockoutCause'
import type { MultiplayerMode } from '../modes/MultiplayerMode'
import { visibleName } from '../core/NameSafety'
import { describeLife } from '../core/LifeRecord'
import { stickerLine } from '../core/StickerBook'
import { WORLD } from '../../server/constants/gameConstants'
import { COMPACT, FONT, GOLD, HUD, HUD_FONT, drawCrown, hudPanel, roundedRect } from './style'
import { drawCreature } from './creatures'
import { speciesFor } from './species'
import { PLAYER_COLORS } from '../../server/constants/gameConstants'
import { JOIN_NOTICE_MS } from './shared'
import type { SyncedGameState, SyncedPlayer } from '../types/synced'
import { formatGems } from '../utils/score'
import { HudBackingFade, clearTextSpot, textSpots, hudFocus, hudObstruction, hudTextAlpha, type HudRect } from './hudReadability'

const backingFades = new WeakMap<MultiplayerMode, Map<string, HudBackingFade>>()
/** How much of a panel's glass and text to show right now, so it never hides your own creature. */
export function panelFade(mode: MultiplayerMode, canvas: HTMLCanvasElement, me: SyncedPlayer | undefined, key: string, rect: HudRect): { glass: number; text: number } {
    let fades = backingFades.get(mode)
    if (!fades) { fades = new Map(); backingFades.set(mode, fades) }
    let fade = fades.get(key)
    if (!fade) { fade = new HudBackingFade(); fades.set(key, fade) }
    mode.hudRects.set(key, rect)
    const view = mode.renderView, position = mode.predicted ?? me
    const focus = me?.state === 'alive' && !me.capturedBy && !me.flying && view && position
        ? hudFocus(canvas.width / 2 + (position.x + me.width / 2 - view.x) * view.scale,
            canvas.height / 2 + (position.y + me.height / 2 - view.y) * view.scale,
            me.width, mode.localFacing, view.scale, Boolean(me.inhaling), mode.cssScale) : []
    const glass = fade.update(hudObstruction(rect, focus, mode.cssScale), performance.now())
    return { glass, text: hudTextAlpha(glass, (me?.width ?? 0) * (view?.scale ?? 1), mode.cssScale) }
}

/** Draws the glass, then sets the alpha for the panel's text. Call between save and restore. */
function readablePanel(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, me: SyncedPlayer | undefined, key: string, rect: HudRect, radius: number): void {
    const { glass, text } = panelFade(mode, canvas, me, key, rect)
    ctx.save(); ctx.globalAlpha *= glass
    hudPanel(ctx, rect.x, rect.y, rect.width, rect.height, radius)
    ctx.restore()
    ctx.globalAlpha *= text
}

/** Dark outlines keep the retained information legible even over a bright creature. */
function readableText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, pixel: number): void {
    ctx.save(); ctx.strokeStyle = HUD.outline; ctx.lineJoin = 'round'; ctx.lineWidth = 2.5 * pixel
    ctx.strokeText(text, x, y); ctx.fillText(text, x, y); ctx.restore()
}

/** The big banner for hits you caused: it pops in, holds, and fades */
export function drawBanner(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) : void {
    if (!mode.banner) return
    const age = performance.now() - mode.banner.at
    if (age > 1700) {
        mode.banner = null
        return
    }
    const phone = COMPACT.matches || mode.controls?.touchDevice
    // Phones skip the banners for hits, which have their own burst; breaking free has no other sign
    if (phone && !mode.banner.onPhones) return
    const pop = age < 160 ? 1.35 - (age / 160) * 0.35 : 1
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = age > 1350 ? Math.max(0, 1 - (age - 1350) / 350) : 1
    // Below the round clock and its theme, which stay readable
    const clock = mode.multiplayerManager?.getState()?.roundsOn && !mode.isPractice ? (mode.hudRects.has('goal') ? 120 : 90) : 0
    const u = phone ? mode.cssScale : 1
    // On a phone, a hit's banner stays up out of the way of who you hit
    const spot = phone ? mode.banner.high ? { x: canvas.width / 2, y: canvas.height * .3 } : phoneBannerSpot(mode, canvas) : { x: canvas.width / 2, y: Math.max(mode.hudInsets.top, mode.chromeBottom) + 24 + clock }
    ctx.translate(spot.x, spot.y)
    ctx.scale(pop, pop)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    const fit = (text: string, weight: number, size: number): void => {
        ctx.font = `${weight} ${size}px ${FONT}`
        const scale = Math.min(1, (canvas.width - 32) / (Math.max(1, ctx.measureText(text).width) * pop))
        ctx.font = `${weight} ${size * scale}px ${FONT}`
    }
    fit(mode.banner.title, 900, Math.round(phone ? 25 * u : Math.min(34, canvas.width / 14)))
    ctx.lineWidth = 6 * u
    ctx.strokeStyle = 'rgba(5, 12, 24, 0.85)'
    ctx.strokeText(mode.banner.title, 0, 0)
    ctx.fillStyle = GOLD
    ctx.fillText(mode.banner.title, 0, 0)
    if (mode.banner.sub) {
        fit(mode.banner.sub, 800, Math.round(phone ? 13 * u : Math.min(15, canvas.width / 28)))
        ctx.lineWidth = 4 * u
        ctx.strokeText(mode.banner.sub, 0, (phone ? 23 : 30) * u)
        ctx.fillStyle = '#ffffff'
        ctx.fillText(mode.banner.sub, 0, (phone ? 23 : 30) * u)
    }
    ctx.restore()
}

/** Just under you on a phone, or above you when a thumb control or the bottom edge is in the way. */
function phoneBannerSpot(mode: MultiplayerMode, canvas: HTMLCanvasElement): { x: number; y: number } {
    const u = mode.cssScale, view = mode.renderView, me = mode.multiplayerManager?.getLocalPlayer(), at = mode.predicted ?? me
    if (!view || !me || !at) return { x: canvas.width / 2, y: canvas.height * .35 }
    const sx = canvas.width / 2 + (at.x + me.width / 2 - view.x) * view.scale
    const sy = canvas.height / 2 + (at.y + me.height / 2 - view.y) * view.scale
    const radius = me.width / 2 * view.scale
    const below = Math.min(canvas.height * .7, sy + radius + 56 * u), above = sy - radius - 66 * u
    const obstacles = mode.phoneObstacles(canvas), height = 74 * u
    // The banner's two lines sit around a point a little under its title
    const spot = clearTextSpot(textSpots(sx, below >= sy + radius + 40 * u ? below + 12 * u : null, above + 12 * u, height, canvas.height, obstacles), 230 * u, height, canvas.width, 8 * u, obstacles)
    return { x: spot.x, y: spot.y - 12 * u }
}

/** A chip at the top: a shift coming up, its grace period, or how long until the arena returns */
export function drawShiftChip(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, state: SyncedGameState, timestamp: number) : void {
    // Arena shifts switched off: no countdown, no warnings
    if (!state.shiftsOn) return
    const left = Math.max(0, Math.ceil((state.phaseEndsAt - mode.worldNow(state, timestamp)) / 1000))
    let text = ''
    if (state.shiftPhase === 'grace') text = `New floor! Get on it · ${left}`
    else if (state.shiftPhase === 'shift') text = `Arena returns in ${left}`
    else if (left <= 10) text = `Arena shift in ${left}`
    if (!text) return
    const urgent = state.shiftPhase === 'grace'
    // On narrow screens the chip sits below the leaderboard
    const y = canvas.width < 560 ? 30 + Math.min(6, state.players.size) * 18 : 12
    ctx.save()
    ctx.font = `700 ${urgent ? 15 : 13}px ${FONT}`
    const width = ctx.measureText(text).width + 32
    ctx.fillStyle = urgent ? 'rgba(120, 20, 20, 0.85)' : 'rgba(20, 12, 40, 0.82)'
    roundedRect(ctx, (canvas.width - width) / 2, y, width, 30, 15)
    ctx.fill()
    ctx.strokeStyle = urgent ? 'rgba(255, 130, 130, 0.9)' : 'rgba(255, 209, 102, 0.85)'
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, canvas.width / 2, y + 15)
    ctx.restore()
}

/** "Traffic incoming 3" just before a traffic wave */
export function drawTrafficChip(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, state: SyncedGameState, timestamp: number) : void {
    if (state.trafficWave !== 'warning') return
    const left = Math.max(1, Math.ceil((state.waveAt - mode.worldNow(state, timestamp)) / 1000))
    const text = `Traffic incoming ${left}`
    const y = canvas.width < 560 ? 30 + Math.min(6, state.players.size) * 18 : 12
    ctx.save()
    ctx.font = `700 14px ${FONT}`
    const width = ctx.measureText(text).width + 32
    ctx.fillStyle = 'rgba(60, 38, 5, 0.85)'
    roundedRect(ctx, (canvas.width - width) / 2, y, width, 30, 15)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 196, 64, 0.9)'
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, canvas.width / 2, y + 15)
    ctx.restore()
}

/** The top five by gems, top left, with you added below if you're further down */
export function drawLeaderboard(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, _canvas: HTMLCanvasElement, state: SyncedGameState, localId: string | null, leaderId: string | null) : void {
    const ranked: { id: string; name: string; gems: number }[] = []
    state.players.forEach((player: SyncedPlayer, id: string) => {
        const name = mode.isPractice && id !== localId ? player.name : visibleName(id, String(player.name), id === localId)
        ranked.push({ id, name, gems: player.gems })
    })
    ranked.sort((a, b) => b.gems - a.gems)
    const compact = COMPACT.matches
    const top = _canvas.clientHeight < 500 ? 1 : compact ? 3 : 5
    const rows = ranked.slice(0, top).map((entry, index) => ({ ...entry, rank: index + 1 }))
    const mine = ranked.findIndex((entry) => entry.id === localId)
    const apart = mine >= top
    const me = ranked[mine]
    if (apart && me) rows.push({ ...me, rank: mine + 1 })
    // Sizes in screen points on phones, so it lines up with everything else there
    const u = compact ? mode.cssScale : 1
    const x = mode.hudInsets.left + (compact ? 10 : 12) * u
    const width = (compact ? 136 : 212) * u
    const y = compact ? mode.hudInsets.top + 52 * u : Math.max(mode.hudInsets.top + 12, mode.chromeLeft < x + width + 12 ? mode.chromeBottom + 12 : 0)
    const rowHeight = (compact ? 21 : 26) * u
    const gapForYou = apart ? 7 * u : 0
    const rowsHeight = rows.length * rowHeight + 10 * u + gapForYou
    ctx.save()
    readablePanel(mode, ctx, _canvas, localId ? state.players.get(localId) : undefined, 'leaderboard', { x, y, width, height: rowsHeight }, 14 * u)
    ctx.font = `600 ${(compact ? 12 : 14.5) * u}px ${HUD_FONT}`
    ctx.textBaseline = 'middle'
    let rowY = y + 5 * u + rowHeight / 2
    rows.forEach((row, index) => {
        const isLocal = row.id === localId
        if (apart && index === rows.length - 1) {
            // You, further down: set apart by a line
            ctx.strokeStyle = 'rgba(255, 209, 102, 0.3)'
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(x + 8 * u, rowY - rowHeight / 2 + 3 * u)
            ctx.lineTo(x + width - 8 * u, rowY - rowHeight / 2 + 3 * u)
            ctx.stroke()
            rowY += gapForYou
        }
        if (isLocal) {
            // Your row: a soft gold band
            ctx.fillStyle = HUD.youRow
            roundedRect(ctx, x + 4 * u, rowY - rowHeight / 2 + 1 * u, width - 8 * u, rowHeight - 2 * u, (rowHeight - 2 * u) / 2)
            ctx.fill()
        }
        if (row.id === leaderId) {
            drawCrown(ctx, x + 14 * u, rowY + 4 * u, 12 * u)
        } else {
            ctx.fillStyle = HUD.muted
            ctx.textAlign = 'center'
            readableText(ctx, String(row.rank), x + 14 * u, rowY, u)
        }
        const nameX = x + 27 * u
        ctx.fillStyle = isLocal ? HUD.you : HUD.text
        ctx.textAlign = 'left'
        const score = formatGems(row.gems)
        const scoreWidth = Math.max(25 * u, ctx.measureText(score).width)
        const nameWidth = Math.max(10 * u, width - (nameX - x) - scoreWidth - 18 * u)
        let name = row.name
        if (ctx.measureText(name).width > nameWidth) {
            while (name.length && ctx.measureText(`${name}…`).width > nameWidth) name = name.slice(0, -1)
            name += '…'
        }
        readableText(ctx, name, nameX, rowY, u)
        ctx.fillStyle = isLocal ? HUD.you : GOLD
        ctx.textAlign = 'right'
        readableText(ctx, score, x + width - 9 * u, rowY, u)
        rowY += rowHeight
    })
    ctx.restore()
}

/** Phones and tablets: score above the leaderboard, opposite the labeled menu. */
export function drawTopBar(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, _state: SyncedGameState, me: SyncedPlayer) : void {
    const u = mode.cssScale
    if (canvas.clientWidth < 300 || (canvas.clientHeight < 500 && me.capturedBy)) return
    ctx.save()
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    const top = mode.hudInsets.top + 10 * u
    // The score
    const label = 'Score'
    const gems = me?.gems ?? 0
    const value = formatGems(gems)
    const pillHeight = 34 * u
    const pillWidth = 132 * u
    const pillX = mode.hudInsets.left + 10 * u
    readablePanel(mode, ctx, canvas, me, 'score', { x: pillX, y: top, width: pillWidth, height: pillHeight }, pillHeight / 2)
    ctx.font = `600 ${12.5 * u}px ${HUD_FONT}`
    ctx.fillStyle = HUD.text
    readableText(ctx, label, pillX + 14 * u, top + pillHeight / 2, u)
    ctx.font = `700 ${19 * u}px ${HUD_FONT}`
    ctx.fillStyle = GOLD
    ctx.textAlign = 'right'
    readableText(ctx, value, pillX + pillWidth - 14 * u, top + pillHeight / 2 + 1 * u, u)
    ctx.restore()
}

/** Recent notices at the top right, newest first, fading out */
export function drawNotices(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) : void {
    const now = performance.now()
    mode.notices = mode.notices.filter((notice) => now - notice.at < JOIN_NOTICE_MS)
    if (COMPACT.matches || mode.controls?.touchDevice) return
    let y = Math.max(mode.hudInsets.top + 12, mode.chromeBottom + 12)
    const phase = mode.multiplayerManager?.getState()?.surgePhase
    if (phase === 'warning' || phase === 'active') y += 54 * mode.cssScale
    ctx.save()
    for (const notice of [...mode.notices].reverse()) {
        ctx.globalAlpha = Math.min(1, (JOIN_NOTICE_MS - (now - notice.at)) / 500)
        ctx.font = `${notice.strong ? 700 : 600} ${notice.strong ? 14 : 13}px ${FONT}`
        // Leave room for the leaderboard on the left
        const width = Math.min(canvas.width - mode.hudInsets.left - mode.hudInsets.right - 150, ctx.measureText(notice.text).width + 28)
        ctx.fillStyle = notice.strong ? 'rgba(60, 40, 0, 0.85)' : 'rgba(5, 12, 24, 0.75)'
        roundedRect(ctx, canvas.width - mode.hudInsets.right - width - 12, y, width, 26, 13)
        ctx.fill()
        ctx.fillStyle = notice.strong ? GOLD : '#ffffff'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(notice.text, canvas.width - mode.hudInsets.right - width / 2 - 12, y + 13, width - 20)
        y += 32
    }
    ctx.restore()
}

export function drawKnockedOut(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) : void {
    const me=mode.multiplayerManager?.getLocalPlayer();
    if(me?.state==='spawning'){drawMessage(mode,ctx,canvas,'Joining the arena','Finding clear space…');return}
    const elapsed = mode.knockedOutAt === null ? 0 : performance.now() - mode.knockedOutAt
    const seconds = Math.ceil((WORLD.RESPAWN_DELAY_MS - elapsed) / 1000)
    // The credit and the knockout can land a frame or two apart, in either order
    const cause = mode.knockoutCause
    const credited = cause !== null && mode.knockedOutAt !== null && Math.abs(cause.at - mode.knockedOutAt) < 1500
    const text = knockoutText(cause, credited)
    const life = mode.lifeRecord.last
    const summary = life ? describeLife(life) : null
    const countdown = seconds > 0 ? `Back in ${seconds}` : 'Finding clear space…'
    // What you hit and one short tip sit between the countdown and the life summary.
    const lines = [text.detail, text.tip, summary?.line].filter((line): line is string => !!line)
    const gold = new Set<number>()
    // Last line: a new best or a sticker earned in that life (gold), else the next sticker goal, else your best.
    // The sticker book keeps the records, so the card stays as short as it was.
    if (summary && life?.newBest) { lines.push(summary.best); gold.add(lines.length - 1) }
    const sticker = mode.isPractice ? null : stickerLine(mode.stickers)
    if (sticker && mode.stickers.lifeEarned.length) { lines.push(sticker); gold.add(lines.length - 1) }
    else if (!life?.newBest) {
        const fallback = sticker ?? summary?.best
        if (fallback) lines.push(fallback)
    }
    drawMessage(mode, ctx, canvas, text.title, countdown, lines, gold)
}

/** Dim the screen and show a centered title and subtitle */
export function drawMessage(_mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, title: string, subtitle: string, details: string[] = [], highlight: ReadonlySet<number> | boolean = false) : void {
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    // A plum dim and a glass card, with your own critter (dazed after a knockout) above the title
    const me = _mode.multiplayerManager?.getLocalPlayer()
    ctx.fillStyle = 'rgba(14, 8, 30, 0.62)'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    // Shrink a long title (like one with a long player name) to fit, rather than squashing it
    let titleSize = Math.round(Math.min(canvas.height * 0.09, canvas.width * 0.1))
    ctx.font = `700 ${titleSize}px ${HUD_FONT}`
    let titleWidth = ctx.measureText(title).width
    if (titleWidth > canvas.width * 0.86) {
        titleSize = Math.floor((titleSize * canvas.width * 0.86) / titleWidth)
        ctx.font = `700 ${titleSize}px ${HUD_FONT}`
        titleWidth = ctx.measureText(title).width
    }
    const lineSize = Math.max(13, Math.round(canvas.height * 0.026))
    const subtitleSize = Math.max(13, Math.round(canvas.height * 0.03))
    // Long lines (a knockout tip on a narrow phone) wrap at word breaks rather than squashing.
    // Wrap before sizing the card, so it holds however many rows they take.
    let lineRows = 0
    const lines = details.map((line, index) => {
        const gold = typeof highlight === 'boolean' ? highlight && index === details.length - 1 : highlight.has(index)
        const font = `${gold ? 700 : 500} ${lineSize}px ${FONT}`
        ctx.font = font
        const parts = wrapText(line, canvas.width * 0.86, text => ctx.measureText(text).width)
        lineRows += 1.9 + 1.3 * (parts.length - 1)
        return { parts, gold, font }
    })
    const critter = me ? Math.round(Math.min(titleSize * 1.6, canvas.height * 0.11)) : 0
    const titleY = canvas.height * 0.45
    const cardTop = titleY - titleSize * 0.8 - (critter ? critter * 1.2 : 0) - lineSize
    const cardBottom = canvas.height * 0.55 + lineSize * (lineRows + 1.5)
    const cardWidth = Math.min(canvas.width * 0.94, Math.max(titleWidth + titleSize * 1.4, canvas.height * 0.6))
    ctx.fillStyle = HUD.glass
    roundedRect(ctx, (canvas.width - cardWidth) / 2, cardTop, cardWidth, cardBottom - cardTop, Math.min(32, titleSize * 0.5))
    ctx.fill()
    ctx.strokeStyle = HUD.rim
    ctx.lineWidth = Math.max(1.5, canvas.height * 0.003)
    ctx.stroke()
    if (me && critter) {
        drawCreature(ctx, canvas.width / 2, cardTop + lineSize * 0.6 + critter * 0.6, critter, PLAYER_COLORS[me.playerIndex % PLAYER_COLORS.length],
            Math.PI / 2, performance.now(), '', false, 0, me.state !== 'alive', null, speciesFor(me.playerIndex))
    }
    ctx.font = `700 ${titleSize}px ${HUD_FONT}`
    ctx.fillStyle = GOLD
    ctx.fillText(title, canvas.width / 2, titleY, canvas.width * 0.9)
    // The countdown sits in a gold pill
    ctx.font = `700 ${subtitleSize}px ${HUD_FONT}`
    const pillWidth = ctx.measureText(subtitle).width + subtitleSize * 1.6, pillHeight = subtitleSize * 1.75
    ctx.fillStyle = 'rgba(255, 209, 102, 0.16)'
    roundedRect(ctx, (canvas.width - pillWidth) / 2, canvas.height * 0.55 - pillHeight / 2, pillWidth, pillHeight, pillHeight / 2)
    ctx.fill()
    ctx.strokeStyle = HUD.rim
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.fillStyle = HUD.text
    ctx.fillText(subtitle, canvas.width / 2, canvas.height * 0.55, canvas.width * 0.9)
    // Optional lines under the countdown: how that life went, then the best on this device
    let row = 0
    for (const { parts, gold, font } of lines) {
        ctx.fillStyle = gold ? GOLD : 'rgba(255, 255, 255, 0.7)'
        ctx.font = font
        parts.forEach((part, partIndex) => {
            row += partIndex === 0 ? 1.9 : 1.3
            ctx.fillText(part, canvas.width / 2, canvas.height * 0.55 + lineSize * row, canvas.width * 0.9)
        })
    }
    ctx.restore()
}

/** Contextual aiming hint for the captor; no captive minigame or interior overlay. */
export function drawCapturePrompt(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, state: SyncedGameState, me: SyncedPlayer | undefined, timestamp: number): void {
    if (!me || me.state !== 'alive') return
    const u = mode.cssScale
    const now = mode.worldNow(state, timestamp)
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0)
    if (me.gulping && !COMPACT.matches) {
        ctx.fillStyle = GOLD; ctx.textAlign = 'center'; ctx.font = `700 ${13 * u}px ${FONT}`
        ctx.fillText(`Aim, then tap FIRE · ${Math.max(0, (me.gulpEndsAt - now) / 1000).toFixed(1)}s`, canvas.width / 2, canvas.height - mode.hudInsets.bottom - 68 * u)
    }
    ctx.restore()
}
