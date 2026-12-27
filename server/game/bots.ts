import { ARENA_RULES, BOTS, INHALE, PLAYER_STATE, TURBINE } from "../constants/gameConstants.js";
import { hop, moveSpeed } from "./movement.js";
import { constrainArena } from './arenaBoundary.js';
import { BotCannonAim, botShotView, botShotVisible } from './botAim.js';
import { BotGustDefense } from './botDefense.js';
import { BotWeaponPlan } from './botWeapons.js';
import { BotProjectileDodge } from './botProjectiles.js';
import { BotPulsarDodge } from './botPulsar.js';
import { BotRelicDodge } from './botRelic.js';
import { botPreyAvailable, botSuctionThreat, botCaptureThreat } from './botTargets.js';
import { injuryVulnerable } from '../systems/inhale.js';
import type { Box, Direction } from "./movement.js";
import type { GameState } from "../schema/GameState.js";
import type { PlayerSchema } from "../schema/PlayerSchema.js";

/** Where a bot is heading, until when, and which gem it's after (if any) */
interface Goal {
  x: number;
  y: number;
  until: number;
  gemId?: string;
}

const MOVES: (Direction | null)[] = [null, "up", "down", "left", "right"];
/** Which way each compass hop pushes the stick */
const STEER: Record<Direction, { x: number; y: number }> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export type BotSkill = keyof typeof BOTS.SKILLS;

const typicalCache = new WeakMap<GameState, { time: number; gems: number }>();
/** The median gems of creatures in play, bots and people alike (recomputed once per world tick) */
export function typicalGems(world: GameState): number {
  const cached = typicalCache.get(world);
  if (cached && cached.time === world.time) return cached.gems;
  const gems: number[] = [];
  world.players.forEach(p => { if (p.state === PLAYER_STATE.ALIVE) gems.push(p.gems); });
  gems.sort((a, b) => a - b);
  const median = gems.length ? gems[Math.floor(gems.length / 2)] : 0;
  typicalCache.set(world, { time: world.time, gems: median });
  return median;
}
const SKILL_ORDER: BotSkill[] = ['clumsy', 'average', 'sharp'];
const between = (range: readonly number[], random: () => number) => range[0] + random() * (range[1] - range[0]);

/** The tier the arena is shortest of, so every arena keeps its mix as bots come and go. */
export function pickBotSkill(world: GameState, random: () => number = Math.random): BotSkill {
  const counts: Record<BotSkill, number> = { clumsy: 0, average: 0, sharp: 0 };
  world.brains.forEach(brain => counts[brain.skill]++);
  const total = world.brains.size + 1;
  let pick: BotSkill = 'average', shortfall = -Infinity;
  for (const skill of SKILL_ORDER) {
    const gap = BOTS.SKILLS[skill].share * total - counts[skill] + random() * 0.01;
    if (gap > shortfall) { shortfall = gap; pick = skill; }
  }
  return pick;
}

/** Seconds until traffic would hit a box that stays put (Infinity if nothing does within LOOK_AHEAD) */
function timeToImpact(box: Box, world: GameState): number {
  const margin = BOTS.SAFETY_MARGIN;
  let soonest = Infinity;
  world.obstacles.forEach((o) => {
    for (let t = 0; t <= BOTS.LOOK_AHEAD && t < soonest; t += 0.1) {
      const ox = o.x + o.vx * t;
      const oy = o.y + o.vy * t;
      if (
        ox - margin < box.x + box.width &&
        ox + o.width + margin > box.x &&
        oy - margin < box.y + box.height &&
        oy + o.height + margin > box.y
      ) {
        soonest = t;
        break;
      }
    }
  });
  world.comets.forEach((comet) => {
    for (let t = 0; t <= BOTS.LOOK_AHEAD && t < soonest; t += 0.1) {
      const cx = comet.x + comet.vx * t;
      const cy = comet.y + comet.vy * t;
      const dx = Math.max(box.x - cx, 0, cx - (box.x + box.width));
      const dy = Math.max(box.y - cy, 0, cy - (box.y + box.height));
      if (Math.hypot(dx, dy) <= comet.radius + margin) {
        soonest = t;
        break;
      }
    }
  });
  world.balls.forEach((ball) => {
    for (let t = 0; t <= BOTS.LOOK_AHEAD && t < soonest; t += 0.1) {
      const bx = ball.x + ball.vx * t;
      const by = ball.y + ball.vy * t;
      const dx = Math.max(box.x - bx, 0, bx - (box.x + box.width));
      const dy = Math.max(box.y - by, 0, by - (box.y + box.height));
      if (Math.hypot(dx, dy) <= ball.radius + margin) {
        soonest = t;
        break;
      }
    }
  });
  return soonest;
}

