import { circle, CREAM, dot, eye, GOLD, INK, mix, oval, shine, square, stamp, star, TAU } from './bakedArt';
import type { Ctx } from './bakedArt';

/**
 * The asteroid is a rock critter: asleep on the arena, peeking while it's towed, thrilled as it falls.
 * It is painted once at REACH units across its radius and stamped at any size. Every lump and flame
 * lick stays inside the radius it stands for.
 */
const REACH = 100;
const STONE = '#b98f86', HOT = '#ff9d5c';
type Mood = 'asleep' | 'peeking' | 'thrilled';

/** Lumpy like a boulder, but round enough that its edge is still its real edge. */
function boulder(ctx: Ctx, r: number): void {
    const lumps = 9, at = (i: number) => {
        const a = (i + .3) * TAU / lumps, d = r * (.955 + .045 * Math.sin(i * 2.4));
        return [Math.cos(a) * d, Math.sin(a) * d] as const;
    };
    for (let i = 0; i < lumps; i++) {
        const a = (i + .8) * TAU / lumps, [x, y] = at(i), [nx, ny] = at(i + 1);
        if (!i) ctx.moveTo(x, y);
        ctx.quadraticCurveTo(Math.cos(a) * r * 1.045, Math.sin(a) * r * 1.045, nx, ny);
    }
    ctx.closePath();
}

function paintRock(ctx: Ctx, mood: Mood): void {
    const skin = mood === 'thrilled' ? HOT : STONE, r = REACH - 3;
    ctx.save();
    ctx.beginPath(); boulder(ctx, r); ctx.fillStyle = skin; ctx.fill(); ctx.clip();
    // One soft shadow below and one light patch above, like the players.
    ctx.fillStyle = mix(skin, 0, .2); ctx.beginPath(); ctx.arc(0, 0, r * 1.3, 0, TAU); ctx.arc(-12, -16, r * .97, 0, TAU, true); ctx.fill();
    dot(ctx, mix(skin, 255, .16), oval(-34, -52, 46, 28, -.5));
    for (const [x, y, w, h] of [[58, -48, 15, 11], [-76, 6, 11, 15], [77, 22, 10, 14], [-52, 66, 14, 10], [14, -80, 11, 7]]) {
        dot(ctx, mix(skin, 0, .34), oval(x, y, w, h)); dot(ctx, mix(skin, 0, .16), oval(x + 1.5, y + 3, w * .8, h * .72));
    }
    ctx.restore();
    ctx.beginPath(); boulder(ctx, r); ctx.strokeStyle = mix(skin, 0, mood === 'thrilled' ? .45 : .68); ctx.lineWidth = 6; ctx.stroke();
    // The gold belly is what makes it worth hauling.
    dot(ctx, mix(GOLD, 0, mood === 'thrilled' ? .3 : .55), oval(2, 50, 43, 33)); dot(ctx, GOLD, oval(2, 50, 39, 29));
    dot(ctx, mix(GOLD, 255, .5), oval(-10, 40, 17, 9, -.3)); if (mood !== 'thrilled') dot(ctx, CREAM, star(17, 55, 10));
    const eyes = 30;
    ctx.lineCap = 'round'; ctx.strokeStyle = INK;
    for (const side of [-1, 1]) {
        dot(ctx, 'rgba(255, 128, 120, .5)', oval(side * 52, 0, 11, 7));
        if (mood === 'asleep') {
            ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(side * eyes, -24, 13, Math.PI * .12, Math.PI * .88); ctx.stroke();
        } else if (mood === 'peeking') {
            eye(ctx, side * eyes, -20, 15);
            ctx.save(); ctx.beginPath(); ctx.rect(side * eyes - 18, -38, 36, 16); ctx.clip();
            dot(ctx, mix(skin, 0, .1), circle(side * eyes, -20, 16.4)); ctx.restore();
            ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(side * eyes - 15, -22); ctx.lineTo(side * eyes + 15, -22); ctx.stroke();
        } else eye(ctx, side * eyes, -24, 19);
    }
    if (mood === 'thrilled') {
        dot(ctx, INK, c => { c.moveTo(-19, 0); c.quadraticCurveTo(0, 5, 19, 0); c.quadraticCurveTo(15, 24, 0, 24); c.quadraticCurveTo(-15, 24, -19, 0); });
        dot(ctx, '#ff7d86', oval(0, 17, 9, 5));
    } else { ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, -2, 7, Math.PI * .15, Math.PI * .85); ctx.stroke(); }
    shine(ctx, -58, -52, 13, 6, -.75);
}

