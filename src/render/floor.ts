import type { MultiplayerMode } from '../modes/MultiplayerMode'
import { SHIFT } from '../../server/constants/gameConstants'
import { FONT, GOLD } from './style'
import { drawCrystal } from './world'
import { GRID, View } from './shared'
import type { SyncedGameState } from '../types/synced'
import { traceArena } from './arenaBoundary'

// The floor of a small violet planet, baked once into a repeating tile (world units).
const TILE = 512
const MAX_SCALED_TILE = 2048
let planetTile: HTMLCanvasElement | null = null
interface FloorArt { pattern: CanvasPattern | null; scaled: HTMLCanvasElement | null; bakedSize: number; lastSize: number }
const floorArt = new WeakMap<CanvasRenderingContext2D, FloorArt>()

function seeded(seed: number): () => number {
    let s = seed | 0
    return () => {
        s = s + 0x6D2B79F5 | 0
        let t = Math.imul(s ^ s >>> 15, 1 | s)
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
        return ((t ^ t >>> 14) >>> 0) / 4294967296
    }
}

function planetFloor(): HTMLCanvasElement | null {
    if (planetTile) return planetTile
    if (typeof document === 'undefined') return null
    const tile = document.createElement('canvas')
    tile.width = tile.height = TILE
    const g = tile.getContext('2d')
    if (!g) return null
    const random = seeded(21)
    g.fillStyle = '#2b2044'
    g.fillRect(0, 0, TILE, TILE)
    // Everything is drawn at each wrap offset so the tile repeats without seams.
    const wrapped = (draw: (dx: number, dy: number) => void) => {
        for (const dx of [-TILE, 0, TILE]) for (const dy of [-TILE, 0, TILE]) draw(dx, dy)
    }
    for (let i = 0; i < 30; i++) {
        const x = random() * TILE, y = random() * TILE, rx = 14 + random() * 52, ry = 8 + random() * 30, a = random() * 3
        const color = random() > 0.5 ? 'rgba(66, 50, 98, 0.22)' : 'rgba(30, 22, 50, 0.26)'
        wrapped((dx, dy) => { g.fillStyle = color; g.beginPath(); g.ellipse(x + dx, y + dy, rx, ry, a, 0, Math.PI * 2); g.fill() })
    }
    for (let i = 0; i < 5; i++) {
        const x = random() * TILE, y = random() * TILE, s = 16 + random() * 30
        wrapped((dx, dy) => {
            g.fillStyle = 'rgba(20, 13, 34, 0.32)'; g.beginPath(); g.ellipse(x + dx, y + dy, s, s * 0.7, 0, 0, Math.PI * 2); g.fill()
            g.strokeStyle = 'rgba(118, 94, 160, 0.22)'; g.lineWidth = 3; g.beginPath(); g.ellipse(x + dx, y + dy, s, s * 0.7, 0, 0.2, 2.9); g.stroke()
        })
    }
    for (let i = 0; i < 60; i++) {
        const x = random() * TILE, y = random() * TILE, r = 1 + random() * 2.6
        const color = random() > 0.6 ? 'rgba(146, 118, 186, 0.45)' : 'rgba(18, 11, 30, 0.45)'
        wrapped((dx, dy) => { g.fillStyle = color; g.beginPath(); g.arc(x + dx, y + dy, r, 0, Math.PI * 2); g.fill() })
    }
    planetTile = tile
    return tile
}

/**
 * Copy the planet tile at its on-screen size. Without graphics acceleration, resampling the
 * pattern over the whole screen every frame was the most expensive part of drawing the arena.
 * Returns false while the camera is zooming, when the size is new every frame.
 */
