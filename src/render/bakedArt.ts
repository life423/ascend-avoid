/**
 * Shared brush for baked arena art in the cosmic critter style: rounded solids, soft shading and a
 * dark outline of the same colour. Art is painted once per size and stamped, so it costs little per frame.
 */
export type Ctx = CanvasRenderingContext2D;
export type Paint = (ctx: Ctx) => void;
export const TAU = Math.PI * 2;
export const GOLD = '#ffd166', CREAM = '#fff3d6', INK = '#1a0f2e';

export function mix(color: string, to: number, k: number): string {
    const n = parseInt(color.slice(1), 16);
    return `rgb(${[n >> 16 & 255, n >> 8 & 255, n & 255].map(v => Math.round(v + (to - v) * k)).join(',')})`;
}

// Pixels per world unit. The arena zooms continuously, so sprites step between a few sizes.
const TIERS = [.5, 1, 2, 3];
const SPRITE_LIMIT = 64;
const sprites = new Map<string, HTMLCanvasElement>();

/** How far art reaches left, up, right and down of its origin. Tight boxes keep phones without a GPU fast. */
export type Box = readonly [left: number, top: number, right: number, bottom: number];
export const square = (reach: number): Box => [reach, reach, reach, reach];

/** Draw `paint` around the origin from a cached sprite. */
export function stamp(ctx: Ctx, key: string, [left, top, right, bottom]: Box, paint: Paint): void {
    const m = ctx.getTransform(), scale = Math.hypot(m.a, m.b);
    // Rotation can nudge the scale by a rounding error, which must not pick the next size up.
    const tier = TIERS.find(t => scale <= t * 1.001) ?? TIERS[TIERS.length - 1];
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
export function solid(ctx: Ctx, color: string, trace: Paint, shade = 6): void {
    ctx.beginPath(); trace(ctx); ctx.fillStyle = color; ctx.fill();
    ctx.save(); ctx.clip(); ctx.strokeStyle = mix(color, 0, .18); ctx.lineWidth = shade; ctx.stroke(); ctx.restore();
    ctx.strokeStyle = mix(color, 0, .62); ctx.lineWidth = 2.2; ctx.stroke();
}
export const circle = (x: number, y: number, r: number): Paint => ctx => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); };
export const oval = (x: number, y: number, rx: number, ry: number, turn = 0): Paint => ctx => ctx.ellipse(x, y, rx, ry, turn, 0, TAU);
export const pill = (x: number, y: number, w: number, h: number, r: number): Paint => ctx => {
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
};
export function dot(ctx: Ctx, color: string, trace: Paint): void { ctx.fillStyle = color; ctx.beginPath(); trace(ctx); ctx.fill(); }
export function shine(ctx: Ctx, x: number, y: number, rx: number, ry: number, turn = -.7): void { dot(ctx, 'rgba(255, 255, 255, 0.6)', oval(x, y, rx, ry, turn)); }
export function star(x: number, y: number, r: number): Paint {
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
export function band(ctx: Ctx, color: string, width: number, trace: Paint): void {
    ctx.beginPath(); trace(ctx);
    ctx.strokeStyle = mix(color, 0, .62); ctx.lineWidth = width + 3; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}
export function eye(ctx: Ctx, x: number, y: number, r: number): void {
    dot(ctx, INK, circle(x, y, r + 1.3)); dot(ctx, '#ffffff', circle(x, y, r));
    dot(ctx, INK, circle(x + r * .28, y, r * .6)); dot(ctx, '#ffffff', circle(x + r * .05, y - r * .28, r * .24));
}

export function petals(ctx: Ctx, color: string, count: number, at: number, rx: number, ry: number): void {
    for (let i = 0; i < count; i++) {
        ctx.save(); ctx.rotate(i * TAU / count); solid(ctx, color, oval(at, 0, rx, ry, .35), 5); shine(ctx, at + 2, -3, 3.4, 1.6, .2); ctx.restore();
    }
}