/**
 * The mind of one bot. A few times a second it picks a hop (or none): it dodges the traffic it
 * can see coming, gathers crystals, assembles weapons and hunts reachable rivals. Its hops
 * go through the same rules as everyone's (PlayerSchema.requestHop), so a bot
 * is never faster than a person could be. Each bot differs a little in reaction speed,
 * carelessness and appetite for shoving.
 */
export class BotBrain {
  readonly skill: BotSkill;
  readonly cannonAim: BotCannonAim;
  readonly gustDefense = new BotGustDefense();
  readonly weaponPlan = new BotWeaponPlan();
  readonly projectileDodge = new BotProjectileDodge();
  readonly pulsarDodge = new BotPulsarDodge();
  readonly relicDodge = new BotRelicDodge();
  /** When the bot next decides (it keeps steering the same way until then) */
  nextThinkAt = 0;
  /** Who the bot is hunting, if anyone (it runs into them to shove them) */
  victim: PlayerSchema | null = null;
  private goal: Goal | null = null;
  private readonly thinkMs: number;
  private readonly mistakeChance: number;
  private readonly aggression: number;
  /** Some bots go for the jackpot however many gems they have */
  private readonly reckless = Math.random() < 0.3;
  /** A taste of its own, so bots don't all rank the same creature first */
  private readonly taste = Math.random();
  /** The chase it's on (who, since when), and creatures it has given up on for a while (until when) */
  private hunt: { id: string; since: number } | null = null;
  private readonly shunned = new Map<string, number>();
  private disperseUntil = 0;
  private disperseGoal = { x: 0, y: 0 };
  /** How long a new chance must stay in view before the bot notices it (a person's reaction time) */
  private readonly noticeMs: number;
  /** When each possible quarry first came into view, to apply noticeMs */
  private readonly seen = new Map<string, number>();
  private looked = false;
  /** Who this bot has caught, and when */
  private readonly caught = new Map<string, number>();
  /** Past this many gems the bot is satisfied: it stops hunting and chasing far gems, and shared upkeep slims it */
  readonly content: number;
  private readonly inhaleAimError: number;
  private aimKey = '';
  private aimSince = 0;
  private aimOffset = 0;
  /** Who last caught or robbed this bot, and until when it holds that against them */
  private grudge: { id: string; until: number } | null = null;
  /**
   * Which way the bot pushes its stick, length 0 or 1. think() picks the best compass hop as before; when
   * it is gathering, wandering or getting away and the straight line to its goal scores as well (no traffic,
   * crowd or edge in the way), the bot steers along that line instead, like a thumb on a stick.
   */
  steering: { x: number; y: number } = { x: 0, y: 0 };
  /** Set by decide() when the bot steers straight along its goal line rather than by its compass hop */
  private steeredStraight = false;
  isDisengaging(now: number): boolean { return now < this.disperseUntil; }
  /** A minnow plays small: see BOTS.MINNOW */
  readonly minnow: boolean;
  /** Whether this minnow has grown enough and now just keeps out of the way */
  isFullMinnow(bot: PlayerSchema): boolean { return this.minnow && bot.gems >= BOTS.MINNOW.FULL_GEMS; }

  /** Whether this caught bot presses its button right now (its tier sets how fast it can, slower than a quick thumb) */
  wrigglesNow(captorId: string, now: number): boolean {
    if (this.wriggle?.captor !== captorId || now - this.wriggle.next > 2000) {
      this.wriggle = { captor: captorId, next: now + between(BOTS.STRUGGLE_START_MS, Math.random) };
      return false;
    }
    if (now < this.wriggle.next) return false;
    this.wriggle.next = now + BOTS.STRUGGLE_TAP_MS[this.skill] * (0.8 + Math.random() * 0.4);
    return true;
  }
  private wriggle: { captor: string; next: number } | null = null;

  /** Remember who caught or robbed this bot: for a while it would rather hunt them, and fire at them, than anyone else */
  noteWronged(id: string, now: number): void {
    if (this.grudge?.id === id && this.grudge.until - now > BOTS.GRUDGE_MS - 1000) return;
    this.grudge = { id, until: now + BOTS.GRUDGE_MS };
    this.shunned.delete(id);
  }

  /** Who this bot holds a grudge against right now, if anyone */
  grudgeAgainst(now: number): string | null {
    return this.grudge && now < this.grudge.until ? this.grudge.id : null;
  }

