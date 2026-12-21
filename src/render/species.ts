/**
 * Player species (cosmic critters): each player colour belongs to a species with its own silhouette.
 *
 * The art is cosmetic only. Collisions, inhaling and growth still use the one circle the
 * server knows about, so every body is drawn to fill that circle, and ears, fins and tails
 * poke out by a fifth of the radius at most. Faces (eyes, blush, mouth, cracks) stay in
 * creatures.ts, so every state works on every species without extra art.
 *
 * Shapes are authored in an "upright" frame of unit radius: +y is the face (the front,
 * where the creature is heading) and -y is the back. The renderer rotates that frame so
 * +y points along the facing, which keeps "which way is it looking" readable from any side.
 */

export const SPECIES = ['burr', 'pounce', 'zap', 'sprout', 'bloop', 'rocky', 'lotl', 'finn', 'owlet', 'bolt',
    'glim', 'hop', 'squib', 'orbit', 'kit', 'nebby'] as const
export type Species = typeof SPECIES[number]

/** One species per entry of PLAYER_COLORS, matched by hue. Later near-duplicate colours repeat a species. */
const BY_COLOR_INDEX: readonly Species[] = [
    'burr', 'pounce', 'zap', 'sprout', 'bloop', 'rocky', 'lotl', 'finn', 'owlet', 'bolt',
    'glim', 'hop', 'squib', 'orbit', 'kit', 'burr', 'nebby', 'orbit', 'bloop', 'rocky',
    'sprout', 'bolt', 'glim', 'kit', 'pounce', 'zap', 'bolt',
]

export function speciesFor(playerIndex: number): Species {
    const i = Math.abs(Math.floor(Number(playerIndex) || 0))
    return BY_COLOR_INDEX[i % BY_COLOR_INDEX.length] ?? 'bloop'
}

/** The furthest any part of a species reaches, in body radii (for sprite bounds and culling). */
export const CRITTER_REACH = 1.32

function hexRgb(color: string): [number, number, number] {
    const hex = color.replace('#', '')
    const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex
    const n = parseInt(full.slice(0, 6), 16)
    return Number.isFinite(n) ? [n >> 16 & 255, n >> 8 & 255, n & 255] : [200, 200, 200]
}
function mix(color: string, to: number, k: number): string {
    return `rgb(${hexRgb(color).map((v) => Math.round(v + (to - v) * k)).join(',')})`
}
const lighten = (c: string, k: number) => mix(c, 255, k)
const darken = (c: string, k: number) => mix(c, 0, k)
const PINK_INNER = '#ffb3cc'

