import type { GameState } from "../schema/GameState.js";
import type { PlayerSchema } from "../schema/PlayerSchema.js";
import { BOTS, CANNON, GAME_CONSTANTS, RUSH } from "../constants/gameConstants.js";
import { circleEntry, blackHoleIsLethal } from "../game/blackHole.js";
import { arenaExit } from '../game/arenaBoundary.js';
import { cannonImpactSpeed, flightStep, impactGems, missileMassAfterImpact, sweptHit, lethalPlayerImpact } from "../game/cannon.js";
import { projectileEarnsInjury } from '../game/projectileInjury.js';
import { sprayGems } from "./gems.js";
import { comebackGems, knockOutWithGems, finishWithReward } from "./inhale.js";

const { PLAYER_STATE } = GAME_CONSTANTS;

/**
 * Player-fired missiles follow the captor's aim; turbine throws still allow steering. Impact spills
 * gems, briefly stuns the target and bounces a surviving projectile. A missile with no growth left
 * is knocked out. Also frees captives whose captor is gone.
 */
export function updateFlights(state: GameState, now: number, deltaTime: number): void {
  const everyone: PlayerSchema[] = [];
  state.players.forEach((player) => everyone.push(player));
  for (const player of everyone) {
    if (player.capturedBy) {
      const captor = state.players.get(player.capturedBy);
      if (!captor || captor.gulping !== player.sessionId || captor.state !== PLAYER_STATE.ALIVE || player.state !== PLAYER_STATE.ALIVE) {
        player.capturedBy = "";
        player.struggle = 0;
      }
    }
    if (!player.flying) continue;
    if (player.state !== PLAYER_STATE.ALIVE) {
      player.land();
      continue;
    }
    const steer = player.flightKind === 'turbine' ? player.steerInput() : { x: 0, y: 0 };
    const next = flightStep(player.flightVx, player.flightVy, steer.x, steer.y, deltaTime, player.flightDrag);
    player.flightVx = next.vx;
    player.flightVy = next.vy;
    const speed = Math.hypot(next.vx, next.vy);
    const fromX = player.x;
    const fromY = player.y;
    const wall = arenaExit(player, next.vx * deltaTime, next.vy * deltaTime, state.worldWidth, state.worldHeight);
    player.nudge(next.vx * deltaTime * (wall ?? 1), next.vy * deltaTime * (wall ?? 1), state.worldWidth, state.worldHeight);
    // Resolve only the path before the first core; a player hit in front of it wins.
    // The center must enter: a giant's outer edge never enlarges a hole's lethal area.
    let coreEntry: number | null = null;
    let core = { x: 0, y: 0 };
    if (player.flightKind === 'missile' && player.shotOwner && !player.spawnProtected && state.shiftPhase !== 'grace') {
      state.blackHoles.forEach(hole => {
        if (!blackHoleIsLethal(hole,state.time) || !state.isFloorAt(hole.x,hole.y)) return;
        const t = circleEntry(fromX + player.width / 2, fromY + player.height / 2,
          player.x + player.width / 2, player.y + player.height / 2, hole.x, hole.y, hole.radius);
        if (t !== null && (coreEntry === null || t < coreEntry)) { coreEntry = t; core = { x: hole.x, y: hole.y }; }
      });
    }
    const t = coreEntry ?? 1;
    const endX = fromX + (player.x - fromX) * t, endY = fromY + (player.y - fromY) * t;
    const target = player.flightHit ? null : struck(everyone, player, now, fromX, fromY, endX, endY);
    if (target) impact(state, player, target, speed, now);
    else if (coreEntry !== null) {
      const byId = player.shotOwner, gems = player.gems, size = player.width;
      player.placeAt(endX, endY);
      const x = endX + size / 2, y = endY + size / 2;
      finishWithReward(state, player, byId, now, 'blackhole', core);
      state.credit(player, 'blackhole', now, byId, { out: true, gems, x, y, size });
    } else if (wall !== null) {
      spendMissileMass(state, player, now, 'wall');
      if (player.state === PLAYER_STATE.ALIVE) land(state, player, now);
    }
    else if (speed < CANNON.STOP_SPEED || now >= player.flightEndsAt) {
      if (player.flightKind === 'missile' && !player.flightHit && player.gems < CANNON.BURNUP_GEMS) burnUp(state, player, now);
      else land(state, player, now);
    }
  }
}