export function drawRockCritter(ctx: Ctx, x: number, y: number, radius: number, mood: Mood): void {
    ctx.save(); ctx.translate(x, y); ctx.scale(radius / REACH, radius / REACH);
    stamp(ctx, `rock-${mood}`, square(REACH + 2), art => paintRock(art, mood));
    ctx.restore();
}

/** Two soft flame licks behind the falling rock. Heading is the way it falls. */
export function drawCometTail(ctx: Ctx, x: number, y: number, radius: number, length: number, heading: number, sway: number): void {
    ctx.save(); ctx.translate(x, y); ctx.rotate(heading); ctx.scale(radius, radius);
    const tail = length / radius;
    // Each lick wraps right round the rock, so no edge of it shows through as the rock turns see-through.
    for (const [color, reach, wide, lean] of [['rgba(255, 112, 96, .42)', 1, 1.13, .16], ['rgba(255, 204, 112, .74)', .74, .97, -.1]] as const) {
        const end = -tail * reach, bend = lean * sway;
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, wide, -Math.PI / 2, Math.PI / 2);
        ctx.bezierCurveTo(end * .2, wide, end * .34, wide * .62, end * .5, wide * .58);
        ctx.bezierCurveTo(end * .6, wide * .24, end * .72, wide * .3 + bend, end, bend);
        ctx.bezierCurveTo(end * .5, -wide * .2 + bend, end * .3, -wide, 0, -wide);
        ctx.fill();
    }
    ctx.restore();
}

/** The nest a rock is towed home to. The band sits exactly on the relay's real edge. */
export function drawNest(ctx: Ctx, x: number, y: number, radius: number, pixel: number, color: string): void {
    ctx.save(); ctx.translate(x, y); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = 'rgba(138, 223, 255, .09)'; ctx.beginPath(); ctx.arc(0, 0, radius, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, radius, 0, TAU);
    ctx.strokeStyle = INK; ctx.lineWidth = 6 * pixel; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 3 * pixel; ctx.stroke();
    // Pebbles around the rim, and four soft chevrons that say "bring it in here".
    const pebble = Math.max(radius * .045, 3.4 * pixel);
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
        const a = (i + .5) * TAU / 12, px = Math.cos(a) * radius, py = Math.sin(a) * radius;
        ctx.moveTo(px + pebble, py); ctx.arc(px, py, pebble, 0, TAU);
    }
    ctx.strokeStyle = INK; ctx.lineWidth = 3 * pixel; ctx.stroke(); ctx.fillStyle = '#d4f2ff'; ctx.fill();
    const wing = Math.max(radius * .075, 5 * pixel), tip = radius * .72;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
        const c = Math.cos(i * TAU / 4), s = Math.sin(i * TAU / 4), put = (along: number, across: number, first = false) =>
            first ? ctx.moveTo(along * c - across * s, along * s + across * c) : ctx.lineTo(along * c - across * s, along * s + across * c);
        put(tip + wing * .8, -wing, true); put(tip, 0); put(tip + wing * .8, wing);
    }
    ctx.strokeStyle = INK; ctx.lineWidth = 5.4 * pixel; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 2.8 * pixel; ctx.stroke();
    ctx.restore();
}

/** Gold crumbs thrown out by the landing. */
export function drawCrumbs(ctx: Ctx, x: number, y: number, reach: number, size: number): void {
    ctx.fillStyle = GOLD; ctx.beginPath();
    for (let i = 0; i < 9; i++) {
        const a = i * TAU / 9 + .4, d = reach * (i % 2 ? .62 : .84);
        star(x + Math.cos(a) * d, y + Math.sin(a) * d, i % 3 ? size : size * 1.5)(ctx);
    }
    ctx.fill();
}
