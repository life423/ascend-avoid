/**
 * Weapon art in the cosmic critter style: rounded bodies, soft shading and a dark outline of the
 * same colour. Everything is baked once per size and stamped, so the shading costs nothing per
 * frame. The art is cosmetic only: parts fit the 30-unit bubble and finished weapons face +x.
 */
import { weaponProfile } from '../../server/game/weaponKit';
import { PART_COLORS } from './weaponStyle';

type Ctx = CanvasRenderingContext2D;
type Paint = (ctx: Ctx) => void;
const TAU = Math.PI * 2;

export const WEAPON_THEME = { bubble: '#1d1238', plate: '#33225a', rim: '#a58bd8', tether: 'rgba(205, 186, 245, 0.45)', quiet: '#a99bc9' } as const;
const GOLD = '#ffd166', CREAM = '#fff3d6', INK = '#1a0f2e', LILAC = '#d9a6ff', TEAL = PART_COLORS[1];

function mix(color: string, to: number, k: number): string {
    const n = parseInt(color.slice(1), 16);
    return `rgb(${[n >> 16 & 255, n >> 8 & 255, n & 255].map(v => Math.round(v + (to - v) * k)).join(',')})`;
}

// Pixels per world unit. The arena zooms continuously, so sprites step between a few sizes.
const TIERS = [.5, 1, 2, 3];
const SPRITE_LIMIT = 64;
const sprites = new Map<string, HTMLCanvasElement>();

/** How far art reaches left, up, right and down of its origin. Tight boxes keep phones without a GPU fast. */
type Box = readonly [left: number, top: number, right: number, bottom: number];
const square = (reach: number): Box => [reach, reach, reach, reach];

/** Draw `paint` around the origin from a cached sprite. */
function stamp(ctx: Ctx, key: string, [left, top, right, bottom]: Box, paint: Paint): void {
    const m = ctx.getTransform(), scale = Math.hypot(m.a, m.b);
    const tier = TIERS.find(t => scale <= t) ?? TIERS[TIERS.length - 1];
    const id = `${key}|${tier}`;
    let sprite = sprites.get(id);
    if (sprite) sprites.delete(id); // most recently used last
    else {
        sprite = document.createElement('canvas');
        sprite.width = Math.ceil((left + right) * tier); sprite.height = Math.ceil((top + bottom) * tier);
        const art = sprite.getContext('2d');
        if (!art) { paint(ctx); return; }
        art.scale(tier, tier); art.translate(left, top);
        art.lineJoin = 'round'; art.lineCap = 'round';
        paint(art);
        if (sprites.size >= SPRITE_LIMIT) {
            const oldest = sprites.keys().next();
            if (!oldest.done) sprites.delete(oldest.value);
        }
    }
    sprites.set(id, sprite);
    ctx.drawImage(sprite, -left, -top, sprite.width / tier, sprite.height / tier);
}

/** One rounded solid: flat colour, a darker inner edge and an outline of the same hue. */
function solid(ctx: Ctx, color: string, trace: Paint, shade = 6): void {
    ctx.beginPath(); trace(ctx); ctx.fillStyle = color; ctx.fill();
    ctx.save(); ctx.clip(); ctx.strokeStyle = mix(color, 0, .18); ctx.lineWidth = shade; ctx.stroke(); ctx.restore();
    ctx.strokeStyle = mix(color, 0, .62); ctx.lineWidth = 2.2; ctx.stroke();
}
const circle = (x: number, y: number, r: number): Paint => ctx => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); };
const oval = (x: number, y: number, rx: number, ry: number, turn = 0): Paint => ctx => ctx.ellipse(x, y, rx, ry, turn, 0, TAU);
const pill = (x: number, y: number, w: number, h: number, r: number): Paint => ctx => {
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
};
function dot(ctx: Ctx, color: string, trace: Paint): void { ctx.fillStyle = color; ctx.beginPath(); trace(ctx); ctx.fill(); }
function shine(ctx: Ctx, x: number, y: number, rx: number, ry: number, turn = -.7): void { dot(ctx, 'rgba(255, 255, 255, 0.6)', oval(x, y, rx, ry, turn)); }
function star(x: number, y: number, r: number): Paint {
    return ctx => {
        for (let i = 0; i < 10; i++) {
            const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * .5 : r;
            if (i) ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
            else ctx.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
        }
        ctx.closePath();
    };
}
/** A ring with a dark edge on both sides. */
function band(ctx: Ctx, color: string, width: number, trace: Paint): void {
    ctx.beginPath(); trace(ctx);
    ctx.strokeStyle = mix(color, 0, .62); ctx.lineWidth = width + 3; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}
