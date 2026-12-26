import { constrainArenaPoint } from '../game/arenaBoundary.js';
import type { GameState } from '../schema/GameState.js';
import type { PlayerSchema } from '../schema/PlayerSchema.js';
import { PinwheelSchema, WeaponPartSchema, WeaponBoltSchema } from '../schema/PinwheelSchema.js';
import { EXHALE, INHALE, PINWHEEL, PUSH, SHOCKWAVE, WEAPON_FLEET, WEAPON_SHOTS, type WeaponKind } from '../constants/gameConstants.js';
import { allWeapons, weaponProfile, orbitalPosition, ionFiring } from '../game/weaponKit.js';
import { weaponGraze } from '../game/weaponFairness.js';
import { sweptHit } from '../game/cannon.js';
import { weaponDamage } from './weaponDamage.js';
import { resetPartTheft, tryPartTheft } from './weaponTheft.js';
import { updateShockwave } from './shockwave.js';
import { firstImpact } from '../game/incomingShot.js';
import { findPartLayout, PLACEMENT } from '../game/arenaPlacement.js';

export function initializeWeaponSets(state: GameState, count: number = WEAPON_FLEET.SETS): void {
  state.weaponSets.clear();
  state.nextWeaponPartsAt = state.time;
  // One set of each recipe; WEAPON_FLEET.SETS above 6 adds the repeats at the end.
  const kinds: WeaponKind[] = ['pulsar', 'pinwheel', 'sentinel', 'ricochet', 'ion', 'comet', 'pulsar', 'pinwheel', 'comet'];
  for (let i = 0; i < Math.max(1, Math.min(kinds.length, count)); i++) {
    const w = i === 0 ? state.pinwheel : new PinwheelSchema();
    w.fixedRecipe = count > 1; w.kind = kinds[i];
    const classic = w.kind === 'pinwheel' || w.kind === 'pulsar', second = i >= 6;
    w.spawnX = count === 1 ? state.worldWidth / 2 : classic
      ? state.worldWidth / 2 + (w.kind === 'pinwheel' ? 300 : -300) * (second ? -1 : 1)
      : state.worldWidth * ((i % 4) + 1) / 5;
    w.spawnY = count === 1 ? state.worldHeight / 2 : classic
      ? state.worldHeight / 2 + (second ? 300 : -300)
      : state.worldHeight * (Math.floor(i / 4) + 1) / 4;
    w.phase = 'waiting'; w.at = state.time + PINWHEEL.FIRST_MS + i * WEAPON_FLEET.PARTS_INTERVAL_MS;
    if (i > 0) state.weaponSets.push(w);
  }
}

export function spawnWeapon(state: GameState, x = state.worldWidth / 2, y = state.worldHeight / 2, kind: WeaponKind = 'pinwheel', w = state.pinwheel): boolean {
  const layout = findPartLayout({
    width: state.worldWidth, height: state.worldHeight, fans: state.turbines, holes: state.blackHoles,
    parts: allWeapons(state).filter(other => other !== w && other.phase === 'parts').flatMap(other => other.parts.filter(p => !p.carriedBy)),
  }, Math.max(400, Math.min(state.worldWidth - 400, x)), Math.max(400, Math.min(state.worldHeight - 400, y)));
  if (!layout) return false;
  w.parts.clear(); w.bolts.clear(); w.hitAt.clear();
  w.kind = kind; w.beatAt = w.pulseAt = w.pulseFacing = w.pulseX = w.pulseY = 0; w.pulseHits.clear(); w.pulseGrazes.clear(); w.pulsePositions.clear();
  w.phase = 'parts'; w.at = state.time + PINWHEEL.PARTS_MS;
  w.owner = ''; w.claimUntil = 0; w.progress = 0;
  w.claimedAt = w.activatedAt = w.nextAimAt = 0; w.aimPoint = null;
  w.x = layout.x; w.y = layout.y;
  for (let kind = 0; kind < 3; kind++) {
    const p = new WeaponPartSchema(); p.kind = kind;
    p.x = layout.parts[kind].x; p.y = layout.parts[kind].y;
    w.parts.push(p);
  }
  return true;
}