  constructor(skill: BotSkill = 'average', random: () => number = Math.random, minnow = false) {
    const tier = BOTS.SKILLS[skill];
    this.skill = skill;
    this.minnow = minnow;
    this.thinkMs = between(tier.thinkMs, random);
    this.mistakeChance = BOTS.MISTAKE_CHANCE * (0.5 + random()) * tier.mistakes;
    this.aggression = random() * BOTS.MAX_AGGRESSION;
    this.noticeMs = between(tier.noticeMs, random);
    this.content = Math.round(between(tier.content, random));
    this.inhaleAimError = tier.inhaleAim;
    this.cannonAim = new BotCannonAim(random, tier.aim, tier.fireReact);
  }

  /**
   * Satisfied bots stop farming small creatures and far gems and fight only rivals near their size, so
   * ordinary upkeep slims them. A bot is satisfied once it is both past its own appetite and far ahead
   * of the arena's typical creature, so the pack keeps fighting while a runaway leader eases off.
   */
  isContent(bot: PlayerSchema, world: GameState): boolean {
    return bot.gems >= Math.max(this.content, BOTS.CONTENT_LEAD_FACTOR * typicalGems(world));
  }

  /** Remember a catch: chase someone else next, and let every bot see this creature was just caught */
  noteCatch(id: string, now: number): void {
    if (this.caught.has(id) && now - (this.caught.get(id) ?? 0) < 1000) return;
    this.caught.set(id, now);
    this.shunned.set(id, now + BOTS.AFTER_CATCH_SHUN_MS);
    if (this.hunt?.id === id) this.hunt = null;
    for (const [other, at] of this.caught) if (now - at > BOTS.RECENT_CATCH_MS) this.caught.delete(other);
  }

  caughtRecently(id: string, now: number): boolean {
    const at = this.caught.get(id);
    return at !== undefined && now - at < BOTS.RECENT_CATCH_MS;
  }

  /**
   * Where the bot actually points its mouth when it means to point at (dx, dy): its first aim at a
   * new quarry is off by its tier's error, corrected over INHALE_AIM_SETTLE_MS, as a person's would be.
   */
  inhaleAim(key: string, dx: number, dy: number, now: number, random: () => number = Math.random): { x: number; y: number } {
    if (key !== this.aimKey) {
      this.aimKey = key;
      this.aimSince = now;
      this.aimOffset = (random() < 0.5 ? -1 : 1) * this.inhaleAimError * (0.5 + random() * 0.5);
    }
    const offset = this.aimOffset * Math.max(0, 1 - (now - this.aimSince) / BOTS.INHALE_AIM_SETTLE_MS);
    const cos = Math.cos(offset), sin = Math.sin(offset);
    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  }

  /** The hop to make now, if any */
  think(bot: PlayerSchema, world: GameState, now: number): Direction | null {
    // Read the same sustained public cue between steering decisions.
    this.projectileDodge.observeAim(bot, world, now);
    if (now < this.nextThinkAt) return null;
    this.nextThinkAt = now + this.thinkMs * (0.8 + Math.random() * 0.4);
    this.steeredStraight = false;
    const move = this.decide(bot, world, now);
    if (!this.steeredStraight) this.steering = move ? { ...STEER[move] } : { x: 0, y: 0 };
    return move;
  }