/** The body outline. Every shape covers most of the unit circle. */
export function traceCritterBody(ctx: CanvasRenderingContext2D, species: Species): void {
    ctx.beginPath()
    switch (species) {
        case 'bloop': {
            ctx.moveTo(-.95, .5)
            ctx.bezierCurveTo(-1.02, -.55, -.55, -1, 0, -1)
            ctx.bezierCurveTo(.55, -1, 1.02, -.55, .95, .5)
            for (let i = 0; i < 4; i++) {
                const a = .95 - i * .475, b = a - .475
                ctx.quadraticCurveTo((a + b) / 2, .98, b, .55)
            }
            break
        }
        case 'pounce':
            ctx.moveTo(-.9, -.45); ctx.lineTo(-.84, -1.1); ctx.lineTo(-.36, -.74); ctx.lineTo(.36, -.74)
            ctx.lineTo(.84, -1.1); ctx.lineTo(.9, -.45)
            ctx.bezierCurveTo(1.05, .2, .95, .88, 0, .88); ctx.bezierCurveTo(-.95, .88, -1.05, .2, -.9, -.45)
            break
        case 'burr': {
            const n = 11
            for (let i = 0; i <= n * 2; i++) {
                const a = -Math.PI / 2 + i * Math.PI / n, d = i % 2 ? .84 : 1.06
                const x = Math.cos(a) * d, y = Math.sin(a) * d
                if (i === 0) ctx.moveTo(x, y)
                else {
                    const m = -Math.PI / 2 + (i - .5) * Math.PI / n
                    ctx.quadraticCurveTo(Math.cos(m) * .98, Math.sin(m) * .98, x, y)
                }
            }
            break
        }
        case 'zap': {
            for (let i = 0; i <= 10; i++) {
                const a = Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? .8 : 1.08
                const x = Math.cos(a) * d, y = Math.sin(a) * d
                if (i === 0) ctx.moveTo(x, y)
                else {
                    const m = Math.PI / 2 + (i - .5) * Math.PI / 5
                    ctx.quadraticCurveTo(Math.cos(m) * 1.02, Math.sin(m) * 1.02, x, y)
                }
            }
            break
        }
        case 'sprout':
            ctx.moveTo(0, -.98)
            ctx.bezierCurveTo(.62, -.98, .98, -.4, .96, .2); ctx.bezierCurveTo(.94, .72, .5, .96, 0, .96)
            ctx.bezierCurveTo(-.5, .96, -.94, .72, -.96, .2); ctx.bezierCurveTo(-.98, -.4, -.62, -.98, 0, -.98)
            break
        case 'rocky': {
            const pts = [[0, -1], [.55, -.86], [.92, -.5], [1.0, .05], [.86, .6], [.42, .95], [-.18, .98], [-.7, .74], [-.98, .26], [-.95, -.32], [-.6, -.84]]
            pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
            break
        }
        case 'lotl': ctx.ellipse(0, .04, .97, .84, 0, 0, Math.PI * 2); break
        case 'finn':
            ctx.moveTo(0, .98)
            ctx.bezierCurveTo(-.62, .98, -.86, .36, -.8, -.2); ctx.bezierCurveTo(-.74, -.7, -.32, -.86, 0, -.86)
            ctx.bezierCurveTo(.32, -.86, .74, -.7, .8, -.2); ctx.bezierCurveTo(.86, .36, .62, .98, 0, .98)
            break
        case 'owlet':
            ctx.moveTo(-.86, -.5); ctx.lineTo(-.78, -1.12); ctx.lineTo(-.4, -.84)
            ctx.quadraticCurveTo(0, -.98, .4, -.84); ctx.lineTo(.78, -1.12); ctx.lineTo(.86, -.5)
            ctx.bezierCurveTo(1.02, .16, .86, .94, 0, .94); ctx.bezierCurveTo(-.86, .94, -1.02, .16, -.86, -.5)
            break
        case 'bolt':
            if (typeof ctx.roundRect === 'function') ctx.roundRect(-.9, -.9, 1.8, 1.8, .5)
            else ctx.arc(0, 0, .95, 0, Math.PI * 2)
            break
        case 'nebby': {
            const n = 9
            for (let i = 0; i < n; i++) {
                const a = i * Math.PI * 2 / n, b = (i + 1) * Math.PI * 2 / n, m = (a + b) / 2
                if (i === 0) ctx.moveTo(Math.cos(a) * .86, Math.sin(a) * .86)
                ctx.quadraticCurveTo(Math.cos(m) * 1.16, Math.sin(m) * 1.16, Math.cos(b) * .86, Math.sin(b) * .86)
            }
            break
        }
        case 'squib': {
            ctx.moveTo(-.86, -.2)
            ctx.bezierCurveTo(-.9, .6, -.5, .98, 0, .98); ctx.bezierCurveTo(.5, .98, .9, .6, .86, -.2)
            const xs = [.86, .45, .05, -.4, -.86]
            for (let i = 0; i < 4; i++) {
                const a = xs[i], b = xs[i + 1], m = (a + b) / 2
                ctx.quadraticCurveTo(a, -.95, m, -.98)
                ctx.quadraticCurveTo(b, -.95, b, -.2 - (i < 3 ? .18 : 0))
            }
            break
        }
        default: ctx.arc(0, 0, .94, 0, Math.PI * 2)
    }
    ctx.closePath()
}

