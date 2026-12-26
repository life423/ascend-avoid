import type { PracticeLesson } from '../../server/practice/definitions';
import { drawCreature } from '../render/creatures';
import { drawCritter } from '../render/critters';
import { drawHoleEyes, drawHoleMaw } from '../render/blackHoleArt';
import { drawWeaponBody, drawWeaponPlate } from '../render/weaponArt';
import { drawGem } from '../render/world';
import { dot, GOLD, INK, mix, oval, solid, star } from '../render/bakedArt';
import type { Ctx } from '../render/bakedArt';

export type Mood = 'calm' | 'cheer' | 'oops';
const UP = Math.PI / 2; // creatures face +y in this frame, so their faces sit upright
const GUIDE = '#b794ff';

/** Paint in a 100-unit square, sharp on any screen. */
function paint(canvas: HTMLCanvasElement, css: number, draw: (ctx: Ctx) => void): void {
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = canvas.height = Math.round(css * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(canvas.width / 100, canvas.height / 100);
  draw(ctx);
}

/** The owl who runs the lessons. */
export function drawGuide(canvas: HTMLCanvasElement, mood: Mood): void {
  paint(canvas, 72, ctx => {
    drawCreature(ctx, 50, 55, 76, GUIDE, UP, 0, '', false, 0, mood === 'oops', null, 'owlet');
    // A little gold graduation cap tells the guide apart from the players.
    ctx.lineJoin = 'round';
    solid(ctx, '#4b2b86', c => { c.moveTo(29, 17); c.lineTo(71, 17); c.lineTo(67, 29); c.quadraticCurveTo(50, 34, 33, 29); c.closePath(); }, 3);
    solid(ctx, '#6a42b5', c => { c.moveTo(50, 3); c.lineTo(84, 14); c.lineTo(50, 25); c.lineTo(16, 14); c.closePath(); }, 3);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(50, 14); ctx.quadraticCurveTo(76, 13, 79, 29); ctx.stroke();
    dot(ctx, GOLD, oval(79, 32, 4, 5));
    if (mood === 'cheer') for (const [x, y, r] of [[12, 40, 8], [90, 52, 7], [14, 84, 6]]) solid(ctx, GOLD, star(x, y, r), 2);
  });
}

const RED = '#FF5252', ORANGE = '#FF9800', YELLOW = '#FFEB3B';
const PICTURES: Record<PracticeLesson, (ctx: Ctx) => void> = {
  basics: ctx => {
    drawCreature(ctx, 36, 56, 52, RED, .1, 0, '', true, 0, false, null, 'burr');
    drawCritter(ctx, 80, 56, 12, 5, Math.PI, false, 0);
    drawGem(ctx, 74, 22, 9); drawGem(ctx, 50, 14, 6);
  },
  combat: ctx => {
    drawCreature(ctx, 28, 64, 46, RED, -.5, 0, '', false, 0, false, null, 'burr');
    ctx.strokeStyle = GOLD; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.setLineDash([1, 8]);
    ctx.beginPath(); ctx.moveTo(53, 49); ctx.lineTo(66, 41); ctx.stroke(); ctx.setLineDash([]);
    drawCreature(ctx, 78, 32, 34, YELLOW, Math.PI - .5, 0, '', false, 0, true, null, 'zap');
  },
  defense: ctx => {
    drawCreature(ctx, 24, 50, 52, ORANGE, 0, 0, '', true, 0, false, null, 'pounce');
    ctx.strokeStyle = '#a8f0ff'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (const [r, a] of [[19, .75], [27, .6]]) { ctx.beginPath(); ctx.arc(80, 50, r, Math.PI - a, Math.PI + a); ctx.stroke(); }
    drawCreature(ctx, 80, 50, 32, RED, 0, 0, '', false, 0, false, null, 'burr');
  },
  blackhole: ctx => {
    ctx.save(); ctx.translate(50, 52); ctx.scale(.46, .46); drawHoleMaw(ctx, 64, true, 0); drawHoleEyes(ctx, 64, 'open'); ctx.restore();
    drawGem(ctx, 12, 18, 8); drawGem(ctx, 88, 86, 7);
  },
  weapon: ctx => { ctx.save(); ctx.translate(50, 50); ctx.scale(1.15, 1.15); drawWeaponPlate(ctx); drawWeaponBody(ctx, 'pulsar'); ctx.restore(); },
  asteroid: ctx => {
    ctx.save(); ctx.translate(60, 60); ctx.rotate(.8); ctx.lineJoin = 'round';
    for (const [w, reach, color] of [[21, 72, '#ff8a4c'], [13, 56, GOLD]] as const) dot(ctx, color, c => { c.moveTo(-w, 2); c.quadraticCurveTo(-w * .7, -reach * .5, 0, -reach); c.quadraticCurveTo(w * .7, -reach * .5, w, 2); c.closePath(); });
    ctx.restore();
    solid(ctx, '#8f7ab8', c => { [[60, 34], [80, 41], [87, 60], [78, 80], [58, 86], [39, 76], [34, 56], [43, 40]].forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); });
    for (const [x, y, r] of [[50, 72, 5], [76, 72, 4], [50, 50, 3.5]]) dot(ctx, mix('#8f7ab8', 0, .3), oval(x, y, r, r));
    for (const x of [55, 70]) { dot(ctx, INK, oval(x, 60, 3.4, 4.4)); dot(ctx, '#fff', oval(x - 1, 58.4, 1.2, 1.4)); }
  },
};
export function drawLesson(canvas: HTMLCanvasElement, id: PracticeLesson): void { paint(canvas, 72, PICTURES[id]); }
