import type { SyncedGameState, SyncedPlayer } from '../types/synced';
import type { View } from '../render/shared';
import { MOVING_SHOT } from '../../server/practice/definitions';
import { RELIC } from '../../server/constants/gameConstants';
import { GOLD, INK } from '../render/bakedArt';

const DANGER = '#ff8f7d', SAFE = '#9ff0d6';
const TAU = Math.PI * 2;

function chevron(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number, color: string): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(-size * .45, -size); ctx.lineTo(size * .45, 0); ctx.lineTo(-size * .45, size);
  ctx.strokeStyle = INK; ctx.lineWidth = size * .95; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = size * .5; ctx.stroke(); ctx.restore();
}

/** Clip ray (ox, oy) + t * (dx, dy) for t in [from, to] to the visible world bounds. */
function clipRay(ox: number, oy: number, dx: number, dy: number, from: number, to: number, minX: number, maxX: number, minY: number, maxY: number): [number, number] | null {
  let lo = from, hi = to;
  for (const [o, d, min, max] of [[ox, dx, minX, maxX], [oy, dy, minY, maxY]] as const) {
    if (Math.abs(d) < 1e-6) { if (o < min || o > max) return null; continue; }
    const t1 = (min - o) / d, t2 = (max - o) / d;
    lo = Math.max(lo, Math.min(t1, t2));
    hi = Math.min(hi, Math.max(t1, t2));
  }
  return hi > lo ? [lo, hi] : null;
}

/** A row of chevrons marching the way the learner should go. */
function trail(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, from: number, to: number, px: number, color: string, march: number): void {
  const gap = 24 * px, count = Math.min(5, Math.floor((to - from) / gap));
  for (let i = 0; i < count; i++) {
    const at = from + (i + .5) * gap, wave = (march - i / 5 + 2) % 1;
    ctx.save(); ctx.globalAlpha *= .4 + .6 * Math.max(0, 1 - wave * 1.6);
    chevron(ctx, x + Math.cos(angle) * at, y + Math.sin(angle) * at, angle, 6 * px, color); ctx.restore();
  }
}

/**
 * The lesson's marks in the arena: a candy ring and a bouncing arrow on the one thing that matters now,
 * and a trail when the next step is to move. Display only; the server alone decides what counts.
 */