  private decide(bot: PlayerSchema, world: GameState, now: number): Direction | null {
    if (bot.state !== PLAYER_STATE.ALIVE) return null;
    if (bot.sliding || bot.recovering) {
      if (bot.breathingBlocked) this.weaponPlan.goal(world, bot, now);
      return null;
    }
    if (botSuctionThreat(world, bot, now) || botCaptureThreat(world, bot)) this.disperseUntil = 0;
    else this.spreadOut(bot, world, now);
    if (!this.isDisengaging(now) && Math.random() < this.mistakeChance) {
      // A careless hop (misjudging traffic), though never straight over the edge
      const careless = MOVES[Math.floor(Math.random() * MOVES.length)];
      if (!careless || !world.shiftsOn || world.shiftPhase === "normal") return careless;
      const box = { x: bot.x, y: bot.y, width: bot.width, height: bot.height };
      hop(box, careless, world.worldWidth, world.worldHeight);
      if (world.isFloorAt(box.x + box.width / 2, box.y + box.height / 2)) return careless;
    }

    const dodge = this.projectileDodge.move(bot, world, now) ?? this.pulsarDodge.move(bot, world, now);
    if (dodge) { this.victim = null; return dodge; }
    const target = this.target(bot, world, now);
    const distanceFrom = (box: Box) =>
      Math.hypot(target.x - (box.x + box.width / 2), target.y - (box.y + box.height / 2));
    const here = distanceFrom(bot);
    let best: Direction | null = null;
    let bestScore = -Infinity;
    const scoreBox = (box: Box): number => {
      const impact = bot.isSafe() ? Infinity : timeToImpact(box, world);
      // Staying clear of traffic comes first (the later a hit would come, the better); then
      // getting closer to the goal
      let score = (impact === Infinity ? 10000 : impact * 1000) + (here - distanceFrom(box)) + Math.random() * 5;
      // Crowds: a hop that lands it among other creatures (not the one it's after) counts against it, so bots spread out
      score -= BOTS.CROWD_PENALTY * this.crowding(bot, box, world);
      // Never hop over the edge during a shift, and keep to the new floor during its grace period
      if (world.shiftsOn && world.shiftPhase !== "normal") {
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        if (!world.isFloorAt(x, y)) score -= world.shiftPhase === "shift" ? 20000 : 500;
        // Standing right at the edge invites a shove over it
        else if (!world.isFloorAt(x + 35, y) || !world.isFloorAt(x - 35, y) || !world.isFloorAt(x, y + 35) || !world.isFloorAt(x, y - 35)) score -= 40;
      }
      return score;
    };
    for (const move of MOVES) {
      const box = { x: bot.x, y: bot.y, width: bot.width, height: bot.height };
      if (move) hop(box, move, world.worldWidth, world.worldHeight);
      const score = scoreBox(box);
      if (score > bestScore) {
        bestScore = score;
        best = move;
      }
    }
    // The straight line to the goal, if it is at least as good as the best compass hop (people steer at an angle).
    // Not while chasing someone: a straight-line chase made bots far better hunters than people at the same
    // speed (beginner knockouts went from 0.46 to 1.22 per 4 min in scripts/beginner-first-session.cjs)
    if (best && here > 1 && !this.victim) {
      const cx = bot.x + bot.width / 2, cy = bot.y + bot.height / 2;
      const toward = Math.atan2(target.y - cy, target.x - cx) + (Math.random() * 2 - 1) * BOTS.STEER_JITTER;
      const length = Math.min(here, Math.max(ARENA_RULES.HOP, bot.width + ARENA_RULES.HOP_BEYOND_SIZE));
      const box = { x: bot.x + Math.cos(toward) * length, y: bot.y + Math.sin(toward) * length, width: bot.width, height: bot.height };
      constrainArena(box, world.worldWidth, world.worldHeight);
      if (scoreBox(box) >= bestScore - 5) {
        this.steering = { x: Math.cos(toward), y: Math.sin(toward) };
        this.steeredStraight = true;
      }
    }
    return best;
  }