/** Parts behind the body: ears, tails, gills, antennae. */
function drawBehind(ctx: CanvasRenderingContext2D, species: Species, color: string): void {
    const paint = (fill: string) => { ctx.fillStyle = fill; ctx.fill(); ctx.stroke() }
    switch (species) {
        case 'hop':
            for (const s of [-1, 1]) {
                ctx.save(); ctx.translate(s * .32, -.55); ctx.rotate(s * .16)
                ctx.beginPath(); ctx.ellipse(0, -.22, .19, .43, 0, 0, Math.PI * 2); paint(color)
                ctx.beginPath(); ctx.ellipse(0, -.24, .09, .3, 0, 0, Math.PI * 2); ctx.fillStyle = PINK_INNER; ctx.fill()
                ctx.restore()
            }
            break
        case 'pounce':
            ctx.beginPath(); ctx.moveTo(.8, .55); ctx.bezierCurveTo(1.22, .55, 1.28, 0, 1.08, -.12)
            ctx.bezierCurveTo(1, -.18, .95, -.05, 1.04, 0); ctx.bezierCurveTo(1.1, .3, .95, .42, .78, .38); ctx.closePath(); paint(color)
            break
        case 'kit':
            ctx.beginPath(); ctx.moveTo(-.3, -.8); ctx.quadraticCurveTo(-.1, -1.32, .35, -1.28); ctx.quadraticCurveTo(.12, -1.08, .3, -.82); ctx.closePath(); paint('#ffd166')
            for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * .9, -.32); ctx.lineTo(s * .86, -1.05); ctx.lineTo(s * .42, -.78); ctx.closePath(); paint(color) }
            break
        case 'finn':
            ctx.beginPath(); ctx.moveTo(0, -.75); ctx.lineTo(-.42, -1.18); ctx.quadraticCurveTo(0, -1.02, .42, -1.18); ctx.closePath(); paint(lighten(color, .2))
            ctx.beginPath(); ctx.moveTo(.74, -.3); ctx.quadraticCurveTo(1.22, -.05, .76, .32); ctx.closePath(); paint(lighten(color, .2))
            break
        case 'lotl':
            for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
                ctx.save(); ctx.translate(s * .8, -.3 + k * .22); ctx.rotate(s * (-.6 + k * .45))
                ctx.beginPath(); ctx.ellipse(s * .22, 0, .28, .09, 0, 0, Math.PI * 2); paint('#ff9cc8'); ctx.restore()
            }
            break
        case 'bloop':
            for (const s of [-1, 1]) {
                ctx.beginPath(); ctx.moveTo(s * .3, -.9); ctx.quadraticCurveTo(s * .36, -1.06, s * .55, -1.1); ctx.stroke()
                ctx.beginPath(); ctx.arc(s * .57, -1.1, .09, 0, Math.PI * 2); paint('#c8fff6')
            }
            break
        case 'sprout':
            ctx.beginPath(); ctx.moveTo(0, -.92); ctx.lineTo(0, -1.08); ctx.stroke()
            for (const s of [-1, 1]) {
                ctx.beginPath(); ctx.moveTo(0, -1.06); ctx.quadraticCurveTo(s * .08, -1.32, s * .42, -1.3); ctx.quadraticCurveTo(s * .38, -1.06, 0, -1.06); paint('#9be36b')
            }
            break
        case 'glim':
            for (const s of [-1, 1]) {
                ctx.beginPath(); ctx.ellipse(s * .62, -.62, .36, .2, s * -.7, 0, Math.PI * 2)
                ctx.fillStyle = 'rgba(225,245,255,.75)'; ctx.fill(); ctx.stroke()
            }
            ctx.beginPath(); ctx.arc(0, -.98, .26, 0, Math.PI * 2); paint('#fff3a6')
            break
        case 'owlet':
            for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * .9, .1, .2, .38, s * .2, 0, Math.PI * 2); paint(darken(color, .15)) }
            break
        case 'bolt':
            ctx.beginPath(); ctx.moveTo(0, -.88); ctx.lineTo(0, -1.12); ctx.stroke()
            ctx.beginPath(); ctx.arc(0, -1.16, .1, 0, Math.PI * 2); paint('#ff6b6b')
            for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * .92, 0, .14, 0, Math.PI * 2); paint('#c9d3dd') }
            break
        case 'orbit': {
            ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, 1.18, .3, -.32, Math.PI, Math.PI * 2)
            const w = ctx.lineWidth; ctx.lineWidth = w * 2.6; ctx.stroke(); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = w * 1.4; ctx.stroke(); ctx.restore()
            break
        }
    }
}

