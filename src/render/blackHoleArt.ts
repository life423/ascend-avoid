import { BLACK_HOLE } from '../../server/constants/gameConstants';
import { circle, CREAM, dot, eye, INK, mix, oval, solid, square, stamp, TAU } from './bakedArt';
import type { Ctx } from './bakedArt';

/**
 * Baked art for the black hole critter. The hole is its mouth: nothing here moves or resizes the
 * lethal core, and everything stays inside the ring that was already reserved around it.
 */
const SKIN = '#9a6fe0';
const canBake = typeof document !== 'undefined';

/** A ruffled lip around the core. Live, it has teeth and a swirl; forming, it is a faint empty ring. */
function paintMaw(ctx: Ctx, radius: number, live: boolean): void {
    const ruffles = 12, inner = radius + 15, outer = radius + 27;
    solid(ctx, SKIN, c => {
        for (let i = 0; i < ruffles; i++) {
            const a = i * TAU / ruffles, m = a + TAU / ruffles / 2, b = a + TAU / ruffles;
            if (!i) c.moveTo(inner, 0);
            c.quadraticCurveTo(Math.cos(m) * outer * 1.06, Math.sin(m) * outer * 1.06, Math.cos(b) * inner, Math.sin(b) * inner);
        }
        c.closePath();
    }, 1);
    // Shade toward the mouth, not to one side, because the whole lip turns.
    dot(ctx, mix(SKIN, 0, .2), circle(0, 0, radius + 8));
    for (let i = 0; i < ruffles; i++) {
        const a = (i + .5) * TAU / ruffles;
        dot(ctx, mix(SKIN, 255, .32), circle(Math.cos(a) * (radius + 13), Math.sin(a) * (radius + 13), 3.4));
    }
    if (!live) {
        ctx.globalCompositeOperation = 'destination-out';
        dot(ctx, '#000000', circle(0, 0, radius));
        return;
    }
    dot(ctx, '#0a0416', circle(0, 0, radius));
    // Three swirling arms fade out well before the middle, so the core still reads as a deep hole.
    const glow = ctx.createRadialGradient(0, 0, radius * .22, 0, 0, radius * .84);
    glow.addColorStop(0, 'rgba(122, 78, 200, 0)'); glow.addColorStop(1, 'rgba(142, 96, 222, .6)');
    for (let arm = 0; arm < 3; arm++) {
        const steps = 24, edge = (t: number, side: number) => {
            const a = arm * TAU / 3 + t * 2.5, d = radius * (.82 - t * .56) + side * radius * .07 * (1 - t);
            ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
        };
        ctx.fillStyle = glow; ctx.beginPath();
        for (let i = 0; i <= steps; i++) edge(i / steps, 1);
        for (let i = steps; i >= 0; i--) edge(i / steps, -1);
        ctx.fill();
    }
    const teeth = 14, root = radius + 1, half = TAU / teeth * .33;
    for (let i = 0; i < teeth; i++) {
        const a = i * TAU / teeth;
        dot(ctx, CREAM, c => {
            c.moveTo(Math.cos(a - half) * root, Math.sin(a - half) * root);
            c.quadraticCurveTo(Math.cos(a) * radius * .72, Math.sin(a) * radius * .72, Math.cos(a + half) * root, Math.sin(a + half) * root);
        });
    }
}

export function drawHoleMaw(ctx: Ctx, radius: number, live: boolean, rotation: number): void {
    if (!canBake) return;
    ctx.save(); ctx.rotate(rotation);
    if (!live) ctx.globalAlpha *= .4;
    stamp(ctx, `hole-${live ? 'live' : 'forming'}-${radius}`, square(radius + BLACK_HOLE.RING_RADIUS - BLACK_HOLE.CORE_RADIUS), art => paintMaw(art, radius, live));
    ctx.restore();
}

/** Two eyes on top of the lip. They stay upright while the mouth turns. */
export function drawHoleEyes(ctx: Ctx, radius: number, mood: 'open' | 'drowsy' | 'asleep'): void {
    if (!canBake) return;
    const x = radius * .36, y = -radius - 10;
    ctx.save(); ctx.translate(0, y);
    if (mood === 'asleep') ctx.globalAlpha *= .75;
    stamp(ctx, `hole-eyes-${mood}-${radius}`, [x + 18, 18, x + 18, 18], art => {
        for (const side of [-1, 1]) {
            art.save(); art.translate(side * x, 0);
            solid(art, SKIN, circle(0, 0, 15), 5);
            if (mood === 'asleep') {
                art.strokeStyle = INK; art.lineWidth = 3.4;
                art.beginPath(); art.arc(0, -2, 7.5, Math.PI * .1, Math.PI * .9); art.stroke();
            } else {
                art.rotate(Math.PI / 2); eye(art, 0, 0, 10); art.rotate(-Math.PI / 2);
                if (mood === 'drowsy') {
                    art.save(); art.beginPath(); art.rect(-14, -14, 28, 13); art.clip(); dot(art, mix(SKIN, 0, .12), circle(0, 0, 11.8)); art.restore();
                    dot(art, INK, oval(0, -1, 11, 1.4));
                } else { // a hungry slant to the brow
                    art.strokeStyle = INK; art.lineWidth = 3.4;
                    art.beginPath(); art.moveTo(side * 11, -11.5); art.lineTo(-side * 8, -6.5); art.stroke();
                }
            }
            art.restore();
        }
    });
    ctx.restore();
}