function eye(ctx: Ctx, x: number, y: number, r: number): void {
    dot(ctx, INK, circle(x, y, r + 1.3)); dot(ctx, '#ffffff', circle(x, y, r));
    dot(ctx, INK, circle(x + r * .28, y, r * .6)); dot(ctx, '#ffffff', circle(x + r * .05, y - r * .28, r * .24));
}
function petals(ctx: Ctx, color: string, count: number, at: number, rx: number, ry: number): void {
    for (let i = 0; i < count; i++) {
        ctx.save(); ctx.rotate(i * TAU / count); solid(ctx, color, oval(at, 0, rx, ry, .35), 5); shine(ctx, at + 2, -3, 3.4, 1.6, .2); ctx.restore();
    }
}
/** A stubby cannon: the same length as every emitter, told apart by its nose. */
function barrel(ctx: Ctx, color: string, nose: string): void {
    solid(ctx, color, pill(-20, -8.5, 34, 17, 7));
    dot(ctx, 'rgba(255, 255, 255, 0.5)', pill(-13, -6, 16, 3, 1.5));
    solid(ctx, nose, pill(10, -10.5, 11, 21, 4.5), 4);
}
function flame(ctx: Ctx, color: string, x: number, size: number): void {
    dot(ctx, color, c => {
        c.moveTo(x, -size * .6); c.quadraticCurveTo(x - size, -size * .7, x - size * 1.9, -size * .15);
        c.quadraticCurveTo(x - size * 1.2, 0, x - size * 1.6, size * .55); c.quadraticCurveTo(x - size * .6, size * .75, x, size * .6);
    });
}
/** One wing, spreading toward -y from the origin. */
function wing(ctx: Ctx, color: string): void {
    solid(ctx, color, c => {
        c.moveTo(-6, 13); c.bezierCurveTo(-20, 6, -18, -20, -4, -22);
        c.bezierCurveTo(12, -24, 19, -4, 7, 13); c.quadraticCurveTo(0, 17, -6, 13);
    });
    ctx.strokeStyle = mix(color, 0, .4); ctx.lineWidth = 1.8; ctx.beginPath();
    ctx.moveTo(0, 10); ctx.lineTo(0, -15); ctx.moveTo(-10, -5); ctx.quadraticCurveTo(0, 2, 10, -5); ctx.stroke();
    shine(ctx, -6, -14, 4, 2);
}

