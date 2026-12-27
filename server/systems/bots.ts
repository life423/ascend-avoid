import { deployWeapon } from "./weapons.js";
import type { GameState } from "../schema/GameState.js";
import { PlayerSchema } from "../schema/PlayerSchema.js";
import { BotBrain, pickBotSkill } from "../game/bots.js";
import { CANNON, EXHALE, GAME_CONSTANTS } from "../constants/gameConstants.js";
import { cannonImpactSpeed, launchSpeed } from "../game/cannon.js";
import { botShotView, botShotVisible, cannonTargetAppeal, leaderShotOpportunity } from '../game/botAim.js';
import { exhale, fireCaptive, stealWeight, injuryVulnerable } from "./inhale.js";
import { botPreyAvailable, botSuctionThreat } from '../game/botTargets.js';
import { waveIntercepts } from '../game/gustWave.js';
import { wriggle } from './struggle.js';
import { blackHoleIsLethal } from '../game/blackHole.js';

const { PLAYER_STATE, BOTS, INHALE, BOMBS } = GAME_CONSTANTS;

/**
 * Bots capture smaller creatures, pick up bombs, and spit them at a good target: someone big,
 * slow, or rooted while inhaling. A lit bomb in the mouth goes straight back out.
 */
export function botMouth(state: GameState, bot: PlayerSchema, now: number) : void {
  const brain = state.brains.get(bot.sessionId);
  if (bot.state !== PLAYER_STATE.ALIVE || bot.flying) { brain?.cannonAim.reset(); return; }
  if (bot.capturedBy) {
    brain?.cannonAim.reset();
    bot.steer(0, 0);
    if (brain?.wrigglesNow(bot.capturedBy, now)) wriggle(state, bot, now);
    return;
  }
  const cometEscape = brain?.relicDodge.move(bot, state, now);
  if (cometEscape) {
    bot.stopInhale(now);
    bot.aimAt(0, 0);
    brain?.cannonAim.reset();
    bot.steer(cometEscape.x, cometEscape.y);
    return;
  }
  const cx = bot.x + bot.width / 2;
  const cy = bot.y + bot.height / 2;
  if (bot.gulping) {
    brain?.noteCatch(bot.gulping, now);
    if (!bot.stunned) botFire(state, bot, cx, cy, now);
    return;
  }
  if (bot.sliding || bot.recovering || bot.stunned) { brain?.cannonAim.reset(); return; }
  if (bot.breathingBlocked) { bot.stopInhale(now); return; }
  if (bot.mouth) {
    let target: PlayerSchema | null = null;
    let best = -Infinity;
    state.players.forEach((other) => {
      if (other === bot || other.state !== PLAYER_STATE.ALIVE || other.spawnProtected || now < other.shotAtUntil) return;
      const d = Math.hypot(other.x + other.width / 2 - cx, other.y + other.height / 2 - cy);
      if (d < 140 || d > (bot.mouth === 'critter' ? BOTS.CRITTER_RANGE + other.width / 2 : 360)) return;
      const score = other.width + (other.inhaling ? 60 : 0) - d * 0.1;
      if (score > best) {
        best = score;
        target = other;
      }
    });
    const aim = target as PlayerSchema | null;
    if (bot.mouth === "critter") {
      // Same spit as a person's; a bot lines it up a little before letting go
      if (aim && Math.random() < 0.06) {
        aim.shotAtUntil = now + BOTS.PILE_ON_MS;
        state.spit(bot, aim.x + aim.width / 2 - cx + (Math.random() - 0.5) * 60, aim.y + aim.height / 2 - cy + (Math.random() - 0.5) * 60, now);
      }
    } else if (bot.mouth === "lit") {
      state.spit(bot, aim ? aim.x + aim.width / 2 - cx : Math.cos(bot.facing), aim ? aim.y + aim.height / 2 - cy : Math.sin(bot.facing), now);
    } else if (aim && Math.random() < 0.03) {
      state.spit(bot, aim.x + aim.width / 2 - cx + (Math.random() - 0.5) * 60, aim.y + aim.height / 2 - cy + (Math.random() - 0.5) * 60, now);
    }
    return;
  }
  const robber = botSuctionThreat(state, bot, now);
  if (brain?.gustDefense.ready(robber?.sessionId ?? '', now) && robber && now >= bot.exhaleReadyAt && bot.stamina + 1e-9 >= EXHALE.BREATH_COST) {
    const dx = robber.x + robber.width / 2 - cx, dy = robber.y + robber.height / 2 - cy;
    const robberMouth={x:robber.x+robber.width/2+Math.cos(robber.facing)*robber.width*.3,y:robber.y+robber.height/2+Math.sin(robber.facing)*robber.width*.3};
    const rearWave={x:cx,y:cy,width:bot.width,facing:bot.facing,at:state.time-EXHALE.WAVE_WRAP_MS};
    // The same brief rear shove a human can trigger; never wait on persistent cover.
    if(waveIntercepts(rearWave,state.time,robberMouth,{x:cx,y:cy})){
      bot.stopInhale(now);exhale(state,bot,now);brain.gustDefense.attempted(now);return;
    }
    // A human can hold/aim and release into a puff. Use that same turn rate and breath cost.
    if (!bot.inhaling) bot.startInhale(now, INHALE.MAX_MS);
    bot.aimAt(dx, dy);
    if (Math.abs(angleGap(bot.facing, Math.atan2(dy, dx))) < BOTS.FIRE_AIM * 2) {
      bot.stopInhale(now); exhale(state, bot, now); brain.gustDefense.attempted(now);
    } else if (!bot.inhaling || bot.stamina < EXHALE.BREATH_COST) {
      bot.stopInhale(now); brain.gustDefense.attempted(now);
    }
    return;
  }
  if (brain?.isDisengaging(now)) {
    bot.stopInhale(now);
    return;
  }
  // A minnow that has just become full lets go of whatever it was inhaling
  if (bot.inhaling && brain?.isFullMinnow(bot)) { bot.stopInhale(now); bot.inhaleIdleSince = 0; return; }
  // Inhaling: keep the mouth on whoever it's robbing or capturing for as long as its breath lasts,
  // and let go once nobody has been in its inhale for a moment (saving its breath)
  if (bot.inhaling) {
    const primary = bot.stealingFrom ? state.players.get(bot.stealingFrom) : undefined;
    const held = [primary, brain?.victim, state.players.get(bot.latchTarget)].find(other => other && botPreyAvailable(state, bot, other, now) && stealWeight(state, bot, other) > 0);
    if (held) {
      const aim = brain ? brain.inhaleAim(held.sessionId, held.x + held.width / 2 - cx, held.y + held.height / 2 - cy, now) : { x: held.x + held.width / 2 - cx, y: held.y + held.height / 2 - cy };
      bot.aimAt(aim.x, aim.y);
      bot.inhaleIdleSince = 0;
    } else if (primary && !botPreyAvailable(state, bot, primary, now)) {
      bot.stopInhale(now); bot.inhaleIdleSince = 0;
    } else if (!bot.inhaleIdleSince) {
      bot.inhaleIdleSince = now;
    } else if (now - bot.inhaleIdleSince > 700) {
      bot.stopInhale(now);
      bot.inhaleIdleSince = 0;
    }
    return;
  }
  if (Math.random() > 0.12) return;
  // A full minnow keeps its mouth shut (it still puffs to defend itself, above)
  if (brain?.isFullMinnow(bot)) return;
  // A satisfied bot leaves small creatures alone, even ones that wander into its mouth (rivals near its size are still fair game)
  const gorged = brain?.isContent(bot, state) ?? false;
  const reach = INHALE.REACH + bot.width * INHALE.REACH_PER_SIZE;
  let want: { x: number; y: number; id?: string } | null = null;
  let nearest = reach;
  let captureAppeal = 0;
  // An injured rival cannot counter-inhale. Exploit that finite real opening before collecting ammo.
  state.players.forEach(other => {
    if ((gorged && other.width < bot.width * BOTS.CONTENT_RIVAL_RATIO) || !botPreyAvailable(state, bot, other, now) || !injuryVulnerable(state, other) || other.gems < 1 || robbersOf(state, other.sessionId) >= BOTS.MAX_ROBBERS) return;
    const ox = other.x + other.width / 2, oy = other.y + other.height / 2, d = Math.hypot(ox - cx, oy - cy);
    if (d - other.width / 2 > reach + bot.width * .3) return;
    const appeal = (other.gems + 2) / (d + 60);
    if (appeal > captureAppeal) { captureAppeal = appeal; want = { x: ox, y: oy, id: other.sessionId }; }
  });
  const injuredOpening = want !== null;
  state.players.forEach((other) => {
    if (injuredOpening) return;
    if (!botPreyAvailable(state, bot, other, now) || other.width * INHALE.EAT_RATIO > bot.width) return;
    if (gorged && other.width < bot.width * BOTS.CONTENT_RIVAL_RATIO) return;
    if (robbersOf(state, other.sessionId) >= BOTS.MAX_ROBBERS) return;
    const d = Math.hypot(other.x + other.width / 2 - cx, other.y + other.height / 2 - cy);
    const appeal = (other.gems + 2) / (d + 60);
    if (d < reach && appeal > captureAppeal) {
      captureAppeal = appeal;
      nearest = d;
      want = { x: other.x + other.width / 2, y: other.y + other.height / 2, id: other.sessionId };
    }
  });
  state.bombs.forEach((bomb) => {
    if (bomb.heldBy || bomb.respawnAt || bomb.lit()) return;
    const d = Math.hypot(bomb.x - cx, bomb.y - cy);
    if (d < Math.min(nearest, 170)) {
      nearest = d;
      want = { x: bomb.x, y: bomb.y };
    }
  });
  state.critters.forEach((critter) => {
    if (critter.heldBy || critter.respawnAt || critter.flying) return;
    const d = Math.hypot(critter.x - cx, critter.y - cy);
    if (d < Math.min(nearest, 200)) {
      nearest = d;
      want = { x: critter.x, y: critter.y };
    }
  });
  const goal = want as { x: number; y: number; id?: string } | null;
  if (!goal) return;
  // As long as its breath lasts (it lets go once nobody is in its inhale)
  bot.inhaleIdleSince = 0;
  bot.startInhale(now, INHALE.MAX_MS);
  const aim = brain && goal.id ? brain.inhaleAim(goal.id, goal.x - cx, goal.y - cy, now) : { x: goal.x - cx, y: goal.y - cy };
  bot.aimAt(aim.x, aim.y);
}

