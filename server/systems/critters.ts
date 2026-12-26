import type { GameState } from "../schema/GameState.js";
import type { PlayerSchema } from "../schema/PlayerSchema.js";
import { CritterSchema } from "../schema/CritterSchema.js";
import { GAME_CONSTANTS, RUSH } from "../constants/gameConstants.js";
import { constrainArenaPoint } from "../game/arenaBoundary.js";
import { gemClearOfHoles } from "../game/arenaPlacement.js";
import { sprayGems } from "./gems.js";

const { CRITTERS, GEMS, INHALE, PLAYER_STATE } = GAME_CONSTANTS;


/** How far (0..1) along the segment a→b first comes within radius of c, or Infinity if it never does. */
export function sweepAlong(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, radius: number): number {
  const dx = bx - ax, dy = by - ay, fx = ax - cx, fy = ay - cy;
  const c = fx * fx + fy * fy - radius * radius;
  if (c < 0) return 0;
  const a = dx * dx + dy * dy;
  if (a < 1e-9) return Infinity;
  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : Infinity;
}

/** Gems a critter hit knocks loose: a share within a floor and a ceiling, never below the knockout line. */
export function critterHitGems(targetGems: number): number {
  const spare = Math.floor(targetGems) - GEMS.SURVIVE_AT;
  if (spare <= 0) return 0;
  return Math.min(spare, CRITTERS.HIT_MAX, Math.max(CRITTERS.HIT_MIN, Math.ceil(targetGems * CRITTERS.HIT_SHARE)));
}

/** Somewhere open to put a critter: inside the arena, clear of black holes. */
function openSpot(state: GameState): { x: number; y: number } {
  const margin = CRITTERS.RADIUS + 40;
  let spot = { x: state.worldWidth / 2, y: state.worldHeight / 2 };
  for (let tries = 0; tries < 12; tries++) {
    spot = { x: margin + Math.random() * (state.worldWidth - 2 * margin), y: margin + Math.random() * (state.worldHeight - 2 * margin) };
    constrainArenaPoint(spot, state.worldWidth, state.worldHeight, margin);
    if (gemClearOfHoles(spot, state.blackHoles)) break;
  }
  return spot;
}

/** Lay out the arena's critters (public arenas, or a test world that asks). */
export function enableCritters(state: GameState): void {
  if (state.critters.length > 0) return;
  for (let i = 0; i < CRITTERS.COUNT; i++) {
    const spot = openSpot(state);
    const critter = new CritterSchema(spot.x, spot.y, i % 6);
    critter.turnAt = state.time + Math.random() * CRITTERS.TURN_MS_MAX;
    state.critters.push(critter);
  }
}

/** More critters for a round that features them, fewer again after. Only free ones are taken away. */
export function setCritterCount(state: GameState, count: number): void {
  for (let i = state.critters.length - 1; i >= 0 && state.critters.length > count; i--) {
    if (!state.critters[i]?.heldBy && !state.critters[i]?.flying) state.critters.splice(i, 1);
  }
  while (state.critters.length < count) {
    const spot = openSpot(state), critter = new CritterSchema(spot.x, spot.y, state.critters.length % 6);
    critter.turnAt = state.time + Math.random() * CRITTERS.TURN_MS_MAX;
    state.critters.push(critter);
  }
}

/** Pull critters in an inhaler's cone toward its mouth; one that reaches the mouth is held there. */
export function inhaleCritters(state: GameState, eater: PlayerSchema, mouthX: number, mouthY: number,
  inCone: (x: number, y: number) => number, deltaTime: number): void {
  if (eater.mouth) return;
  for (const critter of state.critters) {
    if (critter.heldBy || critter.respawnAt || critter.flying || eater.mouth) continue;
    const d = inCone(critter.x, critter.y);
    if (d < 0 && !touchingFront(eater, critter)) continue;
    if (d < 0 || d <= eater.width * 0.35 + critter.radius) {
      critter.hold(eater.sessionId);
      eater.mouth = "critter";
      return;
    }
    const step = Math.min(d, CRITTERS.PULL * deltaTime);
    critter.place(critter.x + ((mouthX - critter.x) / d) * step, critter.y + ((mouthY - critter.y) / d) * step);
  }
}

/** A critter touching your front (the same contact rule that catches creatures) is caught with no aiming. */
function touchingFront(eater: PlayerSchema, critter: CritterSchema): boolean {
  const dx = critter.x - (eater.x + eater.width / 2), dy = critter.y - (eater.y + eater.height / 2);
  const d = Math.hypot(dx, dy);
  if (d > eater.width / 2 + critter.radius + INHALE.CONTACT_GAP) return false;
  if (d < 1) return true;
  return (dx * Math.cos(eater.facing) + dy * Math.sin(eater.facing)) / d >= Math.cos((INHALE.CONTACT_ARC * Math.PI) / 180);
}

/** Spit the held critter along (dx, dy). Returns false when the mouth holds no critter. */
export function spitCritter(state: GameState, player: PlayerSchema, dx: number, dy: number): boolean {
  const critter = state.critters.find(c => c.heldBy === player.sessionId);
  if (!critter) return false;
  const out = player.width / 2 + critter.radius + 2;
  critter.launch(player.x + player.width / 2 + dx * out, player.y + player.height / 2 + dy * out, dx, dy, player.sessionId, state.time);
  return true;
}