/** Parts in front of the body: inner ears, feet, the front half of a ring, spots. */
function drawInFront(ctx: CanvasRenderingContext2D, species: Species, color: string): void {
    switch (species) {
        case 'hop':
            for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * .42, .95, .24, .12, 0, 0, Math.PI * 2); ctx.fillStyle = lighten(color, .3); ctx.fill(); ctx.stroke() }
            break
        case 'pounce': case 'kit': case 'owlet':
            ctx.fillStyle = species === 'owlet' ? lighten(color, .35) : PINK_INNER
            for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * .76, -.62); ctx.lineTo(s * .76, -.9); ctx.lineTo(s * .52, -.72); ctx.closePath(); ctx.fill() }
            break
        case 'orbit': {
            ctx.fillStyle = darken(color, .2)
            for (const [x, y, r] of [[-.35, -.42, .12], [.42, -.2, .09], [-.55, .02, .07]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill() }
            ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, 1.18, .3, -.32, 0, Math.PI)
            const w = ctx.lineWidth; ctx.lineWidth = w * 2.6; ctx.stroke(); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = w * 1.4; ctx.stroke(); ctx.restore()
            break
        }
        case 'rocky':
            for (const [x, y, a] of [[-.5, -.55, -.5], [.55, -.45, .6], [.05, -.78, 0]]) {
                ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.beginPath(); ctx.moveTo(0, -.2); ctx.lineTo(.1, 0); ctx.lineTo(0, .12); ctx.lineTo(-.1, 0); ctx.closePath()
                ctx.fillStyle = '#d4fff6'; ctx.fill(); ctx.stroke(); ctx.restore()
            }
            break
        case 'sprout': case 'finn': {
            ctx.fillStyle = species === 'finn' ? lighten(color, .3) : darken(color, .2)
            const spots = [[-.5, -.45, .1], [-.2, -.65, .07], [.4, -.55, .09], [.6, -.2, .06], [-.65, -.1, .06]]
            for (const [x, y, r] of spots) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill() }
            break
        }
        case 'nebby':
            ctx.fillStyle = 'rgba(255,255,255,.35)'
            for (const [x, y, r] of [[-.45, -.5, .18], [.3, -.62, .14], [.6, -.2, .1]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill() }
            break
        case 'zap':
            ctx.fillStyle = 'rgba(255,255,255,.4)'
            ctx.beginPath(); ctx.moveTo(-.1, -.7); ctx.lineTo(.12, -.42); ctx.lineTo(-.02, -.4); ctx.lineTo(.1, -.15); ctx.lineTo(-.14, -.44); ctx.lineTo(0, -.46); ctx.closePath(); ctx.fill()
            break
    }
}

/** Paint one critter body (no face) in the upright unit frame. */
function paintBody(ctx: CanvasRenderingContext2D, species: Species, color: string, unitLine: number): void {
    const line = darken(color, .5)
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = line; ctx.lineWidth = unitLine
    drawBehind(ctx, species, color)
    traceCritterBody(ctx, species)
    ctx.fillStyle = color
    ctx.fill()
    // An inner rim of shade and a lighter face patch: both look the same at any rotation.
    ctx.save()
    traceCritterBody(ctx, species)
    ctx.clip()
    ctx.strokeStyle = darken(color, .16); ctx.lineWidth = .3
    traceCritterBody(ctx, species); ctx.stroke()
    ctx.fillStyle = lighten(color, .36)
    ctx.beginPath(); ctx.ellipse(0, .4, .6, .5, 0, 0, Math.PI * 2); ctx.fill()
    ctx.restore()
    ctx.strokeStyle = line; ctx.lineWidth = unitLine
    traceCritterBody(ctx, species); ctx.stroke()
    drawInFront(ctx, species, color)
}

