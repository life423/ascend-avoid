import type { GameState } from '../schema/GameState.js';
import type { GemSchema } from '../schema/GemSchema.js';
import type { PlayerSchema } from '../schema/PlayerSchema.js';
import { INHALE, PLAYER_STATE, WORLD } from '../constants/gameConstants.js';
import { viewShort } from './camera.js';
import { randomFloorPoint } from './layouts.js';
import { clearanceAt } from '../systems/turbines.js';
import { arenaContains } from './arenaBoundary.js';
import { airflowQuality } from './airflow.js';
import { canCatch } from './cannon.js';
export const SPAWN_RETRY_MS = 250;
/** Beyond half a newborn's view: how far in from the wall the crowded-arena search stays */
export const SPAWN_EDGE_EXTRA = 120;
/** A spawn that has waited this long accepts the least clearance below (it still keeps two exits and stays off the wall) */
export const SPAWN_RELAX_MS = 3000;
export const SPAWN_MIN_CLEARANCE_SHARE = 0.4;
const ESCAPE_DISTANCE = 180;
const OPENING = {
  GEM_RANGE: 260,
  GEM_LIMIT: 3,
  PEER_RANGE: 960,
  PATH_STEP: 120,
  CLEARANCE_TRADE: 90,
  MIN_GAIN: .05,
} as const;
interface Candidate { x: number; y: number; score: number }

/** Two separated, walkable exits; clearance is measured along each route, not just at its end. */
export function hasEscapeRoutes(state: GameState, player: PlayerSchema, x: number, y: number): boolean {
  const centre = { x: x + player.width / 2, y: y + player.width / 2 }, open: number[] = [];
  for (let dir = 0; dir < 8; dir++) {
    const a = dir * Math.PI / 4, dx = Math.cos(a), dy = Math.sin(a);
    if ([.33, .67, 1].every(t => {
      const cx = centre.x + dx * ESCAPE_DISTANCE * t, cy = centre.y + dy * ESCAPE_DISTANCE * t, r = player.width / 2 + 8;
      return cx >= r && cy >= r && cx <= state.worldWidth - r && cy <= state.worldHeight - r && arenaContains({ x: cx - player.width / 2, y: cy - player.width / 2, width: player.width, height: player.width }, state.worldWidth, state.worldHeight) && state.isFloorAt(cx, cy) && clearanceAt(state, cx, cy, player, null) > 24;
    }))
      open.push(dir);
  }
  return open.some(a => open.some(b => { const gap = Math.min(Math.abs(a - b), 8 - Math.abs(a - b)); return gap >= 2; }));
}

/** Sample a short walk to a pickup or an encounter, using the same safety checks as the exits. */
function accessible(state: GameState, player: PlayerSchema, x: number, y: number, dx: number, dy: number): boolean {
  const radius = player.width / 2;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / OPENING.PATH_STEP));
  for (let step = 1; step <= steps; step++) {
    const cx = x + dx * step / steps, cy = y + dy * step / steps;
    if (!state.isFloorAt(cx, cy) || !arenaContains({ x: cx - radius, y: cy - radius, width: player.width, height: player.width }, state.worldWidth, state.worldHeight)
      || clearanceAt(state, cx, cy, player, null) <= 24) return false;
  }
  return true;
}

function openingQuality(state: GameState, player: PlayerSchema, candidate: Candidate, gems: GemSchema[], others: PlayerSchema[]): { score: number; risk: number } {
  const radius = player.width / 2, x = candidate.x + radius, y = candidate.y + radius;
  const nearbyGems = [];
  for (const gem of gems) {
    const dx = gem.x - x, dy = gem.y - y, square = dx * dx + dy * dy;
    if (square < OPENING.GEM_RANGE ** 2) nearbyGems.push({ dx, dy, distance: Math.sqrt(square) });
  }
  nearbyGems.sort((a, b) => a.distance - b.distance);
  let loot = 0, reached = 0;
  for (const gem of nearbyGems) {
    if (!accessible(state, player, x, y, gem.dx, gem.dy)) continue;
    loot += (1 - gem.distance / OPENING.GEM_RANGE) / OPENING.GEM_LIMIT;
    if (++reached === OPENING.GEM_LIMIT) break;
  }

  let peer = 0, risk = 0;
  for (const other of others) {
    const dx = other.x + other.width / 2 - x, dy = other.y + other.width / 2 - y;
    const distance = Math.hypot(dx, dy), gap = Math.max(0, distance - radius - other.width / 2);
    if (canCatch(other.width, player.width)) {
      if (other.breathingBlocked || other.gulping) continue;
      const reach = INHALE.REACH + (INHALE.REACH_PER_SIZE - .2) * other.width;
      const nearby = .5 * Math.max(0, 1 - 2 * gap / reach);
      const aimed = airflowQuality(state.mouthed(other), { x, y, width: player.width });
      risk = Math.max(risk, nearby, aimed > 0 ? .5 + .5 * aimed : 0);
    } else if (!other.spawnProtected && !canCatch(player.width, other.width)) {
      const quality = 1 - gap / OPENING.PEER_RANGE;
      // Reach an open spot near the rival without treating its solid body as an obstruction.
      const approach = Math.max(0, gap - 64) / Math.max(1, distance);
      if (quality > peer && accessible(state, player, x, y, dx * approach, dy * approach)) peer = quality;
    }
  }
  return { score: .6 * loot + .25 * peer - .75 * risk, risk };
}