function drawScaledFloor(ctx: CanvasRenderingContext2D, art: FloorArt, left: number, top: number, right: number, bottom: number): boolean {
    if (!planetTile || !art.pattern) return false
    const m = ctx.getTransform()
    const size = Math.round(TILE * m.a)
    const settled = size === art.lastSize
    art.lastSize = size
    if (size < 1 || size > MAX_SCALED_TILE) return false
    if (art.bakedSize !== size) {
        if (!settled) return false
        art.scaled ??= document.createElement('canvas')
        // Two spare pixels of wrapped art cover the gaps left by rounding each tile's position.
        art.scaled.width = art.scaled.height = size + 2
        const paint = art.scaled.getContext('2d')
        if (!paint) return false
        paint.scale(size / TILE, size / TILE)
        paint.fillStyle = art.pattern
        paint.fillRect(0, 0, TILE * 2, TILE * 2)
        art.bakedSize = size
    }
    if (!art.scaled) return false
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.imageSmoothingEnabled = false
    for (let y = Math.floor(top / TILE) * TILE; y < bottom; y += TILE) {
        for (let x = Math.floor(left / TILE) * TILE; x < right; x += TILE) {
            ctx.drawImage(art.scaled, Math.round(m.e + x * m.a), Math.round(m.f + y * m.d))
        }
    }
    ctx.restore()
    return true
}

/** The arena floor: a planet surface, and the wall around the world */
export function drawFloor(ctx: CanvasRenderingContext2D, state: Pick<SyncedGameState, "worldWidth" | "worldHeight">, view: View) : void {
    const left = Math.max(0, view.x - view.width / 2)
    const right = Math.min(state.worldWidth, view.x + view.width / 2)
    const top = Math.max(0, view.y - view.height / 2)
    const bottom = Math.min(state.worldHeight, view.y + view.height / 2)
    ctx.save()
    ctx.save()
    ctx.beginPath()
    traceArena(ctx, 0, 0, state.worldWidth, state.worldHeight)
    ctx.clip()
    let art = floorArt.get(ctx)
    if (!art) {
        const tile = planetFloor()
        art = { pattern: tile ? ctx.createPattern(tile, 'repeat') : null, scaled: null, bakedSize: 0, lastSize: 0 }
        floorArt.set(ctx, art)
    }
    if (drawScaledFloor(ctx, art, left, top, right, bottom)) {
        // Already painted from the ready-sized tile.
    } else if (art.pattern) {
        ctx.fillStyle = art.pattern
        ctx.fillRect(left, top, right - left, bottom - top)
    } else {
        // The pattern can be unavailable if the browser cannot allocate its tile.
        ctx.fillStyle = '#2b2044'
        ctx.fillRect(left, top, right - left, bottom - top)
        ctx.strokeStyle = 'rgba(201, 189, 230, 0.09)'
        ctx.lineWidth = 1 / view.scale
        ctx.beginPath()
        for (let x = Math.ceil(left / GRID) * GRID; x <= right; x += GRID) {
            ctx.moveTo(x, top)
            ctx.lineTo(x, bottom)
        }
        for (let y = Math.ceil(top / GRID) * GRID; y <= bottom; y += GRID) {
            ctx.moveTo(left, y)
            ctx.lineTo(right, y)
        }
        ctx.stroke()
    }
    ctx.restore()
    // Outside the physical floor is empty space, not a continuation of the stars.
    const viewLeft = view.x - view.width / 2
    const viewTop = view.y - view.height / 2
    const viewRight = view.x + view.width / 2
    const viewBottom = view.y + view.height / 2
    ctx.fillStyle = '#020710'
    ctx.beginPath()
    ctx.rect(viewLeft, viewTop, viewRight - viewLeft, viewBottom - viewTop)
    traceArena(ctx, 0, 0, state.worldWidth, state.worldHeight)
    ctx.fill('evenodd')
    ctx.strokeStyle = 'rgba(67, 165, 195, 0.75)'
    ctx.lineWidth = 2 / view.scale
    ctx.beginPath()
    traceArena(ctx, 0, 0, state.worldWidth, state.worldHeight)
    ctx.stroke()
    ctx.restore()
}

/**
 * The shift on the floor: during the grace period the tiles about to drop away pulse red,
 * faster as time runs out; during the shift they're a dark void. The floor's edge is outlined.
 */