/** How many creatures are robbing this one right now */
function robbersOf(state: GameState, id: string) : number {
  let n = 0;
  state.players.forEach((other) => {
    if (other.robbing.split(",").includes(id)) n++;
  });
  return n;
}

/** Which way a bot should run to get clear of a lit bomb about to go off (null when it's safe) */
function bombDanger(state: GameState, bot: PlayerSchema) : { x: number; y: number } | null {
  const cx = bot.x + bot.width / 2;
  const cy = bot.y + bot.height / 2;
  let escape: { x: number; y: number } | null = null;
  state.bombs.forEach((bomb) => {
    if (escape || !bomb.lit() || bomb.heldBy || bomb.respawnAt) return;
    const d = Math.hypot(cx - bomb.x, cy - bomb.y);
    if (d > BOMBS.BLAST_RADIUS + bot.width / 2 + 40 || bomb.explodesAt - state.time > 1600) return;
    escape = d > 1e-6 ? { x: (cx - bomb.x) / d, y: (cy - bomb.y) / d } : { x: 1, y: 0 };
  });
  return escape as { x: number; y: number } | null;
}

/** Keep the world lively: bots fill in until `botFill` are playing, and make room as people arrive */
export function balanceBots(state: GameState, now: number) : void {
  let people = 0;
  state.players.forEach((player) => {
    if (!player.isBot) people++;
  });
  const wanted = people === 0 ? 0 : Math.max(0, state.botFill - people);
  while (state.brains.size < wanted) addBot(state, now);
  while (state.brains.size > wanted) removeBot(state);
}

