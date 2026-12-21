import type { Breath } from '../core/OnlineControls'
import { drawInjury } from './injury'
import type { InjuryVisual } from './injury'
import { bakeBody, drawContactShadow, drawCritterBody, drawGloss } from './species'
import type { Species } from './species'

/** A coordinate moved by `distance` between `low` and `high`, bouncing off the ends (how balls move) */
export function bounce(position: number, distance: number, low: number, high: number): number {
    const span = high - low
    if (span <= 0) return low
    let p = (position - low + distance) % (2 * span)
    if (p < 0) p += 2 * span
    return low + (p > span ? 2 * span - p : p)
}

/** Where the mouth sits: this share of the body's width out from its center, along its facing (the server's own figure: see inhale.ts) */
const MOUTH_OFFSET = 0.3

/** The mouth's center for a creature drawn at (x, y) with this size, facing this way */
export function mouthOf(x: number, y: number, size: number, facing: number): { x: number; y: number } {
    return { x: x + Math.cos(facing) * size * MOUTH_OFFSET, y: y + Math.sin(facing) * size * MOUTH_OFFSET }
}

// Healthy, idle faces are just rigid rotations of the same art. Reuse the
// raster for small bodies on every browser instead of filling and stroking its paths every frame.
const idleCreatures = new Map<string, HTMLCanvasElement>()
const IDLE_SPRITE_CACHE_LIMIT = 32
const IDLE_SPRITE_SIZE = 256
const IDLE_SPRITE_BODY = 234

function drawIdleCreature(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, facing: number, species: Species | null): boolean {
    const key = species ? `${species}|${color}` : color
    let image = idleCreatures.get(key)
    if (!image) {
        image = document.createElement('canvas')
        image.width = image.height = IDLE_SPRITE_SIZE
        const paint = image.getContext('2d')
        if (!paint) return false
        const center = IDLE_SPRITE_SIZE / 2
        const diameter = IDLE_SPRITE_BODY * (species ? .75 : 1)
        if (species) bakeBody(paint, center, diameter / 2, species, color)
        else drawClassicBody(paint, center, center, diameter, color, 0, 0)
        drawFace(paint, center, center, diameter, 0, 0, '', false, 0, false, null)
        // The arena palette is fixed. Bound memory even if a new color is added elsewhere.
        if (idleCreatures.size >= IDLE_SPRITE_CACHE_LIMIT) {
            const oldest = idleCreatures.keys().next()
            if (!oldest.done) idleCreatures.delete(oldest.value)
        }
        idleCreatures.set(key, image)
    }
    const side = size * IDLE_SPRITE_SIZE / (IDLE_SPRITE_BODY * (species ? .75 : 1))
    if (species) drawContactShadow(ctx, x, y, size / 2)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(facing)
    ctx.drawImage(image, -side / 2, -side / 2, side, side)
    ctx.restore()
    if (species) drawGloss(ctx, x, y, size / 2)
    return true
}

/**
 * A creature with eyes toward where it faces, so everyone can see which side is its back.
 * With a species it is drawn as that cosmic critter; without one, as the classic round body.
 */
export function drawCreature(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, facing: number, timestamp = 0, mouth = '', inhaling = false, cheeks = 0, dizzy = false, injury:InjuryVisual|null=null, species: Species | null = null): void {
    if (size >= 20 && size <= 176 && typeof document !== 'undefined' && !mouth && !inhaling && !cheeks && !dizzy && !injury
        && drawIdleCreature(ctx, x, y, size, color, facing, species)) return
    drawCreaturePaths(ctx, x, y, size, color, facing, timestamp, mouth, inhaling, cheeks, dizzy, injury, species)
}

function drawCreaturePaths(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, facing: number, timestamp: number, mouth: string, inhaling: boolean, cheeks: number, dizzy: boolean, injury: InjuryVisual | null, species: Species | null = null): void {
    const fullness = Math.max(0, Math.min(1, cheeks))
    if (species) drawCritterBody(ctx, x, y, size, color, facing, fullness, species)
    else drawClassicBody(ctx, x, y, size, color, facing, fullness)
    if(injury)drawInjury(ctx,x,y,size,color,facing,injury)
    drawFace(ctx, x, y, size, facing, timestamp, mouth, inhaling, fullness, dizzy, injury)
}