export function drawPracticeObjective(ctx: CanvasRenderingContext2D, state: SyncedGameState, view: View, me: SyncedPlayer | undefined, facing: number, timestamp: number, still: boolean): void {
  const goal = state.practice;
  if (!goal?.objectiveKind || goal.objectiveKind === 'placement' || ['complete', 'finished', 'choosing'].includes(goal.phase)) return;
  const target = state.players.get(goal.targetId);
  // Once it's in your cheeks there is nothing left in the arena to mark.
  if (target?.capturedBy) return;
  const x = target ? target.x + target.width / 2 : goal.objectiveX, y = target ? target.y + target.height / 2 : goal.objectiveY;
  const kind = goal.objectiveKind;
  const radius = target ? target.width / 2 + 14 : kind === 'hole' ? 104 : kind === 'relic' ? RELIC.RADIUS + 14 : kind === 'relay' ? RELIC.RELAY_RADIUS + 14 : 24;
  const px = ctx.canvas.width / Math.max(1, ctx.canvas.clientWidth) / view.scale; // one CSS pixel in world units
  const chased = goal.lesson === 'defense', color = chased ? DANGER : GOLD;
  const active = goal.phase === 'waiting' || goal.phase === 'resolving';
  ctx.save();
  if (goal.phase !== 'success') {
    // A creature's name sits on top of it, so the ring opens there instead of striking through it.
    const opening = target ? Math.min(1, 30 * px / radius) : 0, length = (TAU - 2 * opening) * radius;
    const step = length / Math.max(8, Math.round(length / (15 * px)));
    ctx.save(); ctx.translate(x, y); ctx.lineCap = 'round';
    ctx.setLineDash([step * .45, step * .55]); ctx.lineDashOffset = still ? 0 : -timestamp / 2600 * radius;
    ctx.beginPath(); ctx.arc(0, 0, radius, -Math.PI / 2 + opening, Math.PI * 1.5 - opening);
    ctx.strokeStyle = INK; ctx.lineWidth = 6.5 * px; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 3.5 * px; ctx.stroke(); ctx.restore();
    if (!chased && kind !== 'relay') {
      const bounce = still ? 0 : Math.abs(Math.sin(timestamp / 260)) * 8 * px;
      // Leave room for the name, crown and gems above a creature.
      chevron(ctx, x, y - radius - (target ? 56 : kind === 'relic' ? 30 : 14) * px - bounce, Math.PI / 2, 9 * px, color);
    }
  }
  if (active && me?.state === 'alive') {
    const mx = me.x + me.width / 2, my = me.y + me.height / 2, march = still ? .2 : timestamp / 900 % 1;
    const start = me.width / 2 + 20 * px, angle = Math.atan2(y - my, x - mx), reach = Math.hypot(x - mx, y - my) - radius - 8 * px;
    if (chased) trail(ctx, mx, my, 0, start, start + 100 * px, px, SAFE, march);
    else if (kind === 'relay') {
      // The ring starts off screen, so point the way from the relic itself in marks too big to miss.
      const { x: rx, y: ry } = state.relic, relicAngle = Math.atan2(y - ry, x - rx);
      if (ctx.canvas.clientWidth > 0 && ctx.canvas.clientWidth <= 560) {
        // On narrow phones keep directional marks on screen near both the giant and the relic.
        const pad = 22 * px, halfW = ctx.canvas.width / view.scale / 2 - pad, halfH = ctx.canvas.height / view.scale / 2 - pad;
        const minX = view.x - halfW, maxX = view.x + halfW, minY = view.y - halfH, maxY = view.y + halfH;
        const markPx = px * 1.15, gap = 24 * markPx;
        const onScreenTrail = (ox: number, oy: number, dir: number, from: number, to: number) => {
          if (to <= 0) return;
          const seg = clipRay(ox, oy, Math.cos(dir), Math.sin(dir), 0, to, minX, maxX, minY, maxY);
          if (!seg) return;
          let lo = Math.max(seg[0], from);
          if (seg[1] - lo < gap) lo = Math.max(seg[0], seg[1] - gap * 2);
          if (seg[1] - lo >= gap) trail(ctx, ox, oy, dir, lo, Math.min(seg[1], lo + gap * 4), markPx, GOLD, march);
          else if (seg[1] - seg[0] > 4 * px) {
            const at = (seg[0] + seg[1]) / 2;
            chevron(ctx, ox + Math.cos(dir) * at, oy + Math.sin(dir) * at, dir, 6 * markPx, GOLD);
          }
        };
        const giantDist = Math.hypot(x - mx, y - my), pastRing = giantDist <= me.width / 2 + radius;
        onScreenTrail(mx, my, pastRing ? relicAngle : angle, me.width / 2 + 14 * px, pastRing ? me.width / 2 + 14 * px + gap * 3 : giantDist - radius);
        onScreenTrail(rx, ry, relicAngle, RELIC.RADIUS + 14 * px, Math.hypot(x - rx, y - ry));
      } else {
        const from = RELIC.RADIUS + 26 * px;
        trail(ctx, rx, ry, relicAngle, from, Math.hypot(x - rx, y - ry) - radius, px * 1.6, GOLD, march);
      }
    } else if (goal.stage === 'grow' || goal.stage === 'collect' || goal.stage === 'finish' && goal.cue !== 'close') trail(ctx, mx, my, angle, start, reach, px, GOLD, march);
    else if (me.mouth) {
      // The same promise as the cannon's guide: this is where it flies if you let go now.
      ctx.setLineDash([1, 11 * px]); ctx.lineCap = 'round'; ctx.beginPath();
      ctx.moveTo(mx + Math.cos(facing) * start, my + Math.sin(facing) * start);
      ctx.lineTo(mx + Math.cos(facing) * (start + 110 * px), my + Math.sin(facing) * (start + 110 * px));
      ctx.strokeStyle = INK; ctx.lineWidth = 7 * px; ctx.stroke(); ctx.strokeStyle = '#fff3d6'; ctx.lineWidth = 4 * px; ctx.stroke(); ctx.setLineDash([]);
    }
  }
  if (goal.stage === 'lead' && goal.failures && goal.phase === 'waiting' && me?.gulping && target) {
    // Only coach the middle of a pass. At a turn the old direction would mislead.
    const ahead = Math.sign(target.movementVx) * (radius + 5);
    if (ahead && Math.abs(x + ahead - goal.objectiveX) < MOVING_SHOT.halfSpan) {
      ctx.beginPath(); ctx.arc(x + ahead, y, 6 * px, 0, TAU);
      ctx.strokeStyle = INK; ctx.lineWidth = 6 * px; ctx.stroke(); ctx.strokeStyle = GOLD; ctx.lineWidth = 3 * px; ctx.stroke();
    }
  }
  ctx.restore();
}