  /** Where the bot is heading: someone to shove, the best gem in sight, or somewhere to wander */
  private target(bot: PlayerSchema, world: GameState, now: number): { x: number; y: number } {
    this.victim = null;
    const cx = bot.x + bot.width / 2;
    const cy = bot.y + bot.height / 2;
    if (this.isDisengaging(now)) return this.disperseGoal;
    // A new floor is coming: get onto it
    if (world.shiftsOn && world.shiftPhase !== "normal" && !world.isFloorAt(cx, cy)) return world.nearestFloorPoint(cx, cy);
    // Escape an actual suction cone sideways before generic size-based retreat can lock us in it.
    const robber = botSuctionThreat(world, bot, now);
    if (robber) {
      const rx = robber.x + robber.width / 2;
      const ry = robber.y + robber.height / 2;
      const fx = Math.cos(robber.facing);
      const fy = Math.sin(robber.facing);
      const side = Math.sign((cx - rx) * -fy + (cy - ry) * fx) || 1;
      // Injured creatures cannot puff: favor a faster outward retreat. Healthy
      // creatures still cross the cone while preparing ordinary gust defense.
      const distance = Math.hypot(cx - rx, cy - ry) || 1;
      const fasterRetreat = bot.breathingBlocked && bot.width < robber.width;
      const lateral = fasterRetreat ? 65 : 220;
      const outward = fasterRetreat ? 300 : 220;
      const margin = bot.width / 2 + 40;
      return { x: Math.max(margin, Math.min(world.worldWidth - margin, cx - fy * side * lateral + (cx - rx) / distance * outward)),
        y: Math.max(margin, Math.min(world.worldHeight - margin, cy + fx * side * lateral + (cy - ry) / distance * outward)) };
    }
    // Avoid a capture-capable mouth's real reach before it starts pulling.
    // Active suction above still uses the existing lateral escape behavior.
    const predator = botCaptureThreat(world, bot);
    const threat = predator ? { x: predator.player.x + predator.player.width / 2, y: predator.player.y + predator.player.height / 2, distance: predator.distance }
      : { x: 0, y: 0, distance: Infinity };
    // ...or a turbine's intake: keep out of its inner zone
    world.turbines.forEach((turbine) => {
      if (turbine.phase !== "active") return;
      const mx = turbine.x + Math.cos(turbine.intake) * TURBINE.BODY_RADIUS;
      const my = turbine.y + Math.sin(turbine.intake) * TURBINE.BODY_RADIUS;
      const distance = Math.hypot(mx - cx, my - cy) - bot.width / 2;
      if (distance < TURBINE.DANGER_REACH + 160 && distance < threat.distance) Object.assign(threat, { x: mx, y: my, distance });
    });
    if (Number.isFinite(threat.distance)) {
      // A full minnow only edges away from a hunter that is close, along whichever route crosses the fewest gems
      // (it still slips out of any cone actually pulling it, above, like every creature)
      if (this.isFullMinnow(bot)) {
        if (threat.distance < BOTS.MINNOW.WARY) return this.quietRoute(bot, world, Math.atan2(cy - threat.y, cx - threat.x), Math.PI / 3, 200, 5);
        return this.minnowSpot(bot, world, now);
      }
      return { x: cx + (cx - threat.x) * 3, y: cy + (cy - threat.y) * 3 };
    }
    // Any minnow strolls past someone who has just landed with a shot to take
    const crossing = this.minnow ? this.crossing(bot, world, now) : null;
    if (crossing) return crossing;
    // A full minnow gathers and hunts nothing: it drifts to a quiet spot nearby and waits there
    if (this.isFullMinnow(bot)) return this.minnowSpot(bot, world, now);
    // Low on gems (or just reckless): go for the jackpot
    const content = this.isContent(bot, world);
    if (world.jackpotOn && !content && (bot.gems < 20 || this.reckless)) return { x: world.jackpotX, y: world.jackpotY };
    if (bot.gulping) {
      const target = world.players.get(this.cannonAim.targetId ?? '');
      if (target && target.state === PLAYER_STATE.ALIVE && !target.capturedBy && !target.flying && !target.spawnProtected
        && botShotVisible(botShotView(world, bot), target.x + target.width / 2, target.y + target.height / 2, target.width / 2)) {
        const dx = target.x + target.width / 2 - cx, dy = target.y + target.height / 2 - cy, d = Math.hypot(dx, dy);
        const standOff = Math.max((bot.width + target.width) / 2 + 80, BOTS.FIRE_RANGE * .55);
        // Hold a usable firing distance instead of chasing unrelated ammunition with a full mouth.
        return d <= standOff ? { x: cx, y: cy } : { x: cx + dx * (d - standOff) / d, y: cy + dy * (d - standOff) / d };
      }
      return { x: cx, y: cy };
    }
    const weapon = content ? null : this.weaponPlan.goal(world, bot, now);
    // Someone to rob or catch: go after them (the bot inhales once they are in reach). One it can't catch that
    // is facing it could inhale back, so it goes round to its side and back first
    // (A satisfied bot only takes on rivals near its own size: big fish leave minnows to the others)
    const victim = this.huntTarget(bot, world, now, Boolean(weapon), content);
    if (weapon && !victim) return weapon;
    this.victim = victim;
    if (victim) {
      const vx = victim.x + victim.width / 2;
      const vy = victim.y + victim.height / 2;
      const catchable = victim.width * INHALE.EAT_RATIO <= bot.width;
      const fx = Math.cos(victim.facing);
      const fy = Math.sin(victim.facing);
      const d = Math.hypot(cx - vx, cy - vy) || 1;
      const facingMe = ((cx - vx) * fx + (cy - vy) * fy) / d > 0.5;
      if (facingMe && !catchable && !injuryVulnerable(world, victim)) {
        const side = Math.sign((cx - vx) * -fy + (cy - vy) * fx) || 1;
        return { x: vx - fy * side * (victim.width + 90) - fx * victim.width * 0.6, y: vy + fx * side * (victim.width + 90) - fy * victim.width * 0.6 };
      }
      return { x: vx, y: vy };
    }

    // Growth remains a goal at every size, under the same crystal and decay rules as human players.
    if (this.goal?.gemId && now < this.goal.until && world.gems.has(this.goal.gemId)) return this.goal;

    // The most attractive gem in sight: bigger and closer is better, and less so for every other bot already
    // heading for that spot (a spill draws a crowd for a moment, then the latecomers pick other gems)
    const headings: { x: number; y: number }[] = [];
    world.brains.forEach((brain, id) => {
      const heading = id === bot.sessionId ? null : brain.heading();
      if (heading) headings.push(heading);
    });
    const pick: { goal: Goal | null; worth: number } = { goal: null, worth: 0 };
    world.gems.forEach((gem, id) => {
      const distance = Math.hypot(gem.x - cx, gem.y - cy);
      if (distance > (content ? BOTS.GEM_SIGHT * 0.3 : BOTS.GEM_SIGHT)) return;
      let crowd = 0;
      for (const heading of headings) if (Math.hypot(heading.x - gem.x, heading.y - gem.y) < BOTS.SPILL_CROWD_RANGE) crowd++;
      const worth = gem.value / ((distance + 60) * (1 + BOTS.SPILL_CROWD_PENALTY * crowd));
      if (worth > pick.worth) {
        pick.goal = { x: gem.x, y: gem.y, until: now + 6000, gemId: id };
        pick.worth = worth;
      }
    });
    if (pick.goal) return (this.goal = pick.goal);

    // Nothing in sight: wander somewhere new now and then
    if (!this.goal || this.goal.gemId || now > this.goal.until || Math.hypot(this.goal.x - cx, this.goal.y - cy) < 40) {
      this.goal = {
        x: 100 + Math.random() * (world.worldWidth - 200),
        y: 100 + Math.random() * (world.worldHeight - 200),
        until: now + 8000,
      };
    }
    return this.goal;
  }