/** A spat critter reached someone: gems knocked loose (never a knockout), then it scampers off. */
function hit(state: GameState, critter: CritterSchema, target: PlayerSchema, now: number): void {
  const by = critter.thrownBy;
  const tx = target.x + target.width / 2, ty = target.y + target.height / 2;
  const lost = critterHitGems(target.gems);
  if (lost > 0) {
    target.setGems(target.gems - lost, state.worldWidth, state.worldHeight);
    sprayGems(state, tx, ty, lost, now, target.sessionId);
  }
  const speed = Math.hypot(critter.vx, critter.vy) || 1;
  target.pushWithControl(critter.vx / speed, critter.vy / speed, 160);
  const thrower = state.players.get(by);
  if (thrower && !target.spawnProtected) {
    thrower.rush(now, RUSH.CRITTER_MS);
    // Good aim beats size: a much bigger creature is dazed, and lets go of anyone it's holding
    if (target.width >= thrower.width * CRITTERS.DAZE_RATIO && now >= target.stunImmuneUntil) target.stun(now, CRITTERS.DAZE_MS);
  }
  state.onEvent?.("impact", { x: Math.round(tx), y: Math.round(ty), size: Math.round(target.width), kind: "critter", byId: by, targetId: target.sessionId, gems: lost });
  state.onEvent?.("critterHit", { id: by, targetId: target.sessionId, gems: lost });
  critter.vanish(state.time + CRITTERS.RESPAWN_MS);
}

/**
 * Critters: back after a hit; parked in a mouth while held (dropped where the holder was if it lets
 * go); flying after a spit until they hit someone or land; otherwise wandering, and scurrying away
 * from whoever comes close.
 */
export function updateCritters(state: GameState, now: number, deltaTime: number): void {
  for (const critter of state.critters) {
    if (critter.respawnAt) {
      if (state.time < critter.respawnAt) continue;
      critter.respawnAt = 0;
      const spot = openSpot(state);
      critter.place(spot.x, spot.y);
      critter.turnAt = state.time;
      continue;
    }
    if (critter.heldBy) {
      const holder = state.players.get(critter.heldBy);
      if (holder && holder.state === PLAYER_STATE.ALIVE && holder.mouth === "critter" && !holder.capturedBy && !holder.flying) continue;
      if (holder && holder.mouth === "critter") holder.mouth = "";
      critter.heldBy = "";
      const spot = holder ? { x: holder.x + holder.width / 2, y: holder.y + holder.height / 2 } : openSpot(state);
      constrainArenaPoint(spot, state.worldWidth, state.worldHeight, critter.radius + 2);
      critter.place(spot.x, spot.y);
      critter.land(state.time);
      continue;
    }
    if (critter.flying) {
      const fromX = critter.x, fromY = critter.y;
      critter.x += critter.vx * deltaTime;
      critter.y += critter.vy * deltaTime;
      const before = { x: critter.x, y: critter.y };
      constrainArenaPoint(critter, state.worldWidth, state.worldHeight, critter.radius + 2);
      // Sweep the whole step (a spat critter moves ~30 px a tick), taking the first creature along the path.
      let target: PlayerSchema | null = null, firstAlong = Infinity;
      for (const player of state.players.values()) {
        if (player.sessionId === critter.thrownBy || player.state !== PLAYER_STATE.ALIVE || player.spawnProtected || player.capturedBy || player.flying) continue;
        const along = sweepAlong(fromX, fromY, critter.x, critter.y, player.x + player.width / 2, player.y + player.height / 2, player.width / 2 + critter.radius);
        if (along < firstAlong) { firstAlong = along; target = player; }
      }
      if (target) hit(state, critter, target, now);
      else if (state.time >= critter.flightEndsAt || before.x !== critter.x || before.y !== critter.y) critter.land(state.time);
      continue;
    }
    // Wandering: turn now and then; scurry from the nearest creature within reach.
    let fleeX = 0, fleeY = 0, nearest = Infinity;
    for (const player of state.players.values()) {
      if (player.state !== PLAYER_STATE.ALIVE) continue;
      const dx = critter.x - (player.x + player.width / 2), dy = critter.y - (player.y + player.height / 2);
      const gap = Math.hypot(dx, dy) - player.width / 2;
      if (gap < CRITTERS.FLEE_RANGE && gap < nearest) { nearest = gap; const d = Math.hypot(dx, dy) || 1; fleeX = dx / d; fleeY = dy / d; }
    }
    if (nearest < Infinity) {
      critter.facing = Math.atan2(fleeY, fleeX);
      critter.vx = fleeX * CRITTERS.FLEE_SPEED;
      critter.vy = fleeY * CRITTERS.FLEE_SPEED;
    } else {
      if (state.time >= critter.turnAt) {
        critter.facing += (Math.random() - 0.5) * Math.PI * 1.2;
        critter.turnAt = state.time + CRITTERS.TURN_MS_MIN + Math.random() * (CRITTERS.TURN_MS_MAX - CRITTERS.TURN_MS_MIN);
      }
      critter.vx = Math.cos(critter.facing) * CRITTERS.WANDER_SPEED;
      critter.vy = Math.sin(critter.facing) * CRITTERS.WANDER_SPEED;
    }
    const next = { x: critter.x + critter.vx * deltaTime, y: critter.y + critter.vy * deltaTime };
    constrainArenaPoint(next, state.worldWidth, state.worldHeight, critter.radius + 30);
    // Turned back by the wall: face along the new heading so it doesn't push into it forever
    if (Math.abs(next.x - critter.x - critter.vx * deltaTime) > 1e-6 || Math.abs(next.y - critter.y - critter.vy * deltaTime) > 1e-6) {
      critter.facing = Math.atan2(state.worldHeight / 2 - next.y, state.worldWidth / 2 - next.x) + (Math.random() - 0.5);
    }
    critter.x = next.x;
    critter.y = next.y;
  }
}