function preferOpeningCandidate(state: GameState, player: PlayerSchema, safest: Candidate, candidates: Candidate[]): Candidate {
  const gems = [...state.gems.values()].filter(gem => !gem.sprayed && !gem.locked && gem.settled());
  const others = [...state.players.values()].filter(other => other !== player && other.state === PLAYER_STATE.ALIVE && !other.capturedBy && !other.flying);
  const baseline = openingQuality(state, player, safest, gems, others);
  // Near the existing safety floor, only trade a small amount of clearance. Beyond it,
  // additional clearance is less valuable than reachable first moves.
  const minimum = Math.max(WORLD.SPAWN_CLEARANCE, Math.min(safest.score - OPENING.CLEARANCE_TRADE, WORLD.SPAWN_CLEARANCE + OPENING.CLEARANCE_TRADE));
  let best = safest, score = baseline.score + OPENING.MIN_GAIN;
  for (const candidate of candidates) {
    if (candidate.score < minimum) break;
    if (candidate === safest) continue;
    const opening = openingQuality(state, player, candidate, gems, others);
    if (opening.risk > baseline.risk || opening.score <= score) continue;
    if (!hasEscapeRoutes(state, player, candidate.x, candidate.y)) continue;
    best = candidate; score = opening.score;
  }
  return best;
}

/** How far a landing with a loaded critter may be from somebody to shoot at: on a phone's screen, but no closer than the clearance allows. */
const SHOT = { RANGE: 640, DANGERS: 1, NEAREST: 200, FARTHEST: 420, SPREAD: 160, SWAY: .5, TRIES: 3, IN_VIEW: 230 } as const;

/**
 * Everyone lands holding a critter, so among the spots with full clearance take the one with the best shot at
 * somebody who can't swallow them. Each creature nearby that could makes a spot worse, and more than one rules it out.
 */
function shootingCandidate(state: GameState, player: PlayerSchema, candidates: Candidate[], clearance: number): Candidate | null {
  const others = [...state.players.values()].filter(other => other !== player && other.state === PLAYER_STATE.ALIVE && !other.capturedBy && !other.flying);
  let best: Candidate | null = null, score = 0;
  for (const candidate of candidates) {
    if (candidate.score < clearance) break; // sorted, safest first
    let shot = 0, dangers = 0;
    for (const other of others) {
      const dx = other.x + other.width / 2 - candidate.x - player.width / 2, dy = other.y + other.height / 2 - candidate.y - player.width / 2, d = Math.hypot(dx, dy);
      if (d - other.width / 2 > SHOT.RANGE) continue;
      const danger = couldSwallow(state, other, player);
      if (danger) dangers++;
      // A minnow strolls past while you line it up, so it's the best company. A giant is a target too, just not the first choice, and neither is someone still protected
      shot = Math.max(shot, Math.min(other.width, player.width * 2) / d * (danger ? 1 : state.brains.get(other.sessionId)?.minnow ? 6 : 3) * (Math.max(Math.abs(dx), Math.abs(dy)) - other.width / 2 < SHOT.IN_VIEW ? 3 : 1) * (other.spawnProtected ? .5 : 1));
    }
    shot /= 1 + 2 * dangers;
    if (dangers > SHOT.DANGERS || shot <= score || !hasEscapeRoutes(state, player, candidate.x, candidate.y)) continue;
    best = candidate; score = shot;
  }
  return best;
}

/** Big enough to swallow them, and willing: a full minnow keeps its mouth shut, whoever is near. */
function couldSwallow(state: GameState, other: PlayerSchema, player: PlayerSchema): boolean {
  return canCatch(other.width, player.width) && !state.brains.get(other.sessionId)?.isFullMinnow(other);
}