function addBot(state: GameState, now: number) : void {
  const id = `bot-${state.nextBotId++}`;
  const taken = new Set<string>();
  state.players.forEach((player) => taken.add(player.name));
  const free = BOTS.NAMES.filter((name) => !taken.has(name));
  const bot = new PlayerSchema(id, state.nextPlayerIndex++);
  bot.name = free.length > 0 ? free[Math.floor(Math.random() * free.length)] : `Bot ${state.nextBotId}`;
  bot.isBot = true;
  state.players.set(id, bot);
  let minnows = 0;
  state.brains.forEach(brain => { if (brain.minnow) minnows++; });
  // Keep about BOTS.MINNOW.SHARE of the arena's bots as minnows as bots come and go
  const minnow = minnows < Math.round(BOTS.MINNOW.SHARE * (state.brains.size + 1));
  state.brains.set(id, new BotBrain(pickBotSkill(state), Math.random, minnow));
  state.spawn(bot, now);
}

/** Loaded bots choose a real target and settle their ordinary body aim before firing. */
function botFire(state: GameState, bot: PlayerSchema, cx: number, cy: number, now: number) : void {
  const captive = state.players.get(bot.gulping);
  const brain = state.brains.get(bot.sessionId);
  if (!captive || !brain) return;
  bot.captureNeedsRelease = false; // AI releases capture input; its later shot is a separate decision.
  const view = botShotView(state, bot);
  const valid = (id: string): boolean => {
    if (id.startsWith('hole:')) {
      const [index,generation] = id.slice(5).split(':').map(Number);
      const hole = state.blackHoles.at(index);
      if (!hole || generation !== hole.generation || !blackHoleIsLethal(hole,state.time) || state.shiftPhase === 'grace' || !state.isFloorAt(hole.x,hole.y)
        || !botShotVisible(view, hole.x, hole.y, hole.radius)) return false;
      const d = Math.hypot(hole.x - cx, hole.y - cy);
      if (hole.phase === 'closing' && state.time + 700 + d/launchSpeed(bot.width)*1500 >= hole.at) return false;
      return d <= BOTS.FIRE_RANGE && d > (bot.width + CANNON.BULLET_SIZE) / 2 + CANNON.LAUNCH_CLEARANCE + hole.radius;
    }
    const other = state.players.get(id);
    return !!other && other !== bot && other !== captive && other.state === PLAYER_STATE.ALIVE
      && !other.spawnProtected && !other.capturedBy && !other.flying && now >= other.impactImmuneUntil
      && botShotVisible(view, other.x + other.width / 2, other.y + other.height / 2, other.width / 2)
      && Math.hypot(other.x + other.width / 2 - cx, other.y + other.height / 2 - cy) - (bot.width + other.width) / 2 <= BOTS.FIRE_RANGE;
  };
  const shot = brain.cannonAim.update(`${bot.gulping}:${bot.captureStartedAt}`, bot.captureStartedAt, now, bot.facing, () => {
    const leaderShot = leaderShotOpportunity(state, bot, now);
    if (leaderShot) return leaderShot;
    let target: { id: string; angle: number } | null = null;
    let best = -Infinity;
    // Not at somebody who has just been shot at: there are others
    state.players.forEach((other, id) => {
      if (!valid(id) || now < other.shotAtUntil) return;
      const dx = other.x + other.width / 2 - cx, dy = other.y + other.height / 2 - cy, d = Math.hypot(dx, dy);
      const score = cannonTargetAppeal(other.gems, other.width, CANNON.PAYLOAD_SIZE, cannonImpactSpeed(launchSpeed(bot.width), bot.width), d, bot.width)
        + (id === brain.grudgeAgainst(now) ? BOTS.GRUDGE_SHOT : 0);
      if (score > best) { best = score; target = { id, angle: Math.atan2(dy, dx) }; }
    });
    state.blackHoles.forEach((hole, index) => {
      const id = `hole:${index}:${hole.generation}`;
      if (!valid(id)) return;
      const dx = hole.x - cx, dy = hole.y - cy, score = 160 - Math.hypot(dx, dy) * .05;
      if (score > best) { best = score; target = { id, angle: Math.atan2(dy, dx) }; }
    });
    return target;
  }, valid);
  // Use the same independent loaded aim as a human; preserve the brain's movement/repositioning.
  bot.aimAt(shot.hasTarget ? Math.cos(shot.angle) : 0, shot.hasTarget ? Math.sin(shot.angle) : 0);
  const target = shot.ready ? state.players.get(brain.cannonAim.targetId ?? '') : null;
  if (target) target.shotAtUntil = now + BOTS.PILE_ON_MS;
  if (shot.ready) fireCaptive(state, bot, now);
}