const PARTS: Record<string, [Paint, Paint, Paint]> = {
    pinwheel: [
        ctx => { // hub: a scalloped gold button with a star
            solid(ctx, PART_COLORS[0], c => {
                for (let i = 0; i < 8; i++) {
                    const a = i * TAU / 8, b = a + TAU / 8, m = a + TAU / 16;
                    if (!i) c.moveTo(17, 0);
                    c.quadraticCurveTo(Math.cos(m) * 25, Math.sin(m) * 25, Math.cos(b) * 17, Math.sin(b) * 17);
                }
            });
            dot(ctx, '#7a4b12', circle(0, 0, 10.5)); dot(ctx, CREAM, star(0, 0, 8));
        },
        ctx => { petals(ctx, TEAL, 4, 12, 10.5, 7.5); solid(ctx, CREAM, circle(0, 0, 5), 2); },
        ctx => { barrel(ctx, PART_COLORS[2], GOLD); dot(ctx, INK, oval(18.5, 0, 1.8, 6)); },
    ],
    pulsar: [
        ctx => { // plasma cell: a glowing jelly orb in a gold collar
            solid(ctx, LILAC, circle(0, -2, 17)); dot(ctx, '#ffe9ff', circle(0, -1, 8.5));
            dot(ctx, '#c26bff', star(0, -1, 6.5)); shine(ctx, -8, -11, 4, 2.2); solid(ctx, GOLD, pill(-12, 12, 24, 8, 4), 3);
        },
        ctx => { for (const y of [10, 0, -10]) band(ctx, TEAL, 5, oval(0, y, 15, 5.5)); },
        ctx => { // emitter: a bell flower
            band(ctx, TEAL, 3, c => { c.moveTo(0, -8); c.lineTo(0, -17); }); solid(ctx, TEAL, circle(0, -19, 4), 2);
            solid(ctx, LILAC, c => {
                c.moveTo(-8, -9); c.quadraticCurveTo(0, -16, 8, -9); c.quadraticCurveTo(11, 4, 20, 12);
                c.quadraticCurveTo(14, 21, 7, 14); c.quadraticCurveTo(0, 22, -7, 14); c.quadraticCurveTo(-14, 21, -20, 12); c.quadraticCurveTo(-11, 4, -8, -9);
            });
            shine(ctx, -5, -3, 2.4, 5, .25);
        },
    ],
    sentinel: [
        ctx => { ctx.save(); ctx.translate(0, 3); wing(ctx, weaponProfile('sentinel').color); ctx.restore(); },
        ctx => { // tracker: one big curious eye
            const color = weaponProfile('sentinel').color;
            solid(ctx, color, circle(0, 1, 18)); solid(ctx, '#ffffff', circle(0, 1, 11.5), 2);
            dot(ctx, INK, circle(2, 1, 7)); dot(ctx, '#ffffff', circle(-1, -2, 2.6)); band(ctx, GOLD, 3, c => c.arc(0, 1, 18, -2.2, -.94));
        },
        ctx => { barrel(ctx, weaponProfile('sentinel').color, CREAM); solid(ctx, '#ff8fb0', circle(20, 0, 4.5), 2); },
    ],
    ricochet: [
        ctx => { // mirror: a hand mirror
            solid(ctx, weaponProfile('ricochet').color, pill(-4, 6, 8, 17, 4), 3); solid(ctx, GOLD, oval(0, -5, 15, 17), 4);
            dot(ctx, '#e9f4ff', oval(0, -5, 10.5, 12.5)); dot(ctx, '#ffffff', c => { c.moveTo(-6, 0); c.lineTo(4, -14); c.lineTo(7, -10); c.lineTo(-3, 4); });
        },
        ctx => { // gyro: a ringed little planet
            const ring = (from: number, to: number): Paint => c => c.ellipse(0, 0, 22, 7.5, -.4, from, to);
            band(ctx, GOLD, 3, ring(Math.PI, TAU)); solid(ctx, weaponProfile('ricochet').color, circle(0, 0, 14)); shine(ctx, -5, -7, 3.6, 2); band(ctx, GOLD, 3, ring(0, Math.PI));
        },
        ctx => { barrel(ctx, weaponProfile('ricochet').color, GOLD); solid(ctx, CREAM, circle(17, 0, 7), 3); },
    ],
    ion: [
        ctx => { // ion cell: a capsule with a spark
            const color = weaponProfile('ion').color;
            solid(ctx, color, pill(-12, -17, 24, 35, 11)); solid(ctx, GOLD, pill(-6, -22, 12, 7, 3), 2);
            dot(ctx, INK, c => { c.moveTo(4, -11); c.lineTo(-7, 3); c.lineTo(-1, 3); c.lineTo(-4, 13); c.lineTo(7, -2); c.lineTo(1, -2); });
        },
        ctx => { // lens: thick gold frame and a bright drop of glass
            band(ctx, GOLD, 5, circle(0, 0, 16)); dot(ctx, weaponProfile('ion').color, circle(0, 0, 13));
            dot(ctx, '#d8fff8', circle(3, 3, 7)); shine(ctx, -5, -6, 4.5, 2.4);
        },
        ctx => { // sweep arm: a bent arm with a glowing tip
            const color = weaponProfile('ion').color;
            band(ctx, color, 8, c => { c.moveTo(-15, 10); c.quadraticCurveTo(-8, -9, 11, -4); });
            solid(ctx, GOLD, circle(-15, 10, 6.5), 3); solid(ctx, CREAM, circle(14, -3, 7), 3);
        },
    ],
    comet: [
        ctx => { // fuel pod: a plump gourd of fuel
            const color = weaponProfile('comet').color;
            solid(ctx, color, c => { c.moveTo(0, -18); c.bezierCurveTo(9, -14, 9, -6, 13, -1); c.bezierCurveTo(22, 12, 12, 20, 0, 20); c.bezierCurveTo(-12, 20, -22, 12, -13, -1); c.bezierCurveTo(-9, -6, -9, -14, 0, -18); });
            solid(ctx, GOLD, pill(-6, -22, 12, 7, 3), 2); dot(ctx, '#e4572e', star(0, 7, 8)); shine(ctx, -9, 1, 2.4, 4.4, .3);
        },
        ctx => { // chamber: a round furnace with a fire inside
            solid(ctx, weaponProfile('comet').color, circle(0, 0, 18)); band(ctx, GOLD, 3, circle(0, 1, 10.5)); dot(ctx, '#5a1d1d', circle(0, 1, 9.5));
            ctx.save(); ctx.translate(0, 8); ctx.rotate(Math.PI / 2); flame(ctx, '#ff6b4a', 0, 8); flame(ctx, GOLD, 0, 4.5); ctx.restore(); shine(ctx, -11, -10, 3.4, 1.9);
        },
        ctx => { // rail: two prongs
            const color = weaponProfile('comet').color;
            for (const y of [-7.5, 7.5]) solid(ctx, color, pill(-14, y - 4, 35, 8, 4), 3);
            solid(ctx, GOLD, pill(-20, -12, 11, 24, 5), 4);
        },
    ],
};