/** First meaningful pickup owns the build; a final contribution cannot steal an active claim. */
function claimPart(state: GameState, w: PinwheelSchema, part: WeaponPartSchema, player: PlayerSchema): void {
  if (!w.owner) {
    w.owner = player.sessionId; w.claimUntil = state.time + PINWHEEL.CLAIM_MS; w.claimedAt = state.time;
    for (const matching of w.parts) matching.owner = player.sessionId;
  }
  part.owner = player.sessionId;
  part.carriedBy = player.sessionId;
  const bit = 1 << part.kind;
  if (w.owner === player.sessionId && !(w.progress & bit)) {
    w.progress |= bit;
    state.onEvent?.("partCollected", { byId: player.sessionId, kind: part.kind });
    w.claimUntil = state.time + PINWHEEL.CLAIM_MS;
  }
}

export function puffWeaponParts(state: GameState, player: PlayerSchema): void {
  const fx = Math.cos(player.facing), fy = Math.sin(player.facing);
  const mx = player.x + player.width * 0.5 + fx * player.width * 0.3;
  const my = player.y + player.height * 0.5 + fy * player.height * 0.3;
  for (const w of allWeapons(state)) {
    if (w.phase !== 'parts') continue;
    for (const part of w.parts) {
      const dx = part.x - mx, dy = part.y - my, d = Math.hypot(dx, dy);
      if (d < 1 || d > EXHALE.REACH + player.width * EXHALE.REACH_PER_SIZE || (dx * fx + dy * fy) / d < Math.cos(EXHALE.ARC * Math.PI / 180)) continue;
      part.carriedBy = ''; resetPartTheft(part);
      part.vx = dx / d * PINWHEEL.GUST_SPEED; part.vy = dy / d * PINWHEEL.GUST_SPEED;
    }
  }
}

export function deployWeapon(state: GameState, player: PlayerSchema): boolean {
  const w = allWeapons(state).find(w => w.phase === 'carried' && w.owner === player.sessionId);
  if (!w || player.state !== 'alive' || player.stunned || player.capturedBy || player.flying) return false;
  const radius = player.width / 2 + 72;
  w.x = Math.max(56, Math.min(state.worldWidth - 56, player.x + player.width / 2 + Math.cos(player.facing) * radius));
  w.y = Math.max(56, Math.min(state.worldHeight - 56, player.y + player.height / 2 + Math.sin(player.facing) * radius));
  constrainArenaPoint(w, state.worldWidth, state.worldHeight, 56);
  w.phase = 'charging'; w.at = state.time + (w.kind === 'pulsar' ? SHOCKWAVE.CHARGE_MS : PINWHEEL.CHARGE_MS); w.angle = player.facing;
  w.originX = w.x; w.originY = w.y;
  state.onEvent?.("weaponPlaced", { byId: player.sessionId, kind: w.kind });
  return true;
}

export function updateWeapons(state: GameState, dt: number, now: number): void {
  if (!state.weaponsOn) return;
  if (state.players.size > 0 && !state.shiftsOn && state.time >= state.nextWeaponPartsAt) {
    // Oldest eligible set first; a delayed tick/empty room never releases a catch-up pile.
    const due = allWeapons(state).filter(w => w.phase === 'waiting' && state.time >= w.at).sort((a,b) => a.at - b.at);
    const next = due[0];
    if (next) {
      const spawned = spawnWeapon(state, next.spawnX || undefined, next.spawnY || undefined, next.kind, next);
      state.nextWeaponPartsAt = state.time + (spawned ? WEAPON_FLEET.PARTS_INTERVAL_MS : PLACEMENT.RETRY_MS);
    }
  }
  for (const w of allWeapons(state)) updateWeapon(state, w, dt, now);
}