export function chooseSpawn(state: GameState, player: PlayerSchema, preferOpening = false, waitedMs = 0): {
  x: number;
  y: number;
} | null {
  const size = player.width, halfView = viewShort(20) * WORLD.MAX_VIEW_ASPECT / 2 + 120;
  const mx = Math.min(halfView, (state.worldWidth - size) / 3), my = Math.min(halfView, (state.worldHeight - size) / 3), leader = state.leader();
  const candidates: Candidate[] = [];
  const add = (x: number, y: number) => {
    x = Math.round(x);
    y = Math.round(y);
    if (!arenaContains({ x, y, width: size, height: size }, state.worldWidth, state.worldHeight) || !state.isFloorAt(x + size / 2, y + size / 2))
      return;
    candidates.push({ x, y, score: clearanceAt(state, x + size / 2, y + size / 2, player, leader) });
  };
  for (let i = 0; i < 24; i++) {
    const floor = state.layout ? randomFloorPoint(state.layout, size / 2 + 10) : null;
    add(floor ? floor.x - size / 2 : mx + Math.random() * (state.worldWidth - size - 2 * mx), floor ? floor.y - size / 2 : my + Math.random() * (state.worldHeight - size - 2 * my));
  }
  // Always score the deterministic interior grid, even if an early random candidate looked adequate.
  for (let row = 0; row < 5; row++)
    for (let col = 0; col < 5; col++)
      add(mx + col / 4 * (state.worldWidth - size - 2 * mx), my + row / 4 * (state.worldHeight - size - 2 * my));
  // Landing with something to shoot: look around the others too, where there's somebody to shoot at
  if (state.loadedLandings) for (const other of state.players.values()) {
    if (other === player || other.state !== PLAYER_STATE.ALIVE || other.capturedBy || other.flying) continue;
    for (let i = 0; i < SHOT.TRIES; i++) {
      // On a diagonal, somebody shows on a tall phone and a wide desktop screen alike
      const angle = (Math.floor(Math.random() * 4) + .5) * Math.PI / 2 + (Math.random() - .5) * SHOT.SWAY, danger = couldSwallow(state, other, player);
      // Outside the reach of anyone who could swallow you, though a giant's reach is longer than a phone is wide
      const near = Math.max(WORLD.SPAWN_CLEARANCE * (danger ? 2 : 1) + 5, other.width / 2 + (danger ? Math.min(SHOT.FARTHEST, INHALE.REACH + other.width * INHALE.REACH_PER_SIZE) : SHOT.NEAREST)), far = near + SHOT.SPREAD;
      const d = near + Math.random() * (far - near);
      const x = other.x + other.width / 2 + Math.cos(angle) * d - size / 2, y = other.y + other.height / 2 + Math.sin(angle) * d - size / 2;
      if (x >= mx && y >= my && x <= state.worldWidth - size - mx && y <= state.worldHeight - size - my) add(x, y);
    }
  }
  // Full clearance at first; after a few crowded retries, accept a little less rather than leave someone waiting
  const clearance = WORLD.SPAWN_CLEARANCE * Math.max(SPAWN_MIN_CLEARANCE_SHARE, 1 - Math.max(0, waitedMs) / SPAWN_RELAX_MS * (1 - SPAWN_MIN_CLEARANCE_SHARE));
  const safest = () => {
    candidates.sort((a, b) => b.score - a.score);
    return candidates.find(p => p.score >= clearance && hasEscapeRoutes(state, player, p.x, p.y)) ?? null;
  };
  let best = safest();
  if (!best) {
    // A crowded interior: search a denser grid, still far enough in that the camera can keep the
    // creature near the middle of a phone screen and clear of the touch controls at the edges.
    // Never fall back to the arena wall; with no clear spot, wait a moment and try again.
    const mxWide = Math.min(viewShort(size) / 2 + SPAWN_EDGE_EXTRA, (state.worldWidth - size) / 3);
    const myWide = Math.min(viewShort(size) / 2 + SPAWN_EDGE_EXTRA, (state.worldHeight - size) / 3);
    for (let row = 0; row < 7; row++)
      for (let col = 0; col < 7; col++)
        add(mxWide + col / 6 * (state.worldWidth - size - 2 * mxWide), myWide + row / 6 * (state.worldHeight - size - 2 * myWide));
    best = safest();
  }
  if (best && state.loadedLandings) best = shootingCandidate(state, player, candidates, clearance) ?? best;
  else if (best && preferOpening) best = preferOpeningCandidate(state, player, best, candidates);
  return best ? { x: best.x, y: best.y } : null;
}
