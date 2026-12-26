import { earnCritter } from './critters.js';
import { gemFactor } from '../game/roundTwist.js';
import type { Box } from "../game/movement.js";
import type { GameState } from "../schema/GameState.js";
import { arenaClearance, arenaCornerRadius, constrainArenaPoint } from '../game/arenaBoundary.js';
import { PlayerSchema } from "../schema/PlayerSchema.js";
import { GemSchema } from "../schema/GemSchema.js";
import { GAME_CONSTANTS } from "../constants/gameConstants.js";
import { randomFloorPoint, closestFloorPoint, isFloor } from '../game/layouts.js';
import { gemClearOfHoles, clearGemPoint } from '../game/arenaPlacement.js';
import { gustGemsLoose } from '../game/gustGems.js';

const { GEMS, PLAYER_STATE, SHIFT } = GAME_CONSTANTS;

/**
 * The jackpot goes to whoever stands on it alone for JACKPOT_CLAIM_MS. A shove starts their
 * claim over, and while two or more are on it, nobody's claim moves.
 */
export function updateJackpot(state: GameState, deltaTime: number) : void {
  if (!state.jackpotOn || state.time < state.jackpotLandsAt) return;
  const on: PlayerSchema[] = [];
  state.players.forEach((player) => {
    if (player.state !== PLAYER_STATE.ALIVE || player.capturedBy || player.flying || player.stunned || player.sliding) return;
    const box = player.hitBox();
    const dx = Math.max(box.x - state.jackpotX, 0, state.jackpotX - (box.x + box.width));
    const dy = Math.max(box.y - state.jackpotY, 0, state.jackpotY - (box.y + box.height));
    if (Math.hypot(dx, dy) <= SHIFT.JACKPOT_RADIUS) on.push(player);
  });
  if (on.length === 0) {
    if (state.jackpotHolder) state.jackpotHolder = "";
    if (state.jackpotProgress) state.jackpotProgress = 0;
    return;
  }
  if (on.length > 1) return;
  const claimant = on[0];
  if (claimant.sessionId !== state.jackpotHolder || claimant.sliding) {
    state.jackpotHolder = claimant.sessionId;
    state.jackpotProgress = 0;
    if (claimant.sliding) return;
  }
  state.jackpotProgress = Math.min(1, state.jackpotProgress + (deltaTime * 1000) / SHIFT.JACKPOT_CLAIM_MS);
  if (state.jackpotProgress < 1) return;
  claimant.setGems(claimant.gems + SHIFT.JACKPOT_VALUE, state.worldWidth, state.worldHeight);
  state.jackpotOn = false;
  state.onEvent?.("jackpot", { byId: claimant.sessionId, by: claimant.name, value: SHIFT.JACKPOT_VALUE });
}

/** Replenish outside every live pickup box, so a stationary giant cannot farm fresh spawns underneath it. */
export function topUpField(state: GameState, initial = false) : void {
  const elapsed = Math.max(0, state.time - state.fieldReplenishAt) / 1000;
  state.fieldReplenishAt = state.time;
  state.fieldReplenishCredit = Math.min(GEMS.FIELD_REPLENISH_PER_S, state.fieldReplenishCredit + elapsed * GEMS.FIELD_REPLENISH_PER_S);
  if (state.fieldGems >= state.fieldGemTarget || state.gems.size >= GEMS.MAX_GEMS) return;
  if (!initial && state.fieldReplenishCredit < 1) return;
  const spacing = GEMS.FIELD_SPACING, grid = new Map<number, Point[]>();
  const bodies = [...state.players.values()].filter(p => p.state === PLAYER_STATE.ALIVE && !p.capturedBy);
  for (const gem of state.gems.values()) addPoint(grid, gem, spacing);
  while (state.fieldGems < state.fieldGemTarget && state.gems.size < GEMS.MAX_GEMS && (initial || state.fieldReplenishCredit >= 1)) {
    let best: Point | null = null, clearance = -1;
    for (let attempt = 0; attempt < 64; attempt++) {
      const p = state.shiftPhase === 'shift' && state.layout ? randomFloorPoint(state.layout) : { x: 40 + Math.random() * (state.worldWidth - 80), y: 40 + Math.random() * (state.worldHeight - 80) };
      const padding = GEMS.RADIUS + 8;
      if (arenaClearance(p.x, p.y, state.worldWidth, state.worldHeight) < 40) continue;
      if (!gemClearOfHoles(p, state.blackHoles)) continue;
      if (bodies.some(body => p.x > body.x - padding && p.x < body.x + body.width + padding && p.y > body.y - padding && p.y < body.y + body.height + padding)) continue;
      const distance = Math.min(spacing, ...nearPoints(grid, p, spacing).map(q => Math.hypot(p.x - q.x, p.y - q.y)));
      if (distance > clearance) { best = p; clearance = distance; }
      if (distance >= spacing) break;
    }
    // A crowded map may temporarily have fewer field gems; never fall back inside a pickup box.
    if (!best) break;
    const previousCount = state.fieldGems;
    state.addGem(best.x, best.y);
    if (state.fieldGems === previousCount) break;
    addPoint(grid, best, spacing);
    if (!initial) state.fieldReplenishCredit--;
  }
  if (initial && state.fieldGems > 0) state.fieldReplenishCredit = 0;
}

