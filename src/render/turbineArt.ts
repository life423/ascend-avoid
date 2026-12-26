import { TURBINE } from '../../server/constants/gameConstants'
import { band, circle, CREAM, dot, eye, GOLD, INK, mix, oval, petals, shine, solid, square, stamp, TAU } from './bakedArt'
import type { Box, Ctx } from './bakedArt'

/**
 * The wind turbine as a round wind critter: it breathes in through a wide trumpet mouth, spins the
 * fan in its belly and blows out of a gold horn. Drawn inside the same outline the machine had, so
 * the solid body, the intake and the exhaust are exactly where they look.
 */
const R = TURBINE.BODY_RADIUS
const THROAT = TURBINE.OPENING_WIDTH / 2
const SKIN = '#8f9df5', BLUE = '#a8e2ff'
const BODY_BOX: Box = [R + 3, R + 3, R * 1.36, R + 3]
const HORN_BOX: Box = [0, THROAT + 12, R * 1.42, THROAT + 12]

/** Body, mouth and eyes, facing +x (the intake). It dozes off while powering down. */
function paintBody(ctx: Ctx, asleep: boolean): void {
    solid(ctx, SKIN, c => {
        c.moveTo(R * .5, -THROAT)
        c.quadraticCurveTo(R * .95, -THROAT, R * 1.15, -R * .78)
        c.lineTo(R * 1.15, R * .78)
        c.quadraticCurveTo(R * .95, THROAT, R * .5, THROAT)
        c.closePath()
    })
    band(ctx, BLUE, 4, oval(R * 1.14, 0, R * .12, R * .76))
    dot(ctx, '#3a1746', oval(R * 1.14, 0, R * .1, R * .72))
    solid(ctx, SKIN, circle(0, 0, R - 1), 13)
    dot(ctx, mix(SKIN, 255, .3), oval(-R * .1, 0, R * .72, R * .74))
    for (const side of [-1, 1]) {
        const x = R * .57, y = side * R * .5
        if (asleep) {
            ctx.strokeStyle = INK; ctx.lineWidth = 3.2
            ctx.beginPath(); ctx.arc(x + 4, y, 7.5, Math.PI * .6, Math.PI * 1.4); ctx.stroke()
        } else eye(ctx, x, y, 9)
        dot(ctx, 'rgba(255, 150, 190, 0.75)', oval(x - 13, side * R * .72, 5.5, 3.6, side * .6))
    }
    // The belly window the fan turns in
    band(ctx, GOLD, 4, circle(-R * .1, 0, R * .5))
    dot(ctx, '#2c1c52', circle(-R * .1, 0, R * .48))
}

/** The horn the wind comes out of, pointing at +x. */
function paintHorn(ctx: Ctx): void {
    solid(ctx, '#7b86dc', c => {
        c.moveTo(R * .5, -THROAT * .8)
        c.quadraticCurveTo(R, -THROAT * .8, R * 1.24, -THROAT - 5)
        c.lineTo(R * 1.24, THROAT + 5)
        c.quadraticCurveTo(R, THROAT * .8, R * .5, THROAT * .8)
        c.closePath()
    })
    band(ctx, GOLD, 5, oval(R * 1.24, 0, 4, THROAT + 5))
    dot(ctx, '#4b3a86', oval(R * 1.24, 0, 3, THROAT + 2))
}

/** The turbine: a fixed intake, a horn that turns with the exhaust, and a fan that slows as it powers down. */
export function drawTurbineBody(ctx: Ctx, x: number, y: number, intake: number, exhaust: number, power: number, timestamp: number): void {
    ctx.save()
    ctx.translate(x, y)
    ctx.fillStyle = 'rgba(8, 4, 20, 0.32)'
    ctx.beginPath(); ctx.arc(2, 6, R + 1, 0, TAU); ctx.fill()
    ctx.save()
    ctx.rotate(exhaust)
    stamp(ctx, 'turbine-horn', HORN_BOX, paintHorn)
    ctx.globalAlpha *= .2 + .6 * power
    dot(ctx, '#ffffff', oval(R * 1.24, 0, 3, THROAT))
    ctx.restore()
    ctx.save()
    ctx.rotate(intake)
    const asleep = power < .6
    stamp(ctx, asleep ? 'turbine-asleep' : 'turbine-body', BODY_BOX, art => paintBody(art, asleep))
    ctx.translate(-R * .1, 0)
    ctx.rotate((timestamp / 90) * power)
    stamp(ctx, 'turbine-fan', square(R * .5), art => {
        art.save(); art.scale(1.18, 1.18); petals(art, BLUE, 5, 13, 10, 5.5); art.restore()
        solid(art, CREAM, circle(0, 0, 6.5), 2)
    })
    ctx.restore()
    shine(ctx, -R * .5, -R * .62, R * .17, R * .085)
    ctx.restore()
}
