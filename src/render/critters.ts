/**
 * Wild critters: tiny catchable creatures. They share the player critters' cel-shaded style
 * (dark outline, lighter face patch, gloss) but read as prey at a glance: they stay upright
 * instead of turning with their heading, wear a white sticker rim, and each kind has a
 * silhouette no player species uses (wings, shell, legs, tentacles, star points, fluff).
 */
export const CRITTER_COLORS = ['#ff9fb2', '#9be7ff', '#b8f28b', '#ffd27a', '#c9a7ff', '#ffb38a'] as const

const KINDS = ['moth', 'snail', 'beetle', 'jelly', 'star', 'puff'] as const
type Kind = typeof KINDS[number]

const OUTLINE = '#140a26'
const RIM = 'rgba(255, 255, 255, 0.92)'

function hexRgb(color: string): [number, number, number] {
    const n = parseInt(color.slice(1), 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function mix(color: string, to: number, k: number): string {
    const [r, g, b] = hexRgb(color)
    return `rgb(${Math.round(r + (to - r) * k)}, ${Math.round(g + (to - g) * k)}, ${Math.round(b + (to - b) * k)})`
}

/** The body outline of one kind, in a unit frame (radius 1, upright). */
function traceBody(ctx: CanvasRenderingContext2D, kind: Kind, t: number): void {
    ctx.beginPath()
    switch (kind) {
        case 'moth':
            ctx.ellipse(0, .05, .62, .9, 0, 0, Math.PI * 2)
            break
        case 'snail':
            ctx.ellipse(-.05, .3, .95, .55, 0, 0, Math.PI * 2)
            break
        case 'beetle':
            ctx.ellipse(0, .05, .8, .92, 0, 0, Math.PI * 2)
            break
        case 'jelly': {
            ctx.moveTo(-.9, .2)
            ctx.bezierCurveTo(-.9, -1.05, .9, -1.05, .9, .2)
            const wave = Math.sin(t / 120) * .06
            ctx.quadraticCurveTo(.6, .42 + wave, .3, .25)
            ctx.quadraticCurveTo(0, .42 - wave, -.3, .25)
            ctx.quadraticCurveTo(-.6, .42 + wave, -.9, .2)
            break
        }
        case 'star':
            for (let i = 0; i < 10; i++) {
                const a = -Math.PI / 2 + i * Math.PI / 5
                const r = i % 2 === 0 ? 1.05 : .58
                const x = Math.cos(a) * r, y = Math.sin(a) * r + .08
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
            }
            ctx.closePath()
            break
        case 'puff':
            for (let i = 0; i < 8; i++) {
                const a = i * Math.PI / 4
                ctx.moveTo(Math.cos(a) * .62 + .34, Math.sin(a) * .62)
                ctx.arc(Math.cos(a) * .62, Math.sin(a) * .62, .34, 0, Math.PI * 2)
            }
            ctx.moveTo(.7, 0)
            ctx.arc(0, 0, .7, 0, Math.PI * 2)
            break
    }
}

/** Parts that sit behind the body: wings, shell, legs, tentacles, feet. */
function drawBehind(ctx: CanvasRenderingContext2D, kind: Kind, color: string, t: number, flying: boolean): void {
    ctx.fillStyle = color
    switch (kind) {
        case 'moth': {
            const flap = flying ? .2 : .55 + .45 * Math.abs(Math.sin(t / 70))
            for (const side of [-1, 1]) {
                ctx.save()
                ctx.scale(side * flap, 1)
                ctx.beginPath()
                ctx.moveTo(.2, -.2)
                ctx.bezierCurveTo(1.25, -1.1, 1.45, .1, .3, .3)
                ctx.fillStyle = mix(color, 255, .45)
                ctx.fill(); ctx.stroke()
                ctx.beginPath()
                ctx.moveTo(.2, .2)
                ctx.bezierCurveTo(.95, .45, .85, 1.05, .2, .6)
                ctx.fill(); ctx.stroke()
                ctx.restore()
            }
            // Feathery antennae
            ctx.beginPath()
            ctx.moveTo(-.18, -.8); ctx.quadraticCurveTo(-.35, -1.15, -.55, -1.2)
            ctx.moveTo(.18, -.8); ctx.quadraticCurveTo(.35, -1.15, .55, -1.2)
            ctx.stroke()
            break
        }
        case 'snail': {
            // A spiral shell riding on the back
            ctx.fillStyle = mix(color, 0, .18)
            ctx.beginPath(); ctx.arc(.18, -.2, .72, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
            ctx.strokeStyle = mix(color, 0, .45)
            ctx.beginPath()
            for (let a = 0; a < Math.PI * 4.2; a += .2) {
                const r = .06 + a * .045
                const x = .18 + Math.cos(a) * r, y = -.2 + Math.sin(a) * r
                if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
            }
            ctx.stroke()
            ctx.strokeStyle = OUTLINE
            // Eye stalks
            ctx.beginPath()
            ctx.moveTo(-.7, .05); ctx.lineTo(-.85, -.4)
            ctx.moveTo(-.45, .05); ctx.lineTo(-.45, -.42)
            ctx.stroke()
            ctx.fillStyle = color
            for (const x of [-.85, -.45]) {
                ctx.beginPath(); ctx.arc(x, -.45, .1, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
            }
            break
        }
        case 'beetle': {
            const step = flying ? 0 : Math.sin(t / 60) * .12
            ctx.beginPath()
            for (const side of [-1, 1]) {
                for (let i = -1; i <= 1; i++) {
                    const s = (i % 2 === 0 ? step : -step) * side
                    ctx.moveTo(side * .6, i * .45)
                    ctx.lineTo(side * 1.05, i * .5 + s - .05)
                }
            }
            ctx.moveTo(-.2, -.85); ctx.lineTo(-.45, -1.15)
            ctx.moveTo(.2, -.85); ctx.lineTo(.45, -1.15)
            ctx.stroke()
            break
        }
        case 'jelly': {
            ctx.beginPath()
            for (let i = -2; i <= 2; i++) {
                const x = i * .3
                const sway = Math.sin(t / 150 + i) * .12
                ctx.moveTo(x, .3)
                ctx.quadraticCurveTo(x + sway, .7, x - sway, 1.1)
            }
            ctx.strokeStyle = mix(color, 0, .35)
            ctx.lineWidth *= 1.6
            ctx.stroke()
            ctx.lineWidth /= 1.6
            ctx.strokeStyle = OUTLINE
            break
        }
        case 'puff': {
            const step = flying ? 0 : Math.sin(t / 80) * .1
            for (const side of [-1, 1]) {
                ctx.beginPath()
                ctx.ellipse(side * .38, .95 + side * step, .2, .13, 0, 0, Math.PI * 2)
                ctx.fillStyle = mix(color, 0, .25)
                ctx.fill(); ctx.stroke()
            }
            break
        }
        case 'star':
            break
    }
}

/** Marks painted on top of the body, inside its outline. */
function drawMarks(ctx: CanvasRenderingContext2D, kind: Kind, color: string): void {
    if (kind === 'beetle') {
        ctx.beginPath(); ctx.moveTo(0, -.55); ctx.lineTo(0, .95); ctx.stroke()
        ctx.fillStyle = mix(color, 0, .4)
        for (const [x, y, r] of [[-.4, -.1, .13], [.4, -.1, .13], [-.35, .45, .1], [.35, .45, .1]]) {
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
        }
        // A darker head cap
        ctx.fillStyle = mix(color, 0, .55)
        ctx.beginPath(); ctx.ellipse(0, -.72, .42, .24, 0, 0, Math.PI * 2); ctx.fill()
    } else if (kind === 'moth') {
        ctx.strokeStyle = mix(color, 0, .3)
        ctx.beginPath()
        for (const y of [.25, .5]) { ctx.moveTo(-.45, y); ctx.quadraticCurveTo(0, y + .12, .45, y) }
        ctx.stroke()
        ctx.strokeStyle = OUTLINE
    }
}

function eyePosition(kind: Kind): [number, number, number] {
    switch (kind) {
        case 'snail': return [-.62, .2, .22]
        case 'beetle': return [0, -.25, .3]
        case 'jelly': return [0, -.25, .34]
        case 'star': return [0, .05, .3]
        case 'moth': return [0, -.3, .26]
        default: return [0, -.05, .3]
    }
}

export function drawCritter(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, kind: number,
    facing: number, flying: boolean, timestamp: number): void {
    const index = ((kind % CRITTER_COLORS.length) + CRITTER_COLORS.length) % CRITTER_COLORS.length
    const color = CRITTER_COLORS[index]
    const shape = KINDS[((kind % KINDS.length) + KINDS.length) % KINDS.length]
    // A little hop while wandering, a tumble while flying
    const hop = flying ? 0 : Math.abs(Math.sin(timestamp / 140 + kind)) * r * 0.25
    const cy = y - hop
    const t = timestamp + kind * 97
    ctx.save()
    if (flying) {
        ctx.strokeStyle = color
        ctx.globalAlpha = 0.35
        ctx.lineWidth = r * 1.2
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x - Math.cos(facing) * r * 3, cy - Math.sin(facing) * r * 3)
        ctx.lineTo(x, cy)
        ctx.stroke()
        ctx.globalAlpha = 1
    }
    // Ground shadow stays put while the body hops
    ctx.fillStyle = 'rgba(8, 4, 20, 0.3)'
    ctx.beginPath(); ctx.ellipse(x, y + r * .95, r * .8, r * .28, 0, 0, Math.PI * 2); ctx.fill()

    ctx.translate(x, cy)
    if (flying) ctx.rotate(timestamp / 60)
    // Leaning a touch toward where it's heading keeps them upright but alive
    else ctx.rotate(Math.cos(facing) * .18)
    ctx.scale(r, r)
    const line = Math.max(1.2 / r, .14)
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'

    // White sticker rim: a wide white stroke under everything marks it as something to grab
    ctx.strokeStyle = RIM
    ctx.lineWidth = line * 4.2
    traceBody(ctx, shape, t); ctx.stroke()

    ctx.strokeStyle = OUTLINE
    ctx.lineWidth = line
    drawBehind(ctx, shape, color, t, flying)
    // Stroke at double width, then fill over it: only the outer outline shows, so lobed shapes
    // (puff, star) get one clean silhouette instead of every overlapping circle.
    traceBody(ctx, shape, t)
    ctx.lineWidth = line * 2
    ctx.stroke()
    ctx.fillStyle = color
    ctx.fill()
    ctx.lineWidth = line
    ctx.save()
    traceBody(ctx, shape, t)
    ctx.clip()
    ctx.fillStyle = mix(color, 255, .38)
    ctx.beginPath(); ctx.ellipse(0, .4, .55, .42, 0, 0, Math.PI * 2); ctx.fill()
    drawMarks(ctx, shape, color)
    ctx.restore()
    ctx.strokeStyle = OUTLINE
    ctx.lineWidth = line

    // Eyes glance toward the heading; dizzy crosses while flying
    const [ex0, ey0, gap] = eyePosition(shape)
    const lx = flying ? 0 : Math.cos(facing) * .08, ly = flying ? 0 : Math.sin(facing) * .06
    for (const side of [-1, 1]) {
        const ex = ex0 + side * gap + lx, ey = ey0 + ly
        if (flying) {
            ctx.lineWidth = line
            const s = .15
            ctx.beginPath()
            ctx.moveTo(ex - s, ey - s); ctx.lineTo(ex + s, ey + s)
            ctx.moveTo(ex + s, ey - s); ctx.lineTo(ex - s, ey + s)
            ctx.stroke()
        } else {
            ctx.fillStyle = OUTLINE
            ctx.beginPath(); ctx.arc(ex, ey, .17, 0, Math.PI * 2); ctx.fill()
            ctx.fillStyle = '#ffffff'
            ctx.beginPath(); ctx.arc(ex - .05, ey - .06, .06, 0, Math.PI * 2); ctx.fill()
        }
    }
    // A tiny smile and gloss
    if (!flying) {
        ctx.lineWidth = line * .8
        ctx.beginPath(); ctx.arc(ex0 + lx, ey0 + ly + .14, .12, .2 * Math.PI, .8 * Math.PI); ctx.stroke()
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
    ctx.beginPath(); ctx.ellipse(-.35, -.45, .14, .07, -.7, 0, Math.PI * 2); ctx.fill()
    ctx.restore()
}
