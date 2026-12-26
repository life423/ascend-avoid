import type { MultiplayerMode } from '../modes/MultiplayerMode';
import type { SyncedGameState } from '../types/synced';
import { FONT, HUD_FONT } from './style';
import { formatGems } from '../utils/score';

export interface CannonHitEffect { x: number; y: number; size: number; angle: number; lost: number; out: boolean; targetId: string; local: boolean; at: number }

const POP_MS = 720

/** A comic-book burst with a word in it, behind the numbers: the shot you fired, or took, landed. */
function drawPop(ctx: CanvasRenderingContext2D, r: number, unit: number, age: number, out: boolean, reduced: boolean): void {
  if (age > POP_MS) return;
  const grow = reduced ? 1 : age < 90 ? .4 + age / 90 * .85 : 1.25 - Math.min(1, (age - 90) / 110) * .25;
  const size = Math.max(46 * unit, Math.min(95 * unit, r * 1.25)) * (out ? 1.25 : 1) * grow;
  ctx.save();
  ctx.globalAlpha = Math.min(1, (POP_MS - age) / 200);
  ctx.rotate(-.12);
  for (const [scale, color] of [[1.12, '#07111e'], [1, out ? '#ff5f7a' : '#ffb02e'], [.8, '#fff4c9']] as const) {
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * Math.PI * 2, reach = size * scale * (i % 2 ? .66 : 1 + .14 * Math.sin(i * 2.4));
      ctx.lineTo(Math.cos(a) * reach * 1.25, Math.sin(a) * reach * .85);
    }
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  }
  ctx.font = `700 ${size * .52}px ${HUD_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const word = out ? 'KAPOW!' : 'BONK!';
  ctx.lineWidth = size * .11; ctx.strokeStyle = '#07111e'; ctx.strokeText(word, 0, size * .03, size * 1.75);
  ctx.fillStyle = out ? '#ff5f7a' : '#ff8a1e'; ctx.fillText(word, 0, size * .03, size * 1.75);
  ctx.restore();
}

/** Stars flung away from the contact along the shot. */
function drawStars(ctx: CanvasRenderingContext2D, r: number, unit: number, age: number, angle: number, out: boolean): void {
  const t = age / 650;
  if (t >= 1) return;
  ctx.fillStyle = '#ffd84d'; ctx.globalAlpha = 1 - t * t;
  const count = out ? 14 : 9;
  for (let i = 0; i < count; i++) {
    const a = angle + (i / count) * Math.PI * 2, reach = r + (40 + (i * 37 % 50)) * unit * (1 - (1 - t) ** 3) * (out ? 2 : 1.5);
    const s = (4 + i % 3 * 2) * unit * (1 - t * .5), x = Math.cos(a) * reach, y = Math.sin(a) * reach;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) { const b = k / 10 * Math.PI * 2 + t * 5, q = k % 2 ? s * .45 : s; ctx.lineTo(x + Math.cos(b) * q, y + Math.sin(b) * q); }
    ctx.closePath(); ctx.fill();
  }
}

/** Authoritative contact feedback. No damage, rewards, input delay or simulation hit-stop. */
export function drawCannonHits(mode: MultiplayerMode, ctx: CanvasRenderingContext2D, state: SyncedGameState, now: number): void {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const unit = mode.cssScale / Math.max(.001, Math.abs(ctx.getTransform().a));
  mode.cannonHits = mode.cannonHits.filter(hit => now - hit.at < 900);
  for (const hit of mode.cannonHits) {
    const age = now - hit.at, t = Math.min(1, age / 520), r = Math.max(18 * unit, hit.size / 2);
    ctx.save(); ctx.translate(hit.x, hit.y);
    // A short directional shock fan and shell rim read at phone scale, even when text banners are hidden.
    if (!reduced && age < 520) {
      ctx.globalAlpha = (1 - t) * .85;
      ctx.strokeStyle = hit.out ? '#ffe3b0' : '#ffd27f'; ctx.lineWidth = (2 + (1 - t) * 3) * unit;
      ctx.beginPath(); ctx.arc(0, 0, r * (1 + .65 * t), hit.angle - 1.2, hit.angle + 1.2); ctx.stroke();
      for (let i = 0; i < 9; i++) {
        const angle = hit.angle + (i - 4) * .24, inner = r * (1 + t * .85), outer = inner + (10 + (1 - t) * 18) * unit;
        ctx.lineWidth = (i % 2 ? 1.3 : 2) * unit; ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner); ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer); ctx.stroke();
      }
    }
    if (age < 260) {
      ctx.globalAlpha = (1 - age / 260) * (reduced ? .55 : .85);
      ctx.strokeStyle = '#fff4df'; ctx.lineWidth = 3 * unit;
      ctx.beginPath(); ctx.arc(0, 0, r * .97, 0, Math.PI * 2); ctx.stroke();
    }
    if (hit.local) {
      if (!reduced) drawStars(ctx, r, unit, age, hit.angle, hit.out);
      if (hit.lost > 0 || hit.out) drawPop(ctx, r, unit, age, hit.out, reduced);
      const target = state.players.get(hit.targetId), lift = reduced ? 0 : Math.min(18, age / 40);
      const dx = target?.state === 'alive' ? target.x + target.width / 2 - hit.x : 0;
      const dy = target?.state === 'alive' ? target.y + target.height / 2 - hit.y : 0;
      ctx.globalAlpha = Math.min(1, (900 - age) / 220);
      ctx.font = `800 ${13 * unit}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      const label = hit.out ? 'SHATTERED' : hit.lost > 0 ? `−${formatGems(hit.lost)} gems` : 'SHIELDED';
      ctx.lineWidth = 4 * unit; ctx.strokeStyle = '#07111e'; ctx.strokeText(label, dx, dy - r - (16 + lift) * unit);
      ctx.fillStyle = hit.out ? '#ffe3b0' : '#fff4df'; ctx.fillText(label, dx, dy - r - (16 + lift) * unit);
    }
    ctx.restore();
  }
}