  /** A spot a short drift away with as few gems on the way as can be found, re-picked every few seconds */
  private minnowSpot(bot: PlayerSchema, world: GameState, now: number): { x: number; y: number } {
    if (this.goal && !this.goal.gemId && now < this.goal.until) return this.goal;
    const [lo, hi] = BOTS.MINNOW.DRIFT_MS;
    const spot = this.quietRoute(bot, world, Math.random() * Math.PI * 2, Math.PI, BOTS.MINNOW.DRIFT, 8, true);
    this.goal = { ...spot, until: now + lo + Math.random() * (hi - lo) };
    return this.goal;
  }

  /** Someone landed nearby with a shot to take, bot or person: stroll back and forth ahead of them, so there's somebody to aim at. */
  private crossing(bot: PlayerSchema, world: GameState, now: number): { x: number; y: number } | null {
    const { CROSS_RANGE, CROSS_AHEAD, CROSS_WIDTH } = BOTS.MINNOW;
    const cx = bot.x + bot.width / 2, cy = bot.y + bot.height / 2;
    let found: PlayerSchema | null = null, nearest: number = CROSS_RANGE;
    for (const other of world.players.values()) {
      if (other === bot || !other.openingShotLoaded || other.mouth !== 'critter' || other.state !== PLAYER_STATE.ALIVE || other.capturedBy) continue;
      const d = Math.hypot(other.x + other.width / 2 - cx, other.y + other.height / 2 - cy);
      if (d < nearest) { nearest = d; found = other; }
    }
    if (!found) { this.crossSide = 0; return null; }
    const fx = Math.cos(found.facing), fy = Math.sin(found.facing), ahead = found.width / 2 + CROSS_AHEAD;
    const ox = found.x + found.width / 2 + fx * ahead, oy = found.y + found.height / 2 + fy * ahead;
    const across = (cx - ox) * -fy + (cy - oy) * fx;
    if (!this.crossSide) this.crossSide = across > 0 ? -1 : 1;
    else if (across * this.crossSide > CROSS_WIDTH * .7) this.crossSide *= -1;
    const margin = bot.width / 2 + 60;
    this.goal = { until: now + 400,
      x: Math.max(margin, Math.min(world.worldWidth - margin, ox - fy * this.crossSide * CROSS_WIDTH)),
      y: Math.max(margin, Math.min(world.worldHeight - margin, oy + fx * this.crossSide * CROSS_WIDTH)) };
    return this.goal;
  }
  private crossSide = 0;