/** The original round body with a white rim (cheek bulges included). */
function drawClassicBody(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, facing: number, fullness: number): void {
    const r = size / 2
    ctx.fillStyle = color
    ctx.beginPath()
    if (fullness > 0) {
        // One continuous silhouette: two soft cheek bulges, with no seams across the face.
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(facing)
        ctx.scale(r, r)
        ctx.moveTo(-1, 0)
        ctx.bezierCurveTo(-1, -0.552, -0.552, -1, 0, -1)
        ctx.bezierCurveTo(0.22, -1 - 0.22 * fullness, 0.63, -0.91 - 0.28 * fullness, 0.74, -0.67 - 0.06 * fullness)
        ctx.bezierCurveTo(0.91, -0.5, 1, -0.28, 1, 0)
        ctx.bezierCurveTo(1, 0.28, 0.91, 0.5, 0.74, 0.67 + 0.06 * fullness)
        ctx.bezierCurveTo(0.63, 0.91 + 0.28 * fullness, 0.22, 1 + 0.22 * fullness, 0, 1)
        ctx.bezierCurveTo(-0.552, 1, -1, 0.552, -1, 0)
        ctx.closePath()
        ctx.restore()
    } else ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'
    ctx.lineWidth = Math.max(1.5, size * 0.06)
    ctx.stroke()
}

