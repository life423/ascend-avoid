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
  state.critterTarget = count;
  for (let i = state.critters.length - 1; i >= 0 && state.critters.length > count; i--) {
    if (!state.critters[i]?.heldBy && !state.critters[i]?.flying) state.critters.splice(i, 1);
  }
  while (state.critters.length < count) {
    const spot = openSpot(state), critter = new CritterSchema(spot.x, spot.y, state.critters.length % 6);
    critter.turnAt = state.time + Math.random() * CRITTERS.TURN_MS_MAX;
    state.critters.push(critter);
  }
}

/** Everyone, bot or person, lands with a critter ready to spit, facing somebody to spit it at: the first press is a shot. */
export function loadCritter(state: GameState, player: PlayerSchema): void {
  for (const critter of state.critters) if (critter.heldBy === player.sessionId) return;
  const critter = new CritterSchema(-500, -500);
  critter.hold(player.sessionId);
  state.critters.push(critter);
  player.mouth = 'critter';
  faceSomebody(state, player);
}

/** Turn toward the nearest creature in range, someone bigger first. */
export function faceSomebody(state: GameState, player: PlayerSchema): void {
  const cx = player.x + player.width / 2, cy = player.y + player.height / 2;
  let nearest = Infinity;
  for (const other of state.players.values()) {
    if (other === player || other.state !== PLAYER_STATE.ALIVE || other.capturedBy || other.flying) continue;
    const dx = other.x + other.width / 2 - cx, dy = other.y + other.height / 2 - cy, d = Math.hypot(dx, dy) - other.width / 2;
    const rank = d + (other.width > player.width ? 0 : CRITTERS.START_AIM_RANGE);
    if (d < CRITTERS.START_AIM_RANGE && rank < nearest) { nearest = rank; player.facing = Math.atan2(dy, dx); }
  }
}

/** Gems picked up count toward flushing out a critter just ahead, for whoever collects them. */
export function earnCritter(state: GameState, player: PlayerSchema, collected: number): void {
  if (!state.loadedLandings) return;
  player.critterGems = Math.min(CRITTERS.EARN_GEMS, player.critterGems + collected);
  if (player.critterGems < CRITTERS.EARN_GEMS || player.mouth || player.gulping || state.time < player.critterEarnAt || state.critters.length >= state.critterTarget + CRITTERS.EARN_ROOM) return;
  const cx = player.x + player.width / 2, cy = player.y + player.height / 2;
  for (const critter of state.critters) {
    if (!critter.heldBy && !critter.respawnAt && !critter.flying && Math.hypot(critter.x - cx, critter.y - cy) - player.width / 2 < CRITTERS.EARN_CLEAR) return;
  }
  const ahead = player.width / 2 + INHALE.REACH;
  const spot = { x: cx + Math.cos(player.facing) * ahead, y: cy + Math.sin(player.facing) * ahead };
  constrainArenaPoint(spot, state.worldWidth, state.worldHeight, CRITTERS.RADIUS + 30);
  if (!gemClearOfHoles(spot, state.blackHoles)) return;
  const critter = new CritterSchema(spot.x, spot.y);
  critter.dazedUntil = state.time + CRITTERS.EARN_DAZE_MS;
  state.critters.push(critter);
  player.critterGems = 0;
  player.critterEarnAt = state.time + CRITTERS.EARN_GAP_MS;
}