/** The shortest turn from one angle to another, in radians (signed) */
function angleGap(from: number, to: number) : number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** The bot with the fewest gems leaves */
function removeBot(state: GameState) : void {
  const pick = { id: "", gems: Infinity };
  // Leave about BOTS.MINNOW.SHARE of the remaining bots as minnows: drop the poorest bot of whichever kind is over its share
  let minnows = 0;
  state.brains.forEach(brain => { if (brain.minnow) minnows++; });
  const removeMinnow = minnows > Math.round(BOTS.MINNOW.SHARE * (state.brains.size - 1));
  state.brains.forEach((brain, id) => {
    if (brain.minnow !== removeMinnow) return;
    const gems = state.players.get(id)?.gems ?? 0;
    if (gems < pick.gems) {
      pick.id = id;
      pick.gems = gems;
    }
  });
  state.brains.delete(pick.id);
  state.players.delete(pick.id);
}

/** Bots remember who just caught or robbed them (anyone, person or bot: the same for all) */
function noteGrudges(state: GameState, now: number): void {
  state.players.forEach((player) => {
    if (player.capturedBy) state.brains.get(player.sessionId)?.noteWronged(player.capturedBy, now);
    if (!player.robbing) return;
    for (const victim of player.robbing.split(",")) if (victim) state.brains.get(victim)?.noteWronged(player.sessionId, now);
  });
}

/** Produce bot inputs before the shared movement pass. */
export function updateBots(state: GameState, now: number): void {
  noteGrudges(state, now);
  state.brains.forEach((brain, id) => {
    const bot = state.players.get(id);
    const deciding = bot ? now >= brain.nextThinkAt : false;
    if (bot) brain.think(bot, state, now);
    if (bot && deciding) {
      // Bots steer the way they decided (or stop)
      bot.steer(brain.steering.x, brain.steering.y);
      // Clear out of a lit bomb's blast
      const escape = bombDanger(state, bot);
      if (escape) {
        if (bot.inhaling) bot.stopInhale();
        bot.steer(escape.x, escape.y);
      }
    }
    if (bot) botMouth(state, bot, now);
    if (bot && brain.weaponPlan.readyToPlace(state, bot, now) && deployWeapon(state, bot)) brain.weaponPlan.placed();
    // Between decisions, a bot stops rather than walk off the edge
    if (bot && state.shiftPhase === "shift") {
      const way = bot.steering();
      const reach = bot.width / 2 + 24;
      if ((way.x || way.y) && !state.isFloorAt(bot.x + bot.width / 2 + way.x * reach, bot.y + bot.height / 2 + way.y * reach)) bot.steer(0, 0);
    }
  });
}
