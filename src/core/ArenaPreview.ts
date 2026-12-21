import { GEMS, PLAYER_COLORS, WORLD } from '../../server/constants/gameConstants';
import { drawCreature } from '../render/creatures';
import { speciesFor } from '../render/critters';
import { drawFloor } from '../render/floor';
import { drawGem, gemColor } from '../render/world';
import type { View } from '../render/shared';

type Point = { x: number; y: number };
type ScreenBounds = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;

/** Keep the chase visible outside the entry dialog on both portrait and landscape screens. */
function previewAnchor(canvas: ScreenBounds, card?: ScreenBounds): Point {
    if (!card) return { x: .5, y: .5 };
    const left = Math.max(0, card.left - canvas.left);
    const right = Math.max(0, canvas.right - card.right);
    const top = Math.max(0, card.top - canvas.top);
    const bottom = Math.max(0, canvas.bottom - card.bottom);
    const strips = [
        { room: top, x: .5, y: top / (2 * canvas.height) },
        { room: bottom, x: .5, y: 1 - bottom / (2 * canvas.height) },
        { room: right, x: 1 - right / (2 * canvas.width), y: .5 },
        { room: left, x: left / (2 * canvas.width), y: .5 },
    ].filter(strip => strip.room >= 32);
    // The small tie allowance avoids flipping sides due to subpixel layout differences.
    strips.sort((a, b) => Math.abs(a.room - b.room) <= 1 ? 0 : b.room - a.room);
    return strips[0] ?? { x: .5, y: .5 };
}

/** Local welcome scene. Never run game physics, reserve a seat or stream a match behind the dialog. */
export class ArenaPreview {
    private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    private readonly gems = Array.from({ length: GEMS.FIELD_COUNT }, (_, i) => ({
        x: Math.random() * WORLD.WIDTH, y: Math.random() * WORLD.HEIGHT, color: gemColor(String(i)),
    }));
    private lastFrame = 0;
    private elapsed = 0;

    draw(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, timestamp: number,
        card?: ScreenBounds, editing = false): View {
        const { width, height } = canvas;
        if (this.lastFrame && !editing && !this.reducedMotion.matches) {
            this.elapsed += Math.max(0, Math.min(50, timestamp - this.lastFrame));
        }
        this.lastFrame = timestamp;
        const t = this.elapsed / 1000;
        const scale = Math.max(Math.min(width, height) / 1040, width / 3500, height / 3500);
        const view = {
            x: WORLD.WIDTH / 2 + Math.sin(t * .27) * 190,
            y: WORLD.HEIGHT / 2 + Math.sin(t * .34) * 130,
            width: width / scale, height: height / scale, scale,
        };
        const anchor = previewAnchor(canvas.getBoundingClientRect(), card);
        ctx.save();
        ctx.setTransform(scale, 0, 0, scale, width / 2 - view.x * scale, height / 2 - view.y * scale);
        drawFloor(ctx, { worldWidth: WORLD.WIDTH, worldHeight: WORLD.HEIGHT }, view);
        for (const gem of this.gems) {
            if (Math.abs(gem.x - view.x) < view.width / 2 + 12 && Math.abs(gem.y - view.y) < view.height / 2 + 12) {
                drawGem(ctx, gem.x, gem.y, 6, gem.color);
            }
        }

        // Run the chase along the longer edge of the clear strip, keeping the pair in frame.
        const horizontal = anchor.x === .5;
        const cx = view.x + (anchor.x - .5) * view.width;
        const cy = view.y + (anchor.y - .5) * view.height;
        const along = 225, across = 94;
        const angle = t * .6;
        const x = cx + (horizontal ? along * Math.sin(angle) : across * Math.cos(angle));
        const y = cy + (horizontal ? across * Math.cos(angle) : along * Math.sin(angle));
        const lead = angle + 1.24 + .08 * Math.cos(t);
        const tx = cx + (horizontal ? along * Math.sin(lead) : across * Math.cos(lead));
        const ty = cy + (horizontal ? across * Math.cos(lead) : along * Math.sin(lead));
        const heading = Math.atan2(-across * Math.sin(lead), along * Math.cos(lead));
        drawCreature(ctx, x, y, 134, PLAYER_COLORS[4], Math.atan2(ty - y, tx - x), 0, '', false, 0, false, null, speciesFor(4));
        drawCreature(ctx, tx, ty, 57, PLAYER_COLORS[1], horizontal ? heading : Math.PI / 2 - heading, 0, '', false, 0, false, null, speciesFor(1));
        const opacity = ctx.globalAlpha;
        for (let i = 0; i < 5; i++) {
            const angle = i * Math.PI * .4 + t * .18;
            const px = view.x + Math.cos(angle) * view.width * .39;
            const py = view.y + Math.sin(angle) * view.height * .39;
            const clearance = Math.min(Math.hypot(px - x, py - y), Math.hypot(px - tx, py - ty));
            if (clearance < 130) continue;
            ctx.globalAlpha = opacity * Math.min(1, (clearance - 130) / 140);
            const facing = Math.atan2(Math.cos(angle) * view.height, -Math.sin(angle) * view.width);
            drawCreature(ctx, px, py, 46 + 12 * i, PLAYER_COLORS[i + 5], facing, 0, '', false, 0, false, null, speciesFor(i + 5));
        }
        ctx.restore();
        return view;
    }
}