function updateWeapon(state: GameState, w: PinwheelSchema, dt: number, now: number): void {
  const profile = weaponProfile(w.kind);
  if (w.phase === 'waiting') return;
  const owner = state.players.get(w.owner);
  if (w.phase === 'parts' && owner?.state === 'alive' && w.parts.some(p => p.carriedBy === w.owner)) w.claimUntil = state.time + PINWHEEL.CLAIM_MS;
  if (w.owner && (!owner || (owner.state !== 'alive' && (w.phase === 'parts' || w.phase === 'carried')) || (w.phase === 'parts' && state.time >= w.claimUntil))) {
    w.owner = ''; w.claimUntil = 0; w.progress = 0;
    for (const p of w.parts) { p.owner = ''; p.carriedBy = ''; resetPartTheft(p); }
    if (w.phase !== 'parts') { retireWeapon(state, w); return; }
  }
  if (w.phase === 'parts') {
    for (const part of w.parts) {
      if (part.owner && !state.players.has(part.owner)) part.owner = '';
      const carrier = state.players.get(part.carriedBy);
      if (carrier && carrier.state === 'alive' && !carrier.capturedBy && !carrier.flying) {
        // Cargo rides behind the creature, independently of inhale, movement and turning.
        const a = carrier.facing + Math.PI + (part.kind - 1) * 0.55;
        const radius = carrier.width / 2 + 43;
        part.x = Math.max(30, Math.min(state.worldWidth - 30, carrier.x + carrier.width / 2 + Math.cos(a) * radius));
        part.y = Math.max(30, Math.min(state.worldHeight - 30, carrier.y + carrier.height / 2 + Math.sin(a) * radius));
        constrainArenaPoint(part, state.worldWidth, state.worldHeight, 30);
        part.vx = part.vy = 0;
        tryPartTheft(state, w, part, carrier, dt, now);
        continue;
      }
      part.carriedBy = ''; resetPartTheft(part);
      const travel = (1 - Math.exp(-5 * dt)) / 5;
      part.x = Math.max(30, Math.min(state.worldWidth - 30, part.x + part.vx * travel));
      part.y = Math.max(30, Math.min(state.worldHeight - 30, part.y + part.vy * travel));
      constrainArenaPoint(part, state.worldWidth, state.worldHeight, 30);
      part.vx *= Math.exp(-5 * dt); part.vy *= Math.exp(-5 * dt);
      // Strong gusts briefly overpower suction; only the current piece owner can pull a claimed part.
      if (Math.hypot(part.vx, part.vy) > 100) continue;
      let puller: PlayerSchema | undefined, nearest = Infinity, touching = false;
      for (const p of state.players.values()) {
        if (p.stunned || p.state !== 'alive' || p.gulping || p.flying || p.capturedBy || (part.owner && part.owner !== p.sessionId)) continue;
        if (w.owner && w.owner !== p.sessionId) continue;
        if (allWeapons(state).some(other => other !== w && other.owner === p.sessionId && (other.phase === 'parts' || other.phase === 'carried'))) continue;
        const contact = Math.hypot(part.x - p.x - p.width / 2, part.y - p.y - p.height / 2);
        if (contact <= p.width / 2 + PINWHEEL.PART_RADIUS) {
          if (!touching || contact < nearest) { puller = p; nearest = contact; touching = true; }
          continue;
        }
        if (touching || !p.inhaling) continue;
        const fx = Math.cos(p.facing), fy = Math.sin(p.facing);
        const mx = p.x + p.width / 2 + fx * p.width * 0.3, my = p.y + p.height / 2 + fy * p.height * 0.3;
        const dx = part.x - mx, dy = part.y - my, d = Math.hypot(dx, dy);
        const carried = part.owner === p.sessionId && d <= PINWHEEL.SNAP;
        if (d > INHALE.REACH + p.width * INHALE.REACH_PER_SIZE || (!carried && d > 1 && (dx * fx + dy * fy) / d < Math.cos(INHALE.ARC * Math.PI / 180))) continue;
        if (d < nearest) { nearest = d; puller = p; }
      }
      if (!puller) continue;
      if (touching) {
        if (!w.owner || !(w.progress & (1 << part.kind))) claimPart(state, w, part, puller);
        else part.carriedBy = puller.sessionId;
        continue;
      }
      const mx = puller.x + puller.width / 2 + Math.cos(puller.facing) * puller.width * 0.3;
      const my = puller.y + puller.height / 2 + Math.sin(puller.facing) * puller.height * 0.3;
      const step = Math.min(nearest, PINWHEEL.PULL_SPEED * dt);
      if (nearest > 0) { part.x += (mx - part.x) / nearest * step; part.y += (my - part.y) / nearest * step; }
      constrainArenaPoint(part, state.worldWidth, state.worldHeight, 30);
      if (nearest - step < PINWHEEL.PART_RADIUS + 12) {
        if (!w.owner || !(w.progress & (1 << part.kind))) claimPart(state, w, part, puller);
        else part.carriedBy = puller.sessionId;
      }
    }
    const hub = w.parts.find(part => part.kind === 0);
    if (w.parts.length === 3 && w.owner && hub) {
      // Delivering a new component to the claimed hub is meaningful build progress, even if a rival
      // supplied it. Transfer that component into the existing build without changing its builder.
      if (hub.owner === w.owner) for (const p of w.parts) {
        const bit = 1 << p.kind;
        if (!(w.progress & bit) && Math.hypot(p.x - hub.x, p.y - hub.y) <= PINWHEEL.SNAP) {
          w.progress |= bit; p.owner = w.owner; w.claimUntil = state.time + PINWHEEL.CLAIM_MS;
        }
      }
      const carriedTogether = Boolean(hub.carriedBy) && w.parts.every(p => p.carriedBy === hub.carriedBy);
      if (carriedTogether || w.parts.every(p => Math.hypot(p.x - hub.x, p.y - hub.y) <= PINWHEEL.SNAP && Math.hypot(p.vx, p.vy) < 100)) {
        w.x = w.parts.reduce((sum, p) => sum + p.x, 0) / 3; w.y = w.parts.reduce((sum, p) => sum + p.y, 0) / 3;
        const builder = state.players.get(w.owner);
        if (builder) {
          const cx = builder.x + builder.width / 2, cy = builder.y + builder.height / 2;
          const gap = builder.width / 2 + 72, d = Math.hypot(w.x - cx, w.y - cy);
          if (d < gap) {
            const a = d > 1 ? Math.atan2(w.y - cy, w.x - cx) : builder.facing;
            w.x = Math.max(56, Math.min(state.worldWidth - 56, cx + Math.cos(a) * gap));
            w.y = Math.max(56, Math.min(state.worldHeight - 56, cy + Math.sin(a) * gap));
          }
        }
        constrainArenaPoint(w, state.worldWidth, state.worldHeight, 56);
        w.progress = 7; w.parts.clear(); w.phase = 'carried';
        w.at = 0; w.claimUntil = state.time + PINWHEEL.CLAIM_MS;
        w.angle = state.players.get(w.owner)?.facing ?? 0;
        state.onEvent?.("weaponAssembled", { byId: w.owner, kind: w.kind });
      }
    }
    if (w.phase === 'parts' && state.time >= w.at) retireWeapon(state, w);
    return;
  }
  if (w.phase === 'carried') {
    const carrier = state.players.get(w.owner);
    if (carrier && carrier.state === 'alive' && !carrier.capturedBy && !carrier.flying) {
      const radius = carrier.width / 2 + 58;
      w.x = Math.max(56, Math.min(state.worldWidth - 56, carrier.x + carrier.width / 2 - Math.cos(carrier.facing) * radius));
      w.y = Math.max(56, Math.min(state.worldHeight - 56, carrier.y + carrier.height / 2 - Math.sin(carrier.facing) * radius));
      constrainArenaPoint(w, state.worldWidth, state.worldHeight, 56);
      w.angle = carrier.facing;
    } else { w.phase = 'charging'; w.at = state.time + (w.kind === 'pulsar' ? SHOCKWAVE.CHARGE_MS : PINWHEEL.CHARGE_MS); w.originX = w.x; w.originY = w.y; }
    return;
  }
  if (w.phase === 'charging' && state.time >= w.at) {
    w.phase = 'active'; w.at = state.time + weaponProfile(w.kind).activeMs; w.activatedAt = state.time;
    w.nextShotAt = state.time + weaponProfile(w.kind).shotMs; w.beatAt = state.time + SHOCKWAVE.WINDUP_MS;
    w.nextAimAt = profile.orbit ? w.nextShotAt - WEAPON_SHOTS.CHARGE_MS : state.time;
  }
  if (w.phase === 'active' && state.time >= w.at) { retireWeapon(state, w); return; }
  if (w.phase === 'active' && profile.orbit) {
    const position = orbitalPosition(w.originX, w.originY, state.time - w.activatedAt, state.worldWidth, state.worldHeight, w.kind);
    w.x = position.x; w.y = position.y;
  }
  if (w.kind === 'pulsar') {
    if (w.phase === 'active') updateShockwave(state, dt, now, w);
    return;
  }
  if (w.phase === 'active') {
    if (profile.aimed && state.time >= w.nextAimAt) {
      let distance = profile.range; w.aimPoint = null;
      for (const p of state.players.values()) {
        // A damage cooldown need not prevent aiming at where a rival can be hit later.
        if (!canHit(w, p, state.time, true)) continue;
        const dx = p.x + p.width / 2 - w.x, dy = p.y + p.height / 2 - w.y, d = Math.hypot(dx, dy);
        if (d < distance) { distance = d; w.aimPoint = { x: p.x + p.width / 2, y: p.y + p.height / 2 }; w.angle = Math.atan2(dy, dx); }
      }
      w.nextAimAt = Infinity;
    } else if (!profile.aimed && (!profile.orbit || w.kind === 'ion' || state.time < w.nextShotAt - WEAPON_SHOTS.CHARGE_MS)) w.angle = (w.angle + (w.kind === 'ion' ? .75 : PINWHEEL.SPIN) * dt) % (Math.PI * 2);
    // Keep the telegraph fixed in world space as a satellite moves. The target can dodge
    // that recorded point; its later position never changes this shot's aim.
    if (profile.aimed && profile.orbit && w.aimPoint) w.angle = Math.atan2(w.aimPoint.y - w.y, w.aimPoint.x - w.x);
    if (w.kind === 'ion') {
      if (ionFiring(state.time - w.activatedAt)) for (const p of state.players.values()) {
        if (!canHit(w, p, state.time)) continue;
        if (sweptHit(w.x, w.y, w.x + Math.cos(w.angle) * WEAPON_FLEET.ION_RANGE, w.y + Math.sin(w.angle) * WEAPON_FLEET.ION_RANGE, p.x + p.width / 2, p.y + p.height / 2, p.width / 2 + 10)) damagePlayer(state, w, p, now, w.angle, w.x, w.y, 10);
      }
      return;
    }
    if (state.time >= w.nextShotAt) {
      const bolt = new WeaponBoltSchema(); bolt.angle = w.angle; bolt.bornAt = state.time;
      bolt.x = w.x + Math.cos(w.angle) * 48; bolt.y = w.y + Math.sin(w.angle) * 48;
      w.bolts.set(String(w.nextBolt++), bolt);
      w.nextShotAt += Math.max(1, Math.floor((state.time - w.nextShotAt) / profile.shotMs) + 1) * profile.shotMs;
      if (profile.aimed) w.nextAimAt = profile.orbit ? w.nextShotAt - WEAPON_SHOTS.CHARGE_MS : state.time + 1;
    }
  }
  for (const [id, bolt] of w.bolts.entries()) {
    const x = bolt.x, y = bolt.y, travelAngle = bolt.angle;
    const travel = Math.min(profile.speed * Math.min(dt, Math.max(0, (state.time - bolt.bornAt) / 1000)), Math.max(0, profile.range - bolt.traveled));
    const seconds = travel / profile.speed;
    bolt.x += Math.cos(bolt.angle) * travel; bolt.y += Math.sin(bolt.angle) * travel;
    bolt.traveled += travel;
    if (bolt.x < 0 || bolt.y < 0 || bolt.x > state.worldWidth || bolt.y > state.worldHeight) {
      if (w.kind !== 'ricochet' || bolt.bounces >= 2) { w.bolts.delete(id); continue; }
      const vx = Math.cos(bolt.angle) * (bolt.x < 0 || bolt.x > state.worldWidth ? -1 : 1);
      const vy = Math.sin(bolt.angle) * (bolt.y < 0 || bolt.y > state.worldHeight ? -1 : 1);
      bolt.angle = Math.atan2(vy, vx); bolt.bounces++;
      bolt.x = Math.max(0, Math.min(state.worldWidth, bolt.x)); bolt.y = Math.max(0, Math.min(state.worldHeight, bolt.y));
    }
    for (const p of state.players.values()) {
      if (!canHit(w, p, state.time, true)) continue;
      if (!sweptHit(x, y, bolt.x, bolt.y, p.x + p.width / 2, p.y + p.height / 2, p.width / 2 + profile.radius)) continue;
      const impact = firstImpact({ x: p.x + p.width / 2, y: p.y + p.height / 2, vx: 0, vy: 0, radius: p.width / 2 },
        [{ id, x, y, vx: Math.cos(travelAngle) * profile.speed, vy: Math.sin(travelAngle) * profile.speed, radius: profile.radius, visible: false }], seconds);
      const contactAge = state.time - bolt.bornAt - dt * 1000 + (impact?.seconds ?? 0) * 1000;
      // The hollow charge is consumed on contact. It cannot become live inside a body.
      if (contactAge >= WEAPON_SHOTS.ARM_MS && state.time >= (w.hitAt.get(p.sessionId) ?? 0)) damagePlayer(state, w, p, now, travelAngle, x, y, profile.radius);
      w.bolts.delete(id); break;
    }
    if (bolt.traveled >= profile.range) w.bolts.delete(id);
  }
}