export function drawShiftFloor(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, state: SyncedGameState, view: View, timestamp: number) : void {
    const floor: string = state.floor
    if (!floor) return
    const grid = SHIFT.GRID
    const tile = state.worldWidth / grid
    const grace = state.shiftPhase === 'grace'
    let fill = 'rgba(1, 3, 8, 0.93)'
    if (grace) {
        const left = Math.max(0, Math.min(1, (state.phaseEndsAt - mode.worldNow(state, timestamp)) / SHIFT.GRACE_MS))
        const speed = 4 + (1 - left) * 14
        fill = `rgba(255, 80, 80, ${0.16 + 0.16 * (0.5 + 0.5 * Math.sin((timestamp / 1000) * speed))})`
    }
    const firstCol = Math.max(0, Math.floor((view.x - view.width / 2) / tile))
    const lastCol = Math.min(grid - 1, Math.floor((view.x + view.width / 2) / tile))
    const firstRow = Math.max(0, Math.floor((view.y - view.height / 2) / tile))
    const lastRow = Math.min(grid - 1, Math.floor((view.y + view.height / 2) / tile))
    const isVoid = (row: number, col: number) => row >= 0 && row < grid && col >= 0 && col < grid && floor[row * grid + col] === '0'
    ctx.save()
    ctx.fillStyle = fill
    for (let row = firstRow; row <= lastRow; row++) {
        for (let col = firstCol; col <= lastCol; col++) {
            if (isVoid(row, col)) ctx.fillRect(col * tile, row * tile, tile, tile)
        }
    }
    ctx.strokeStyle = grace ? 'rgba(255, 130, 130, 0.9)' : 'rgba(201, 189, 230, 0.7)'
    ctx.lineWidth = 4
    ctx.setLineDash(grace ? [16, 10] : [])
    ctx.beginPath()
    for (let row = firstRow; row <= lastRow; row++) {
        for (let col = firstCol; col <= lastCol; col++) {
            if (isVoid(row, col)) continue
            const x = col * tile
            const y = row * tile
            if (isVoid(row - 1, col)) { ctx.moveTo(x, y); ctx.lineTo(x + tile, y) }
            if (isVoid(row + 1, col)) { ctx.moveTo(x, y + tile); ctx.lineTo(x + tile, y + tile) }
            if (isVoid(row, col - 1)) { ctx.moveTo(x, y); ctx.lineTo(x, y + tile) }
            if (isVoid(row, col + 1)) { ctx.moveTo(x + tile, y); ctx.lineTo(x + tile, y + tile) }
        }
    }
    ctx.stroke()
    ctx.restore()
}

/** The jackpot crystal: a shadow while it drops, then a big crystal with a ring showing the claim */
export function drawJackpot(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, state: SyncedGameState, localId: string | null, timestamp: number) : void {
    if (!state.jackpotOn) return
    const x = state.jackpotX
    const y = state.jackpotY
    const untilLanding = state.jackpotLandsAt - mode.worldNow(state, timestamp)
    ctx.save()
    if (untilLanding > 0) {
        const fall = 1 - Math.min(1, untilLanding / (SHIFT.DROP_MS * 1.5))
        ctx.fillStyle = `rgba(0, 0, 0, ${0.2 + 0.35 * fall})`
        ctx.beginPath()
        ctx.ellipse(x, y + 16, 20 + 30 * fall, 8 + 12 * fall, 0, 0, Math.PI * 2)
        ctx.fill()
        drawCrystal(ctx, x, y - (1 - fall) * 160, 30)
        ctx.restore()
        return
    }
    drawCrystal(ctx, x, y, 30 * (1 + 0.06 * Math.sin(timestamp / 150)))
    if (state.jackpotProgress > 0) {
        ctx.strokeStyle = state.jackpotHolder === localId ? GOLD : '#ffffff'
        ctx.lineWidth = 5
        ctx.beginPath()
        ctx.arc(x, y, 44, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * state.jackpotProgress)
        ctx.stroke()
    }
    ctx.font = `700 16px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.fillStyle = GOLD
    ctx.fillText(`+${SHIFT.JACKPOT_VALUE}`, x, y - 40)
    ctx.restore()
}