// Bodies are baked once per species, colour and size tier, then stamped and rotated each frame.
interface Sprite { canvas: HTMLCanvasElement; radius: number }
const sprites = new Map<string, Sprite>()
const SPRITE_LIMIT = 48
const TIERS = [64, 160, 320, 640]

function bodySprite(species: Species, color: string, pixels: number): Sprite | null {
    const tier = TIERS.find((t) => pixels <= t) ?? TIERS[TIERS.length - 1]
    const key = `${species}|${color}|${tier}`
    const hit = sprites.get(key)
    if (hit) {
        sprites.delete(key); sprites.set(key, hit) // most recently used last
        return hit
    }
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    const side = Math.ceil(tier * CRITTER_REACH) + 4
    canvas.width = canvas.height = side
    const paint = canvas.getContext('2d')
    if (!paint) return null
    const radius = tier / 2
    paint.translate(side / 2, side / 2)
    paint.scale(radius, radius)
    // About the same outline weight the circle art used, never thinner than 1.5 px.
    paint.lineWidth = Math.max(1.5 / radius, .075)
    paintBody(paint, species, color, paint.lineWidth)
    if (sprites.size >= SPRITE_LIMIT) {
        const oldest = sprites.keys().next()
        if (!oldest.done) sprites.delete(oldest.value)
    }
    const sprite = { canvas, radius }
    sprites.set(key, sprite)
    return sprite
}

/**
 * Draw a critter body centred on (x, y) with diameter `size`, its face toward `facing`.
 * `fullness` (0 to 1) widens the cheeks while it holds a captive.
 */
export function drawCritterBody(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string,
    facing: number, fullness: number, species: Species): void {
    const r = size / 2
    const transform = ctx.getTransform()
    const pixels = size * Math.max(.001, Math.hypot(transform.a, transform.b))
    const sprite = bodySprite(species, color, pixels)
    drawContactShadow(ctx, x, y, r)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(facing - Math.PI / 2)
    if (fullness > 0) ctx.scale(1 + .16 * fullness, 1)
    if (sprite) {
        const side = r * sprite.canvas.width / sprite.radius
        ctx.drawImage(sprite.canvas, -side / 2, -side / 2, side, side)
    } else {
        ctx.scale(r, r)
        paintBody(ctx, species, color, Math.max(1.5 / r, .075))
    }
    ctx.restore()
    drawGloss(ctx, x, y, r)
}

export function drawContactShadow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    // A soft contact shadow, kept in world space so the light never turns with the body.
    ctx.fillStyle = 'rgba(8, 4, 20, 0.32)'
    ctx.beginPath(); ctx.ellipse(x + r * .08, y + r * .18, r * 1.02, r * .96, 0, 0, Math.PI * 2); ctx.fill()
}

export function drawGloss(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    // A gloss highlight that stays top-left whichever way the critter turns.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)'
    ctx.beginPath(); ctx.ellipse(x - r * .44, y - r * .5, r * .17, r * .09, -.7, 0, Math.PI * 2); ctx.fill()
}

// Paint directly into the combined body/face sprite. Lighting stays in world space.
export function bakeBody(ctx: CanvasRenderingContext2D, center: number, radius: number, species: Species, color: string): void {
    ctx.save()
    ctx.translate(center, center)
    ctx.rotate(-Math.PI / 2)
    ctx.scale(radius, radius)
    paintBody(ctx, species, color, Math.max(1.5 / radius, .075))
    ctx.restore()
}