  /**
   * Of `tries` headings within `spread` either side of `toward`, the end point `distance` away whose
   * straight path passes the fewest gems (walking over a gem picks it up). With `stay`, standing still counts as one option.
   */
  private quietRoute(bot: PlayerSchema, world: GameState, toward: number, spread: number, distance: number, tries: number, stay = false): { x: number; y: number } {
    const cx = bot.x + bot.width / 2, cy = bot.y + bot.height / 2;
    const margin = bot.width / 2 + 60, clear = bot.width / 2 + 40;
    let best = { x: cx, y: cy }, fewest = Infinity;
    for (let i = 0; i < tries + (stay ? 1 : 0); i++) {
      const angle = toward + (tries > 1 ? (i / (tries - 1) - 0.5) * 2 * spread : 0);
      const reach = stay && i === tries ? 0 : distance;
      const x = Math.max(margin, Math.min(world.worldWidth - margin, cx + Math.cos(angle) * reach));
      const y = Math.max(margin, Math.min(world.worldHeight - margin, cy + Math.sin(angle) * reach));
      const length2 = Math.max(1, (x - cx) ** 2 + (y - cy) ** 2);
      let crowd = 0;
      world.gems.forEach(gem => {
        if (Math.abs(gem.x - cx) > distance + clear || Math.abs(gem.y - cy) > distance + clear) return;
        const along = Math.max(0, Math.min(1, ((gem.x - cx) * (x - cx) + (gem.y - cy) * (y - cy)) / length2));
        if (Math.hypot(gem.x - (cx + (x - cx) * along), gem.y - (cy + (y - cy) * along)) < clear) crowd++;
      });
      // Running from danger, a straighter escape wins ties
      const score = crowd + (stay ? 0 : Math.abs(angle - toward) * 0.3);
      if (score < fewest) { fewest = score; best = { x, y }; }
    }
    return best;
  }

  /** The gem this bot is heading for right now, if any (so other bots can see where the crowd is going) */
  heading(): { x: number; y: number } | null {
    return this.goal?.gemId ? { x: this.goal.x, y: this.goal.y } : null;
  }

  /**
   * Someone worth going after: a creature in sight with gems to rob, better still one small enough
   * to catch, and (for the bolder bots) the leader; richer and closer is better, less so for every
   * other bot already after them, and every bot has tastes of its own, so they don't all pick the same
   * one. Never one big enough to capture the bot. Bolder bots hunt farther. A chase that hasn't closed
   * in HUNT_GIVE_UP_MS is dropped and that creature left alone for SHUN_MS (it was faster).
   */
  private huntTarget(bot: PlayerSchema, world: GameState, now: number, injuredOnly = false, rivalsOnly = false): PlayerSchema | null {
    const cx = bot.x + bot.width / 2;
    const cy = bot.y + bot.height / 2;
    const leader = world.leader();
    const range = BOTS.HUNT_RANGE * (0.6 + this.aggression) * BOTS.SKILLS[this.skill].hunt;
    const grudge = this.grudgeAgainst(now);
    const typical = typicalGems(world);
    if (this.hunt && now - this.hunt.since > BOTS.HUNT_GIVE_UP_MS) {
      this.shunned.set(this.hunt.id, now + BOTS.SHUN_MS);
      this.hunt = null;
    }
    let best: PlayerSchema | null = null;
    let bestAppeal = 0;
    const inView = new Set<string>();
    world.players.forEach((other) => {
      if (!botPreyAvailable(world, bot, other, now)) return;
      if (injuredOnly && !injuryVulnerable(world, other)) return;
      if (rivalsOnly && other.width < bot.width * BOTS.CONTENT_RIVAL_RATIO) return;
      if ((this.shunned.get(other.sessionId) ?? 0) > now) return;
      const distance = Math.hypot(other.x + other.width / 2 - cx, other.y + other.height / 2 - cy) - other.width / 2;
      // One of the arena's leaders (or one it holds a grudge against) is worth a longer trip: the extra reach
      // starts above the typical creature's gems and is full at RICH_PREY_LEAD times them
      const worth = other.sessionId === grudge ? 1 : Math.max(0, Math.min(1, (other.gems - typical) / Math.max(1, typical * (BOTS.RICH_PREY_LEAD - 1))));
      if (distance > range * (1 + BOTS.RICH_PREY_RANGE * worth)) return;
      // A new chance has to stay in view for a moment before the bot reacts to it
      inView.add(other.sessionId);
      // (A bot's first look takes in whatever is already there; only later arrivals need noticing)
      const firstSeen = this.seen.get(other.sessionId) ?? (this.looked ? now : now - this.noticeMs);
      this.seen.set(other.sessionId, firstSeen);
      if (now - firstSeen < this.noticeMs && this.hunt?.id !== other.sessionId) return;
      const edible = other.width * INHALE.EAT_RATIO <= bot.width;
      const reach = INHALE.REACH + bot.width * INHALE.REACH_PER_SIZE;
      const arrivalMs = Math.max(0, distance - reach) / moveSpeed(bot.width) * 1000;
      if (!edible && other.injuredUntil - world.time <= arrivalMs + BOTS.THINK_MS_MAX) return;
      if (!edible && other.gems < 3) return;
      let pursuers = 0;
      world.brains.forEach((brain, id) => {
        if (id !== bot.sessionId && brain.victim === other) pursuers++;
      });
      if (pursuers >= BOTS.MAX_PURSUERS) return;
      // Every bot sees who was just caught, and spreads its attention instead of farming them
      let recentCatches = 0;
      world.brains.forEach(brain => { if (brain.caughtRecently(other.sessionId, now)) recentCatches++; });
      // What it stands to gain (gems to rob, plus a catch's worth as ammunition), how good the opening is
      // (busy or hurt creatures can't slip away as easily), and whether it can close the gap at all:
      // a quicker creature farther than its inhale reach is a chase it will likely lose. Size alone is not appeal.
      const gain = other.gems + (edible ? BOTS.CAPTURE_VALUE : 0);
      const busy = other.inhaling || other.gulping || other.stunned || injuryVulnerable(world, other);
      const quicker = moveSpeed(other.width) > moveSpeed(bot.width);
      const feasible = quicker ? reach / (reach + Math.max(0, distance - reach)) : 1;
      const appeal = (gain * (busy ? 1.5 : 1) * feasible * (other === leader && this.aggression > 0.15 ? 1.2 : 1) * (0.8 + 0.4 * this.liking(other)))
        * (other.sessionId === grudge ? BOTS.GRUDGE_APPEAL : 1)
        / ((distance + 100) * (1 + BOTS.PURSUIT_PENALTY * pursuers) * (1 + BOTS.RECENT_CATCH_PENALTY * recentCatches));
      if (appeal > bestAppeal) {
        bestAppeal = appeal;
        best = other;
      }
    });
    for (const id of this.seen.keys()) if (!inView.has(id)) this.seen.delete(id);
    this.looked = true;
    const pick = best as PlayerSchema | null;
    if (!pick) {
      this.hunt = null;
    } else if (!this.hunt || this.hunt.id !== pick.sessionId) {
      this.hunt = { id: pick.sessionId, since: now };
    }
    return pick;
  }