interface Point { x: number; y: number }
// A signed 16-bit column is more than enough even at the smallest spacing, including edge neighbors.
const pointKey = (x: number, y: number) => x * 65536 + y;
function addPoint<T extends Point>(grid: Map<number, T[]>, p: T, cell: number): void {
  const key = pointKey(Math.floor(p.x / cell), Math.floor(p.y / cell));
  const bucket = grid.get(key);
  if (bucket) bucket.push(p); else grid.set(key, [p]);
}
function nearPoints<T extends Point>(grid: Map<number, T[]>, p: Point, cell: number): T[] {
  const x = Math.floor(p.x / cell), y = Math.floor(p.y / cell), result: T[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const bucket = grid.get(pointKey(x + dx, y + dy));
    if (bucket) result.push(...bucket);
  }
  return result;
}

/** A cheap spatial pass gently opens up settled piles; airborne drops and live sprays retain their paths. */
export function spreadSettledGems(state: GameState): void {
  const spacing = GEMS.SETTLED_SPACING;
  for (const gem of state.gems.values()) if (gem.settled() && !gemClearOfHoles(gem, state.blackHoles)) {
    const spot = clearGemPoint(gem, state.blackHoles, state.worldWidth, state.worldHeight);
    if (spot) gem.moveTo(spot.x, spot.y);
  }
  const points = [...state.gems.values()].filter(g => g.settled()).map((gem, order) => ({ x: gem.x, y: gem.y, gem, order, pushX: 0, pushY: 0 }));
  const grid = new Map<number, typeof points>();
  for (const p of points) addPoint(grid, p, spacing);
  for (const p of points) for (const other of nearPoints(grid, p, spacing)) {
    if (other.order <= p.order) continue;
    const dx = p.x - other.x, dy = p.y - other.y;
    if (Math.abs(dx) >= spacing || Math.abs(dy) >= spacing) continue;
    const d = Math.hypot(dx, dy);
    if (d >= spacing) continue;
    const angle = (p.order + other.order * 7) * 2.399963;
    const ux = d > 0 ? dx / d : Math.cos(angle), uy = d > 0 ? dy / d : Math.sin(angle);
    const force = Math.min(100, Math.max(18, (spacing - d) * 4));
    p.pushX += ux * force; p.pushY += uy * force;
    other.pushX -= ux * force; other.pushY -= uy * force;
  }
  for (const p of points) {
    const speed = Math.hypot(p.pushX, p.pushY);
    if (speed > 0) p.gem.blow(Math.atan2(p.pushY, p.pushX), Math.min(120, speed));
  }
}

// Rebuild only after the last movement of this tick's gems. Pickups remove gems in
// player order. Traffic spills created later cannot be collected until their pickup delay.
const CELL = 160;
export class GemPickupGrid {
  private readonly cells: string[][] = [];
  private columns = 0;
  private rows = 0;

  rebuild(state: GameState): void {
    this.columns = Math.max(1, Math.ceil(state.worldWidth / CELL));
    this.rows = Math.max(1, Math.ceil(state.worldHeight / CELL));
    while (this.cells.length < this.columns * this.rows) this.cells.push([]);
    for (const cell of this.cells) cell.length = 0;
    state.gems.forEach((gem, id) => {
      this.cells[this.row(gem.y) * this.columns + this.column(gem.x)].push(id);
    });
  }

  private column(x: number): number { return Math.max(0, Math.min(this.columns - 1, Math.floor(x / CELL))); }
  private row(y: number): number { return Math.max(0, Math.min(this.rows - 1, Math.floor(y / CELL))); }

  forEachNear(state: GameState, path: Box, visit: (gem: GemSchema, id: string) => void): void {
    const left = this.column(path.x - GEMS.RADIUS), right = this.column(path.x + path.width + GEMS.RADIUS);
    const top = this.row(path.y - GEMS.RADIUS), bottom = this.row(path.y + path.height + GEMS.RADIUS);
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        for (const id of this.cells[row * this.columns + col]) {
          const gem = state.gems.get(id); // Another player may have collected it this tick.
          if (gem) visit(gem, id);
        }
      }
    }
  }
}