function canHit(w: PinwheelSchema, p: PlayerSchema, time: number, sharedBlocked = false): boolean {
  return p.sessionId !== w.owner && p.state === 'alive' && !p.spawnProtected && !p.capturedBy && !p.flying && (sharedBlocked || time >= (w.hitAt.get(p.sessionId) ?? 0));
}

function damagePlayer(state: GameState, w: PinwheelSchema, p: PlayerSchema, now: number, angle: number, fromX: number, fromY: number, radius: number): void {
  const profile = weaponProfile(w.kind), x = p.x + p.width / 2, y = p.y + p.height / 2, size = p.width;
  const amount = Math.min(p.gems, Math.ceil(p.gems * profile.share), Math.max(profile.minimum, Math.ceil(Math.sqrt(p.gems) * profile.root)));
  const glancing = weaponGraze(size, x, y, fromX, fromY, angle, radius, w.kind === 'ion' ? WEAPON_FLEET.ION_RANGE : Infinity);
  const { lost, out, earned, blocked } = weaponDamage(state, p, w.owner, amount, now, glancing);
  if (blocked) return;
  // Keep the impact's initial push, but let the defender steer through its brief drift.
  if (!out && !glancing) p.pushWithControl(Math.cos(angle), Math.sin(angle), PINWHEEL.HIT_PUSH * PUSH.FRICTION);
  const lateral = (x - fromX) * Math.sin(angle) - (y - fromY) * Math.cos(angle);
  const entry = Math.sqrt(Math.max(0, size * size / 4 - lateral * lateral));
  const hitX = glancing ? x - Math.sin(angle) * lateral - Math.cos(angle) * entry : x;
  const hitY = glancing ? y + Math.cos(angle) * lateral - Math.sin(angle) * entry : y;
  state.credit(p, w.kind, now, w.owner, { gems: lost, earned, out, x: hitX, y: hitY, size, glancing });
  w.hitAt.set(p.sessionId, state.time + (w.kind === 'ion' ? 900 : PINWHEEL.HIT_IMMUNE_MS));
}

function retireWeapon(state: GameState, w: PinwheelSchema): void {
  if (!w.fixedRecipe) w.kind = w.kind === 'pulsar' ? 'pinwheel' : 'pulsar';
  w.phase = 'waiting'; w.at = state.time + (weaponProfile(w.kind).orbit ? WEAPON_FLEET.ORBIT_RESPAWN_MS : PINWHEEL.RESPAWN_MS);
  w.owner = ''; w.claimUntil = 0; w.progress = 0;
  w.parts.clear(); w.bolts.clear(); w.pulseHits.clear(); w.pulseGrazes.clear(); w.pulsePositions.clear();
  w.pulseAt = w.beatAt = 0; w.aimPoint = null;
}

/** A new round: every weapon set goes back to waiting, owned by nobody, released on the opening schedule after `delayMs`. */
export function resetWeaponsForRound(state: GameState, delayMs = 0): void {
  allWeapons(state).forEach((w, index) => {
    retireWeapon(state, w);
    w.at = state.time + delayMs + PINWHEEL.FIRST_MS + index * WEAPON_FLEET.PARTS_INTERVAL_MS;
  });
  state.nextWeaponPartsAt = state.time + delayMs;
}