const BODIES: Record<string, Paint> = {
    sentinel: ctx => {
        const color = weaponProfile('sentinel').color;
        for (const side of [-1, 1]) { ctx.save(); ctx.scale(1, side); ctx.translate(-4, -42); ctx.scale(1.3, 1.35); wing(ctx, color); ctx.restore(); }
        ctx.save(); ctx.translate(27, 0); PARTS.sentinel[2](ctx); ctx.restore();
        solid(ctx, color, circle(-2, 0, 21)); eye(ctx, 3, 0, 11.5);
    },
    ricochet: ctx => {
        const color = weaponProfile('ricochet').color;
        for (const side of [-1, 1]) {
            band(ctx, color, 5, c => { c.moveTo(-3, side * 16); c.lineTo(-3, side * 36); });
            solid(ctx, GOLD, oval(-3, side * 52, 15, 18), 4); dot(ctx, '#e9f4ff', oval(-3, side * 52, 10.5, 13.5));
            dot(ctx, '#ffffff', c => { c.moveTo(-9, side * 52 + 5); c.lineTo(1, side * 52 - 9); c.lineTo(4, side * 52 - 5); c.lineTo(-6, side * 52 + 9); });
        }
        ctx.save(); ctx.translate(27, 0); PARTS.ricochet[2](ctx); ctx.restore();
        const ring = (from: number, to: number): Paint => c => c.ellipse(-2, 0, 9, 29, 0, from, to);
        band(ctx, GOLD, 3.5, ring(-Math.PI / 2, Math.PI / 2)); solid(ctx, color, circle(-2, 0, 20));
        band(ctx, GOLD, 3.5, ring(Math.PI / 2, Math.PI * 1.5));
        for (const side of [-1, 1]) eye(ctx, 8, side * 7.5, 5.2);
    },
    ion: ctx => {
        const color = weaponProfile('ion').color;
        for (const side of [-1, 1]) for (const [x, y, bend] of [[4, 62, 14], [-16, 56, -10]]) {
            band(ctx, color, 6, c => { c.moveTo(-4, side * 14); c.quadraticCurveTo(-4 + bend, side * 36, x, side * y); });
            solid(ctx, CREAM, circle(x, side * y, 6), 3);
        }
        solid(ctx, color, pill(8, -8, 30, 16, 7)); band(ctx, GOLD, 4, oval(40, 0, 4.5, 11)); dot(ctx, '#d8fff8', oval(40, 0, 3.5, 9.5));
        solid(ctx, color, oval(-3, 0, 21, 22)); for (const side of [-1, 1]) eye(ctx, 7, side * 8, 5.5);
        dot(ctx, mix(color, 0, .3), c => { c.moveTo(-9, -8); c.lineTo(-13, 2); c.lineTo(-9, 1); c.lineTo(-12, 9); c.lineTo(-5, -1); c.lineTo(-9, 0); });
    },
    comet: ctx => {
        const color = weaponProfile('comet').color;
        flame(ctx, '#ff6b4a', -18, 15); flame(ctx, GOLD, -18, 9);
        for (const side of [-1, 1]) solid(ctx, '#e4572e', c => { c.moveTo(4, side * 16); c.quadraticCurveTo(-8, side * 42, -38, side * 41); c.quadraticCurveTo(-27, side * 30, -20, side * 12); }, 5);
        ctx.save(); ctx.translate(27, 0); PARTS.comet[2](ctx); ctx.restore();
        solid(ctx, color, circle(-3, 0, 23)); for (const side of [-1, 1]) eye(ctx, 7, side * 8.5, 5.8);
        ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.beginPath();
        for (const side of [-1, 1]) { ctx.moveTo(11, side * 2.5); ctx.lineTo(15.5, side * 14); }
        ctx.stroke(); dot(ctx, '#e4572e', star(-13, 0, 6.5));
    },
    pulsar: ctx => { // a crab: its claws are drawn separately because they close on each beat
        ctx.strokeStyle = mix('#a873e0', 0, .45); ctx.lineWidth = 6; ctx.beginPath();
        for (const y of [-17, 0, 17]) { ctx.moveTo(-26, y); ctx.lineTo(-39, y * 1.25); }
        ctx.stroke();
        solid(ctx, '#a873e0', c => { c.moveTo(24, 0); c.bezierCurveTo(24, 24, 8, 34, -8, 32); c.bezierCurveTo(-38, 28, -38, -28, -8, -32); c.bezierCurveTo(8, -34, 24, -24, 24, 0); }, 8);
        dot(ctx, '#c99bf2', oval(-14, 0, 11, 17)); dot(ctx, GOLD, star(-14, 0, 8));
        for (const side of [-1, 1]) eye(ctx, 7, side * 14, 6);
    },
    'pulsar-claw': ctx => {
        solid(ctx, '#c48cf5', c => { c.moveTo(-6, -5); c.quadraticCurveTo(12, -17, 32, -7); c.quadraticCurveTo(46, 0, 51, 10); c.quadraticCurveTo(34, 5, 24, 9); c.quadraticCurveTo(8, 14, -6, 7); c.quadraticCurveTo(-11, 1, -6, -5); }, 5);
        shine(ctx, 14, -6, 7, 2, -.05);
    },
    'pinwheel-face': ctx => { solid(ctx, PART_COLORS[0], circle(0, 0, 18)); for (const side of [-1, 1]) eye(ctx, 5, side * 7, 5); },
};