/** The creature a flier has just flown into (anywhere along this tick's path, from fromX/fromY), if any */
function struck(everyone: PlayerSchema[], flier: PlayerSchema, now: number, fromX: number, fromY: number, endX: number, endY: number): PlayerSchema | null {
  const ax = fromX + flier.width / 2;
  const ay = fromY + flier.height / 2;
  const fx = endX + flier.width / 2;
  const fy = endY + flier.height / 2;
  for (const other of everyone) {
    if (other === flier || other.state !== PLAYER_STATE.ALIVE || other.flying || other.capturedBy || now < other.impactImmuneUntil) continue;
    if (other.sessionId === flier.launchedBy && now - flier.flightStartedAt < CANNON.LAUNCHER_GRACE_MS) continue;
    const ox = other.x + other.width / 2;
    const oy = other.y + other.height / 2;
    if (sweptHit(ax, ay, fx, fy, ox, oy, (other.width + flier.width) / 2)) return other;
  }
  return null;
}

/** A flier hits a creature: gems knocked loose, the target stunned and shoved, the flier bouncing back off it */
function impact(state: GameState, flier: PlayerSchema, target: PlayerSchema, speed: number, now: number): void {
  const hitSize = target.width, hitX = target.x + target.width / 2, hitY = target.y + target.height / 2;
  const ux = flier.flightVx / speed;
  const uy = flier.flightVy / speed;
  const deliberate = flier.flightKind === 'missile' && !!flier.shotOwner;
  const payload = deliberate ? CANNON.PAYLOAD_SIZE : flier.width;
  const powerSpeed = deliberate ? cannonImpactSpeed(speed, flier.shotShooterWidth) : speed;
  let spill = target.spawnProtected ? 0 : impactGems(target.gems, powerSpeed, payload, target.width, flier.flightKind === 'missile' ? flier.shotMassBonus : 0, flier.flightKind, deliberate ? flier.shotShooterWidth : 0);
  const out = !target.spawnProtected && (target.gems - spill < CANNON.IMPACT_KO_GEMS || deliberate && lethalPlayerImpact(powerSpeed, payload, target.width, flier.shotMassBonus, flier.shotShooterWidth));
  const launcher = deliberate ? flier.shotOwner : flier.launchedBy;
  let earned = 0;
  if (out) {
    spill = target.gems;
    if (deliberate) earned = finishWithReward(state, target, launcher, now, 'cannon');
    else knockOutWithGems(state, target, now);
  } else if (spill > 0) {
    if (projectileEarnsInjury({ speed: powerSpeed, ammoWidth: payload, targetWidth: hitSize, kind: flier.flightKind,
      deliberate, shooterWidth: flier.shotShooterWidth, shooterMassBonus: flier.shotMassBonus })) target.injure(state.time);
    target.setGems(target.gems - spill, state.worldWidth, state.worldHeight);
    sprayGems(state, target.x + target.width / 2, target.y + target.height / 2, spill, now, target.sessionId);
  }
  // The heavier the target than the flier, the less it's knocked back
  if (!out) target.skid(ux, uy, CANNON.TARGET_SHOVE * Math.max(0.15, Math.min(1, payload / Math.max(GAME_CONSTANTS.ARENA_RULES.PLAYER_SIZE, target.width))));
  target.impactImmuneUntil = now + CANNON.IMPACT_IMMUNE_MS;
  target.shotAtUntil = now + BOTS.PILE_ON_MS;
  if (!out && deliberate && spill > 0) {
    target.suctionSafeUntil = Math.max(target.suctionSafeUntil, now + CANNON.IMPACT_SUCTION_SAFE_MS);
    target.launchSafeUntil = Math.max(target.launchSafeUntil, state.time + CANNON.IMPACT_SUCTION_SAFE_MS);
  }
  state.onEvent?.("impact", {
    byId: launcher, projectileId: flier.sessionId, targetId: target.sessionId,
    x: hitX, y: hitY, size: hitSize, gems: spill, out,
    kind: deliberate ? 'cannon' : 'turbine', angle: Math.atan2(uy, ux) + Math.PI,
  });
  const shooter = deliberate && (out || spill > 0) ? state.players.get(launcher) : undefined;
  if (shooter) { shooter.rush(now, RUSH.HIT_MS); shooter.roundHits++; }
  state.credit(target, "cannon", now, launcher, { gems: spill, earned, projectileId: flier.sessionId, out });
  spendMissileMass(state, flier, now, target);
  if (!out && !target.spawnProtected && now >= target.stunImmuneUntil) target.stun(now, CANNON.IMPACT_STUN_MS, deliberate);
  if (flier.state !== PLAYER_STATE.ALIVE) return;
  flier.flightVx = -ux * speed * CANNON.BOUNCE;
  flier.flightVy = -uy * speed * CANNON.BOUNCE;
  flier.flightEndsAt = Math.min(flier.flightEndsAt, now + 250);
  flier.launchedBy = target.sessionId;
  flier.flightStartedAt = now;
}