/** Thin the spares that loaded landings bring back down to the usual number, out of everyone's sight. */
function removeSpares(state: GameState): void {
  for (let i = state.critters.length - 1; i >= 0 && state.critters.length > state.critterTarget; i--) {
    const critter = state.critters[i];
    if (!critter || critter.heldBy || critter.flying) continue;
    if (critter.respawnAt || Array.from(state.players.values()).every(p => p.state !== PLAYER_STATE.ALIVE || Math.hypot(p.x + p.width / 2 - critter.x, p.y + p.height / 2 - critter.y) - p.width / 2 > CRITTERS.SPARE_GAP)) state.critters.splice(i, 1);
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
  critter.opening = player.openingShotLoaded;
  return true;
}

/** Facing a spat critter with an open, empty mouth: it goes in, and it's yours to spit back. The same for bots and people. */
function catchShot(state: GameState, critter: CritterSchema, target: PlayerSchema, now: number): boolean {
  if (!state.loadedLandings || !target.inhaling || target.mouth || target.gulping || target.stunned || target.breathingBlocked) return false;
  // Where it came from, not where it touches: a shot bending round your side is still a shot from the front
  const toward = Math.atan2(-critter.vy, -critter.vx) - target.facing;
  if (Math.cos(toward) < Math.cos(CRITTERS.CATCH_ARC * Math.PI / 180)) return false;
  const by = critter.thrownBy, x = Math.round(critter.x), y = Math.round(critter.y);
  critter.land(state.time);
  critter.hold(target.sessionId);
  target.mouth = "critter";
  target.stopInhale(now);
  state.onEvent?.("critterCaught", { id: target.sessionId, byId: by, x, y });
  return true;
}

/** A spat critter reached someone: gems knocked loose (never a knockout), then it scampers off. */
function hit(state: GameState, critter: CritterSchema, target: PlayerSchema, now: number): void {
  const by = critter.thrownBy;
  const tx = target.x + target.width / 2, ty = target.y + target.height / 2;
  // Someone just back in gets bonked and nudged, but loses nothing
  const lost = target.spawnProtected ? 0 : critterHitGems(target.gems);
  if (lost > 0) {
    target.setGems(target.gems - lost, state.worldWidth, state.worldHeight);
    sprayGems(state, tx, ty, lost, now, target.sessionId);
  }
  // A good shot always pays a little, even at someone with nothing to lose yet
  const bonus = lost === 0 && state.loadedLandings ? CRITTERS.HIT_MIN : 0;
  if (bonus > 0) sprayGems(state, tx, ty, bonus, now, target.sessionId);
  const speed = Math.hypot(critter.vx, critter.vy) || 1;
  target.pushWithControl(critter.vx / speed, critter.vy / speed, 160);
  const thrower = state.players.get(by);
  if (thrower && !target.spawnProtected) {
    thrower.rush(now, RUSH.CRITTER_MS);
    // Good aim beats size: a much bigger creature is dazed, and lets go of anyone it's holding
    if (target.width >= thrower.width * CRITTERS.DAZE_RATIO && now >= target.stunImmuneUntil) target.stun(now, CRITTERS.DAZE_MS);
  }
  state.onEvent?.("impact", { x: Math.round(tx), y: Math.round(ty), size: Math.round(target.width), kind: "critter", byId: by, targetId: target.sessionId, gems: lost, bonus });
  state.onEvent?.("critterHit", { id: by, targetId: target.sessionId, gems: lost, bonus });
  critter.vanish(state.time + CRITTERS.RESPAWN_MS);
}

/** A flying critter leans toward the creature most nearly ahead of it, whoever spat it. */
function bend(state: GameState, critter: CritterSchema, deltaTime: number): void {
  const heading = Math.atan2(critter.vy, critter.vx), speed = Math.hypot(critter.vx, critter.vy);
  let turn = 0, smallest = (critter.opening ? CRITTERS.OPENING_ARC : CRITTERS.CURVE_ARC) * Math.PI / 180;
  for (const player of state.players.values()) {
    if (player.sessionId === critter.thrownBy || player.state !== PLAYER_STATE.ALIVE || player.spawnProtected && !state.loadedLandings || player.capturedBy || player.flying) continue;
    const dx = player.x + player.width / 2 - critter.x, dy = player.y + player.height / 2 - critter.y;
    if (Math.hypot(dx, dy) - player.width / 2 > CRITTERS.CURVE_RANGE) continue;
    const off = Math.atan2(dy, dx) - heading, gap = Math.atan2(Math.sin(off), Math.cos(off));
    if (Math.abs(gap) < smallest) { smallest = Math.abs(gap); turn = gap; }
  }
  if (!turn) return;
  const angle = heading + Math.sign(turn) * Math.min(Math.abs(turn), (critter.opening ? CRITTERS.OPENING_CURVE : CRITTERS.CURVE) * deltaTime);
  critter.vx = Math.cos(angle) * speed; critter.vy = Math.sin(angle) * speed; critter.facing = angle;
}

/**
 * Critters: back after a hit; parked in a mouth while held (dropped where the holder was if it lets
 * go); flying after a spit until they hit someone or land; otherwise wandering, and scurrying away
 * from whoever comes close.
 */
export function updateCritters(state: GameState, now: number, deltaTime: number): void {
  if (state.loadedLandings) removeSpares(state);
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
      bend(state, critter, deltaTime);
      const fromX = critter.x, fromY = critter.y;
      critter.x += critter.vx * deltaTime;
      critter.y += critter.vy * deltaTime;
      const before = { x: critter.x, y: critter.y };
      constrainArenaPoint(critter, state.worldWidth, state.worldHeight, critter.radius + 2);
      // Sweep the whole step (a spat critter moves ~30 px a tick), taking the first creature along the path.
      let target: PlayerSchema | null = null, firstAlong = Infinity;
      for (const player of state.players.values()) {
        if (player.sessionId === critter.thrownBy || player.state !== PLAYER_STATE.ALIVE || player.spawnProtected && !state.loadedLandings || player.capturedBy || player.flying) continue;
        const along = sweepAlong(fromX, fromY, critter.x, critter.y, player.x + player.width / 2, player.y + player.height / 2, player.width / 2 + critter.radius);
        if (along < firstAlong) { firstAlong = along; target = player; }
      }
      if (target) { if (!catchShot(state, critter, target, now)) hit(state, critter, target, now); }
      else if (state.time >= critter.flightEndsAt || before.x !== critter.x || before.y !== critter.y) critter.land(state.time);
      continue;
    }
    if (state.time < critter.dazedUntil) { critter.vx = critter.vy = 0; continue; }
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