const BODY_BOX: Record<string, Box> = {
    sentinel: [31, 76, 54, 76], ricochet: [25, 74, 53, 74], ion: [26, 71, 49, 71], comet: [50, 44, 51, 44],
    pulsar: [43, 36, 27, 36], 'pulsar-claw': [12, 16, 54, 14], 'pinwheel-face': [21, 21, 21, 21],
};

/** The bubble a loose part floats in, ringed in that slot's colour. */
export function drawPartBubble(ctx: Ctx, slot: number): void {
    stamp(ctx, `bubble${slot}`, square(34), art => {
        dot(art, 'rgba(8, 4, 20, 0.32)', circle(1, 3, 30)); dot(art, WEAPON_THEME.bubble, circle(0, 0, 30));
        art.save(); art.beginPath(); circle(0, 0, 30)(art); art.clip(); dot(art, '#2c1c52', oval(-4, -9, 26, 20)); art.restore();
        art.strokeStyle = PART_COLORS[slot]; art.lineWidth = 2.5; art.beginPath(); art.arc(0, 0, 29, 0, TAU); art.stroke();
        art.strokeStyle = 'rgba(255, 255, 255, 0.45)'; art.lineWidth = 2; art.beginPath(); art.arc(0, 0, 24.5, -2.65, -2.05); art.stroke();
    });
}

export function drawPartArt(ctx: Ctx, weapon: string, slot: number): void {
    const paint = (PARTS[weapon] ?? PARTS.pinwheel)[slot];
    if (paint) stamp(ctx, `${weapon}${slot}`, square(27), paint);
}

/** The round plate under a finished weapon. Its rim is drawn live because it shows the phase. */
export function drawWeaponPlate(ctx: Ctx): void {
    stamp(ctx, 'plate', square(49), art => {
        dot(art, 'rgba(8, 4, 20, 0.35)', circle(1.5, 4, 44)); dot(art, WEAPON_THEME.bubble, circle(0, 0, 43)); dot(art, WEAPON_THEME.plate, circle(0, 0, 37));
        for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + .26; dot(art, '#6b4fa6', circle(Math.cos(a) * 33, Math.sin(a) * 33, 2)); }
    });
}

export function drawWeaponBody(ctx: Ctx, name: string): void {
    const paint = BODIES[name];
    if (paint) stamp(ctx, `body-${name}`, BODY_BOX[name], paint);
}

/** A highlight that stays top-left whichever way the weapon turns. */
export function drawWeaponGloss(ctx: Ctx, r: number): void { shine(ctx, -r * .48, -r * .55, r * .2, r * .11); }