/** Growth powers an impact once; a player-fired missile with none left is knocked out. */
function spendMissileMass(state: GameState, player: PlayerSchema, now: number, contact: PlayerSchema | 'wall'): void {
  if (player.flightHit) return;
  player.flightHit = true;
  const kept = missileMassAfterImpact(player.gems, player.width);
  // Spent completely: its comeback gems stay with it, everything else bursts out here
  const comeback = player.flightKind === 'missile' && kept === 0 ? comebackGems(state, player.gems) : 0, lost = player.gems - kept - comeback;
  const x = player.x + player.width / 2, y = player.y + player.height / 2;
  if (lost > 0) {
    player.setGems(kept, state.worldWidth, state.worldHeight);
    sprayGems(state, x, y, lost, now, player.sessionId, player.flightKind === 'missile' ? GAME_CONSTANTS.GEMS.MISSILE_OWNER_PICKUP_DELAY_MS : GAME_CONSTANTS.GEMS.OWNER_PICKUP_DELAY_MS);
  }
  if (player.flightKind === 'missile' && kept === 0) {
    const collision = contact === 'wall' ? { surface: 'wall' } : { surface: 'player', struckId: contact.sessionId, struckName: contact.name };
    state.credit(player, 'cannon', now, player.launchedBy, { out: true, ...collision });
    player.land();
    if (comeback > 0) player.setGems(0, state.worldWidth, state.worldHeight);
    knockOutWithGems(state, player, now);
    player.pendingCombatGems += comeback;
  }
}

/** Very small missed player shots are spent in flight rather than landing unharmed. */
function burnUp(state: GameState, player: PlayerSchema, now: number): void {
  const byId = player.launchedBy;
  const x = player.x + player.width / 2, y = player.y + player.height / 2, size = player.width, gems = player.gems;
  player.land();
  knockOutWithGems(state, player, now);
  state.credit(player, 'burnup', now, byId, { out: true, gems, x, y, size });
}

/** A surviving flight ends with a full suction-recovery window. */
function land(state: GameState, player: PlayerSchema, now: number): void {
  player.land();
  player.recaptureAfter = Math.max(player.recaptureAfter, now + CANNON.LAND_SAFE_MS);
  player.suctionSafeUntil = Math.max(player.suctionSafeUntil, now + CANNON.LAND_SAFE_MS);
  player.launchSafeUntil = state.time + CANNON.LAND_SAFE_MS;
}