/** Pick up every gem the player is touching */
export function collectGems(state: GameState, player: PlayerSchema, now: number, fromX = player.x, fromY = player.y, grid?: GemPickupGrid) : void {
  // Everything the player passed over this tick counts, so a skid can't skip a gem
  // (unless they were moved somewhere else entirely, like a respawn)
  const moved = Math.hypot(player.x - fromX, player.y - fromY);
  const path = moved > 300
    ? player
    : {
        x: Math.min(fromX, player.x),
        y: Math.min(fromY, player.y),
        width: player.width + Math.abs(player.x - fromX),
        height: player.height + Math.abs(player.y - fromY),
      };
  let collected = 0;
  const factor = gemFactor(state, state.time);
  const taken: string[] = [];
  const who = player.sessionId;
  const take = (gem: GemSchema, id: string) => {
    if (!gem.touches(path, now, who)) return;
    collected += gem.sprayed ? gem.value : gem.value * factor;
    taken.push(id);
    if (!gem.sprayed) state.fieldGems--;
  };
  if (grid) grid.forEachNear(state, path, take);
  else state.gems.forEach(take);
  if (collected === 0) return;
  taken.forEach((id) => state.gems.delete(id));
  player.setGems(player.gems + collected, state.worldWidth, state.worldHeight);
  earnCritter(state, player, collected);
}

/** Burst gems outward from a point, spread around the circle; big piles make bigger gems */
export function sprayGems(state: GameState, centerX: number, centerY: number, total: number, now: number, owner = "", ownerDelayMs: number = GEMS.OWNER_PICKUP_DELAY_MS) : void {
  // Browsers draw a burst for anything more than a gem or two
  if (total >= 3) state.onEvent?.("burst", { x: Math.round(centerX), y: Math.round(centerY), count: total });
  const room = Math.max(1, GEMS.MAX_GEMS - state.gems.size);
  const pieces = Math.min(total, GEMS.SPRAY_PIECES, room);
  const turn = Math.random() * Math.PI * 2;
  for (let i = 0; i < pieces; i++) {
    const value = Math.floor(total / pieces) + (i < total % pieces ? 1 : 0);
    const gem = new GemSchema(centerX, centerY, value);
    const angle = turn + (i / pieces) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
    const speed = GEMS.SPRAY_SPEED_MIN + Math.random() * (GEMS.SPRAY_SPEED_MAX - GEMS.SPRAY_SPEED_MIN);
    gem.spray(angle, speed, now, owner, ownerDelayMs);
    state.gems.set(`g${state.nextGemId++}`, gem);
  }
}

/** Advance loose gems before the pickup grid is rebuilt. */
export function moveGems(state: GameState, deltaTime: number, now: number): void {
  const expired: string[] = [];
  const layout = state.shiftPhase === "shift" ? state.layout : null;
  const width = state.worldWidth, height = state.worldHeight;
  const inset = Math.max(arenaCornerRadius(width, height), GEMS.RADIUS + 2);
  state.gems.forEach((gem, id) => {
    if (!gem.update(deltaTime, width, height, now)) {
      expired.push(id);
      return;
    }
    gem.unlock(now);
    const x = gem.x, y = gem.y;
    // Inside the straight-sided core, projecting onto the rounded boundary is a no-op.
    if (x < inset || x > width - inset || y < inset || y > height - inset) {
      const bounded = { x, y };
      constrainArenaPoint(bounded, width, height, GEMS.RADIUS + 2);
      if (Math.hypot(bounded.x - x, bounded.y - y) > 1e-6) gem.moveTo(bounded.x, bounded.y);
    }
    // During a shift, gems stop at the floor's edge instead of sliding out over the void
    if (layout && !isFloor(layout, gem.x, gem.y)) {
      const spot = closestFloorPoint(layout, gem.x, gem.y, 12);
      gem.moveTo(spot.x, spot.y);
    }
  });
  expired.forEach((id) => state.gems.delete(id));
}

/**
 * A puff or gust shoved this creature: knock some of its gems loose (see gustGemsLoose). They spray
 * out like any hit, and the usual owner delay gives the puffer the first chance to grab them.
 */
export function shakeGemsLoose(state: GameState, target: PlayerSchema, byId: string, now: number): number {
  if (target.state !== PLAYER_STATE.ALIVE || target.spawnProtected || target.capturedBy || target.flying) return 0;
  const lost = gustGemsLoose(target.gems);
  if (lost <= 0) return 0;
  const centerX = target.x + target.width / 2;
  const centerY = target.y + target.height / 2;
  target.setGems(target.gems - lost, state.worldWidth, state.worldHeight);
  sprayGems(state, centerX, centerY, lost, now, target.sessionId);
  state.onEvent?.('gustGems', { id: byId, targetId: target.sessionId, gems: lost });
  return lost;
}