  /** How much this bot fancies that creature, 0 to 1: fixed for the pair, different for every bot */
  private liking(other: PlayerSchema): number {
    const v = Math.sin((other.playerIndex + 1) * 12.9898 + this.taste * 78.233) * 43758.5453;
    return v - Math.floor(v);
  }

  /** Crowded fights have an end: withdraw toward a less occupied part of the arena. */
  private spreadOut(bot: PlayerSchema, world: GameState, now: number): void {
    if (this.isDisengaging(now) || bot.capturedBy || bot.gulping || bot.flying) return;
    const cx = bot.x + bot.width / 2;
    const cy = bot.y + bot.height / 2;
    const neighbors = [...world.players.values()].filter(other => other !== bot && other.state === PLAYER_STATE.ALIVE && !other.capturedBy && Math.hypot(other.x + other.width / 2 - cx, other.y + other.height / 2 - cy) < (bot.width + other.width) / 2 + BOTS.CROWD_SPACE);
    if (neighbors.length < BOTS.DISPERSE_NEIGHBORS) return;
    let best = { x: cx, y: cy };
    let bestScore = -Infinity;
    for (let attempt = 0; attempt < 16; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const x = Math.max(180, Math.min(world.worldWidth - 180, cx + Math.cos(angle) * 800));
      const y = Math.max(180, Math.min(world.worldHeight - 180, cy + Math.sin(angle) * 800));
      if (!world.isFloorAt(x, y)) continue;
      let score = 0;
      world.players.forEach(other => { if (other !== bot && other.state === PLAYER_STATE.ALIVE) score -= 1 / Math.max(40, Math.hypot(other.x + other.width / 2 - x, other.y + other.height / 2 - y)); });
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
    this.disperseGoal = best;
    this.disperseUntil = now + BOTS.DISPERSE_MS + Math.random() * 2000;
    this.hunt = null;
    this.victim = null;
    this.goal = null;
    bot.stopInhale(now);
    bot.dropLatch();
  }

  /**
   * How much a box would be crowding other creatures (not its quarry): 1 for each one it's touching, fading to
   * nothing at CROWD_SPACE beyond touching, so every hop away from a crowd scores a little better than staying
   */
  private crowding(bot: PlayerSchema, box: Box, world: GameState): number {
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    let crowd = 0;
    world.players.forEach((other) => {
      if (other === bot || other === this.victim || other.state !== PLAYER_STATE.ALIVE) return;
      const touching = (box.width + other.width) / 2;
      const d = Math.hypot(other.x + other.width / 2 - x, other.y + other.height / 2 - y);
      crowd += Math.max(0, 1 - Math.max(0, d - touching) / BOTS.CROWD_SPACE);
    });
    return crowd;
  }
}