/** Eyes, blush, mouth and held bomb: shared by every body, so every state works on every species. */
function drawFace(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, facing: number, timestamp: number, mouth: string, inhaling: boolean, fullness: number, dizzy: boolean, injury: InjuryVisual | null): void {
    const r = size / 2
    const fx = Math.cos(facing)
    const fy = Math.sin(facing)
    if (fullness > 0) {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(facing)
        for (const side of [-1, 1]) {
            // Blush sits outside the eye circles, even on the smallest creature.
            ctx.fillStyle = `rgba(255, 153, 153, ${0.32 * fullness})`
            ctx.beginPath()
            ctx.ellipse(r * 0.22, side * r * 0.81, r * 0.22, r * 0.105, side * 0.15, 0, Math.PI * 2)
            ctx.fill()
            ctx.strokeStyle = `rgba(255, 255, 255, ${0.65 * fullness})`
            ctx.lineWidth = Math.max(1, size * 0.012)
            ctx.lineCap = 'round'
            ctx.beginPath()
            ctx.ellipse(r * 0.24, side * r * 0.82, r * 0.28, r * 0.19, 0, side < 0 ? Math.PI * 1.15 : Math.PI * 0.15, side < 0 ? Math.PI * 1.65 : Math.PI * 0.65)
            ctx.stroke()
        }
        ctx.restore()
    }
    // A small curved mouth reads as a face; the airflow carries the inhale effect.
    const m = mouthOf(x, y, size, facing)
    if (inhaling || fullness > 0) {
        ctx.save()
        ctx.translate(m.x, m.y)
        ctx.rotate(facing)
        ctx.strokeStyle = 'rgba(24, 47, 61, 0.8)'
        ctx.lineWidth = Math.max(1.2, size * 0.012)
        ctx.lineCap = 'round'
        const pulse = fullness > 0 ? 0.7 : 1 + 0.06 * Math.sin(timestamp / 100)
        ctx.beginPath()
        ctx.moveTo(r * 0.04, -r * 0.12 * pulse)
        ctx.quadraticCurveTo(r * 0.17, 0, r * 0.04, r * 0.12 * pulse)
        ctx.stroke()
        ctx.restore()
    } else if (mouth === 'critter') {
        // A wild critter peeking out of the mouth, ready to spit
        const bx = x + fx * r * 0.8
        const by = y + fy * r * 0.8
        ctx.fillStyle = '#ffd27a'
        ctx.beginPath()
        ctx.arc(bx, by, r * 0.3, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = 'rgba(10, 14, 26, 0.55)'
        ctx.lineWidth = Math.max(1, size * 0.025)
        ctx.stroke()
        ctx.fillStyle = '#151a2b'
        for (const side of [-1, 1]) {
            ctx.beginPath()
            ctx.arc(bx + fx * r * 0.08 - fy * r * 0.1 * side, by + fy * r * 0.08 + fx * r * 0.1 * side, Math.max(1, r * 0.05), 0, Math.PI * 2)
            ctx.fill()
        }
    } else if (mouth) {
        // A bomb held in the mouth (sparking if its fuse is running)
        const bx = x + fx * r * 0.82
        const by = y + fy * r * 0.82
        ctx.fillStyle = '#23262f'
        ctx.beginPath()
        ctx.arc(bx, by, r * 0.32, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)'
        ctx.lineWidth = Math.max(1, size * 0.03)
        ctx.stroke()
        if (mouth === 'lit' && Math.sin(timestamp / 60) > 0) {
            ctx.fillStyle = '#ffb347'
            ctx.beginPath()
            ctx.arc(bx + fx * r * 0.3, by + fy * r * 0.3, Math.max(2.5, r * 0.12), 0, Math.PI * 2)
            ctx.fill()
        }
    }
    const closing = injury ? Math.min(1, injury.remaining / 750) : 0;
    const worried = dizzy ? 0 : closing * closing * (3 - 2 * closing);
    for (const side of [-1, 1]) {
        const ex = x + fx * r * 0.42 - fy * r * 0.36 * side
        const ey = y + fy * r * 0.42 + fx * r * 0.36 * side
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.arc(ex, ey, r * (.26 + .02 * worried), 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = 'rgba(16, 21, 31, 0.55)'
        ctx.lineWidth = Math.max(1, size * 0.025)
        ctx.stroke()
        ctx.fillStyle = '#10151f'
        ctx.beginPath()
        if (dizzy) {
            // Spiral pupils stay inside the whites; the face remains readable.
            const spin = timestamp / 180 + side
            for (let i = 0; i <= 36; i++) {
                const t = i / 36
                const a = spin + t * Math.PI * 3.6
                const px = ex + Math.cos(a) * r * 0.18 * t
                const py = ey + Math.sin(a) * r * 0.18 * t
                if (i === 0) ctx.moveTo(px, py)
                else ctx.lineTo(px, py)
            }
            ctx.strokeStyle = '#35405b'
            ctx.lineWidth = Math.max(1, size * 0.018)
            ctx.lineCap = 'round'
            ctx.stroke()
        } else {
            ctx.arc(ex, ey, r * 0.13, 0, Math.PI * 2)
            ctx.fill()
        }
        if (injury && !dizzy) {
            const transform = ctx.getTransform();
            const u = injury.pixelRatio / Math.max(.001, Math.hypot(transform.a, transform.b));
            ctx.save(); ctx.translate(ex, ey); ctx.rotate(facing);
            ctx.globalAlpha *= worried;
            ctx.strokeStyle = '#493f4b'; ctx.lineWidth = Math.max(1.2 * u, size * .015); ctx.lineCap = 'round';
            // Raised inner brows sit outside the eye whites; the pupils remain unobscured.
            ctx.beginPath(); ctx.moveTo(-r * .19, side * r * .27);
            ctx.quadraticCurveTo(-r * .34, side * r * .23, -r * .36, side * r * .04);
            ctx.stroke(); ctx.restore();
        }
    }

}

/** A wind halo and orbiting sparks make a brief stun readable around the body. */
export function drawDizzy(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, timestamp: number): void {
    const u = 1 / Math.max(0.001, Math.abs(ctx.getTransform().a))
    const radius = size / 2 + 10 * u
    ctx.save()
    ctx.strokeStyle = 'rgba(172, 231, 244, 0.65)'
    ctx.lineWidth = 2 * u
    ctx.lineCap = 'round'
    const spin = timestamp / 210
    for (let i = 0; i < 3; i++) {
        const a = spin + i * Math.PI * 2 / 3
        ctx.beginPath()
        ctx.arc(x, y, radius, a + 0.2, a + 0.9)
        ctx.stroke()
        const sx = x + Math.cos(a) * radius
        const sy = y + Math.sin(a) * radius
        const star = (3.5 + 0.6 * Math.sin(timestamp / 70 + i)) * u
        ctx.fillStyle = '#ffe29b'
        ctx.beginPath()
        ctx.moveTo(sx, sy - star * 1.5)
        ctx.quadraticCurveTo(sx + star * 0.3, sy - star * 0.3, sx + star * 1.2, sy)
        ctx.quadraticCurveTo(sx + star * 0.3, sy + star * 0.3, sx, sy + star * 1.5)
        ctx.quadraticCurveTo(sx - star * 0.3, sy + star * 0.3, sx - star * 1.2, sy)
        ctx.quadraticCurveTo(sx - star * 0.3, sy - star * 0.3, sx, sy - star * 1.5)
        ctx.fill()
    }
    ctx.restore()
}

/**
 * Your breath around your creature: draining while you inhale (blue, then amber, then flashing red
 * when it's nearly gone), and refilling while you catch it, with little puffs rising
 */
export function drawBreath(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, breath: Breath, timestamp: number): void {
    if (breath.phase === 'ready') return
    const r = size / 2 + 8
    const start = -Math.PI / 2
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.stroke()
    if (breath.phase === 'inhaling') {
        const left = breath.left
        ctx.strokeStyle =
            left > 0.5 ? 'rgba(160, 230, 255, 0.95)' : left > 0.25 ? 'rgba(255, 209, 102, 0.95)' : `rgba(255, 107, 107, ${0.7 + 0.3 * Math.sin(timestamp / 60)})`
        ctx.beginPath()
        ctx.arc(x, y, r, start, start + Math.PI * 2 * Math.max(0.01, left))
        ctx.stroke()
    } else {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(x, y, r, start, start + Math.PI * 2 * Math.max(0.01, breath.back))
        ctx.stroke()
        // Catching your breath: little puffs rising
        for (let i = 0; i < 3; i++) {
            const t = (timestamp / 700 + i / 3) % 1
            ctx.fillStyle = `rgba(220, 235, 255, ${0.5 * (1 - t)})`
            ctx.beginPath()
            ctx.arc(x + (i - 1) * size * 0.18, y - size / 2 - 10 - t * 16, 2.5 + t * 2.5, 0, Math.PI * 2)
            ctx.fill()
        }
    }
    ctx.restore()
}

/** The shell outlines the collision circle. A translucent wake trails the braced creature. */
export function drawProjectile(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, heading: number, missile: boolean): void {
    const r = size / 2
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(heading)
    ctx.scale(r, r)
    if (missile) {
        const mist = ctx.createLinearGradient(-2.5, 0, -.55, 0)
        mist.addColorStop(0, 'rgba(166,219,245,0)')
        mist.addColorStop(.55, 'rgba(166,219,245,.24)')
        mist.addColorStop(1, 'rgba(209,240,255,.54)')
        ctx.fillStyle = mist
        ctx.beginPath()
        ctx.moveTo(-.45, -.85)
        ctx.bezierCurveTo(-1.32, -.67, -1.82, -.30, -2.49, -.08)
        ctx.bezierCurveTo(-1.70, -.06, -1.38, .59, -.45, .85)
        ctx.closePath()
        ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(0, 0, .95, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    ctx.lineWidth = .1
    ctx.strokeStyle = '#233447'
    ctx.stroke()

    // A narrow reflected light makes the leading edge readable against the dark arena.
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#fff1d6'
    ctx.lineWidth = .095
    ctx.beginPath()
    ctx.arc(0, 0, .90, -1.32, 1.18)
    ctx.stroke()
    for (const side of [-1, 1]) {
        // Braced eyes look downrange. A light sclera separates the pupil from dark shells.
        ctx.beginPath()
        ctx.ellipse(.28, side * .32, .28, .215, side * .22, 0, Math.PI * 2)
        ctx.fillStyle = '#fff7e7'
        ctx.fill()
        ctx.beginPath()
        ctx.ellipse(.40, side * .30, .102, .135, side * .16, 0, Math.PI * 2)
        ctx.fillStyle = '#182334'
        ctx.fill()
    }
    ctx.restore()
}
