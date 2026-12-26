import type { GameState } from '../schema/GameState.js';
import { PlayerSchema } from '../schema/PlayerSchema.js';
import { GemSchema } from '../schema/GemSchema.js';
import { BlackHoleSchema } from '../schema/BlackHoleSchema.js';
import { CritterSchema } from '../schema/CritterSchema.js';
import { clearCapture, updateInhales, injuryVulnerable } from '../systems/inhale.js';
import { spawnWeapon, updateWeapons, deployWeapon } from '../systems/weapons.js';
import { EXHALE, RELIC } from '../constants/gameConstants.js';
import { PRACTICE_ARENA, PRACTICE_STAGES, nextCoreLesson, COMBAT_LESSON, CRITTER_LESSON, MOVING_SHOT, BLACK_HOLE_LESSON, DEFENSE_LESSON, ASTEROID_LESSON, type PracticeLesson } from './definitions.js';

type FinishCheckpoint = { gems: number; targetGems: number };
type AsteroidCheckpoint = { gems: number; x: number; y: number; facing: number; relicX: number; relicY: number; towMs: number; unclaimedMs: number };

/** Friendly names for the practice cast; the lesson copy uses the same ones. */
const CAST: Record<string, string> = {
  ammo: 'Nibble', attacker: 'Chomper', giant: 'Big Gus',
  'smaller-rival': 'Dizzy', 'crossing-rival': 'Zoomy', 'near-rival': 'Tumble', 'injured-rival': 'Tumble',
  'weapon-target': 'Dizzy', 'asteroid-target': 'Target',
};

/** Private scenarios use ordinary physics. Only server-observed results certify a stage. */
export class PracticeController {
  connected = true;
  private learnerId = '';
  private progress = new Map<PracticeLesson, number>();
  private completed = new Set<PracticeLesson>();
  private readied = new Set<string>();
  private ammoId = '';
  private targetId = '';
  private stageStartedAt = 0;
  private nextPursuitAt = 0;
  private successAt = 0;
  private resetAt = 0;
  private shotStarted = false;
  private puffAt = 0;
  private rearBroken = false;
  private injuryEndsAt = 0;
  private startX = 0;
  private startY = 0;
  private waitForRespawn = false;
  private respawnSeenAt = 0;
  private finishBank: FinishCheckpoint = { gems: 40, targetGems: 26 };
  private critterRest = { x: 0, y: 0 };
  private growGoal = 0;
  private lastActivity = 0;
  private readingAt = 0;
  private unhurriedAt = 0;
  private asteroidCheckpoints = new Map<'tow' | 'strike', AsteroidCheckpoint>();
  constructor(readonly state: GameState) {}
  private get view() { return this.state.practice; }
  private get learner() { return this.state.players.get(this.learnerId); }
  private get acting() { return this.view.phase === 'waiting' || this.view.phase === 'resolving'; }
  private get immediateStep() {
    return (this.view.lesson === 'asteroid' && ['hook', 'tow'].includes(this.view.stage))
      || (this.view.lesson === 'weapon' && ['collect', 'place'].includes(this.view.stage))
      || (this.view.lesson === 'combat' && this.view.stage === 'wound');
  }
  private waitForReading(now: number): void {
    for (const actor of this.state.players.values()) {
      actor.stopInhale(now); actor.steer(0, 0); actor.aimAt(0, 0);
    }
    this.view.phase = 'ready';
    this.readingAt = this.lastActivity = now;
  }
  private preserveReadingTime(now: number): void {
    if (!this.readingAt) return;
    const elapsed = Math.max(0, now - this.readingAt);
    // Private preparation pauses held ammunition, preserving its identity and remaining budget.
    for (const captor of this.state.players.values()) {
      if (captor.gulping && this.state.players.get(captor.gulping)?.capturedBy === captor.sessionId) captor.gulpEndsAt += elapsed;
    }
    if (this.view.lesson === 'asteroid') {
      const relic = this.state.relic;
      if (relic.phase === 'available') relic.expiresAt += elapsed;
      if (relic.phase === 'towed') relic.towEndsAt += elapsed;
    }
    this.readingAt = now;
  }

  attach(id: string, lesson: PracticeLesson, now: number, sequence = false): void {
    this.learnerId = id; this.lastActivity = now;
    if (sequence) this.startSequence(now); else this.select(lesson, false, now);
  }
  startSequence(now: number): void {
    this.progress.clear(); this.completed.clear(); this.readied.clear(); this.asteroidCheckpoints.clear(); this.view.completed = '';
    this.select('basics', true, now, true);
  }
  activity(now: number): void { this.lastActivity = now; }
  select(lesson: PracticeLesson, replay = false, now = this.state.now, sequence = false, carryAmmo = false): void {
    this.view.sequence = sequence;
    // Room for the real seven-second escape, and for both subjects on narrow portrait screens.
    this.state.worldWidth = lesson === 'asteroid' ? ASTEROID_LESSON.width : lesson === 'defense' ? DEFENSE_LESSON.width : PRACTICE_ARENA.width;
    this.state.worldHeight = lesson === 'asteroid' ? ASTEROID_LESSON.height : lesson === 'defense' ? DEFENSE_LESSON.height : PRACTICE_ARENA.height;
    if (replay || this.completed.has(lesson)) {
      this.progress.set(lesson, 0); this.completed.delete(lesson);
      if (lesson === 'asteroid') this.asteroidCheckpoints.clear();
      for (const key of [...this.readied]) if (key.startsWith(lesson + '/')) this.readied.delete(key);
    }
    this.view.completed = [...this.completed].join(',');
    const carryTarget = carryAmmo && lesson === 'combat' && this.view.lesson === 'basics' && this.state.players.get(this.targetId)?.state === 'alive';
    this.clearScene(now, carryAmmo, carryTarget);
    this.view.lesson = lesson; this.view.total = PRACTICE_STAGES[lesson].length;
    this.view.passed = this.progress.get(lesson) ?? 0; this.view.failures = 0; this.view.feedback = '';
    // The first step is safe and needs one tap, so play starts at once; only threats and shots wait for Ready.
    this.setup(now, carryAmmo);
  }
  skip(attempt: number, now: number): void {
    if (attempt !== this.view.attempt) return;
    this.clearScene(now); this.view.phase = 'choosing'; this.view.attempt++;
    this.view.targetId = ''; this.view.objectiveKind = ''; this.lastActivity = now;
    if (this.view.sequence) {
      const next = nextCoreLesson(this.view.lesson);
      if (next) this.select(next, true, now, true); else this.view.phase = 'finished';
    }
  }
  skipMovingShot(attempt: number, now: number): void {
    const v = this.view;
    if (attempt !== v.attempt || v.lesson !== 'combat' || v.stage !== 'lead' || !this.acting) return;
    // Optional practice advances the checkpoint without awarding a hit or skipping the lesson.
    this.progress.set('combat', v.passed + 1);
    this.advanceSuccess(now);
  }
  ready(attempt: number, now: number): void {
    if (attempt !== this.view.attempt || this.view.phase !== 'ready') return;
    this.preserveReadingTime(now); this.readingAt = 0;
    this.readied.add(this.view.lesson + '/' + this.view.stage);
    this.view.phase = 'waiting'; this.stageStartedAt = this.lastActivity = now;
    this.nextPursuitAt = 0;
    if (this.view.stage === 'injured-escape' && this.learner) {
      this.learner.injure(this.state.time); this.injuryEndsAt = this.learner.injuredUntil; this.view.cue = 'injured';
    }
  }
  retry(attempt: number, now: number): void {
    if (attempt === this.view.attempt && this.acting) this.fail(now, 'This attempt is ready to try again.');
  }
  private clearScene(now: number, keepAmmo = false, keepTarget = false): void {
    this.readingAt = 0;
    this.state.gustWaves.clear();
    this.state.relic.phase = 'disabled'; this.state.relic.carrierId = '';
    this.state.relic.availableAt = this.state.relic.expiresAt = this.state.relic.towEndsAt = this.state.relic.pausedUnclaimedMs = 0;
    this.state.relic.towTimeRemaining.clear();
    this.state.relicComet.phase = 'idle'; this.state.relicComet.ownerId = '';
    if (this.learner) this.learner.relicCometReady = false;
    for (const p of [...this.state.players.values()]) {
      if (p.sessionId === this.learnerId || (keepAmmo && p.sessionId === this.ammoId) || (keepTarget && p.sessionId === this.targetId)) continue;
      clearCapture(this.state, p.sessionId, now); this.state.clearTheftFor(p.sessionId); this.state.players.delete(p.sessionId);
    }
    this.state.gems.clear(); this.state.fieldGems = 0;
    this.state.critters.clear(); if (this.learner?.mouth) this.learner.mouth = '';
    if (!keepAmmo && this.learner) clearCapture(this.state, this.learnerId, now);
    this.state.blackHoles.clear(); this.state.weaponsOn = false;
    const w = this.state.pinwheel; w.phase = 'waiting'; w.at = 2_147_483_647;
    w.parts.clear(); w.bolts.clear(); w.owner = ''; w.progress = 0;
  }
  private resetLearner(gems: number, now: number): PlayerSchema {
    const p = this.learner;
    if (!p) throw new Error('Practice setup requires its authorized learner');
    p.land(); p.spawnAt(0, 0, now); p.resetGems(gems, this.state.worldWidth, this.state.worldHeight);
    p.placeAt(PRACTICE_ARENA.x - p.width / 2, PRACTICE_ARENA.y - p.height / 2);
    p.dropProtection(); p.facing = 0; p.spin = 0; p.stamina = 1; p.staminaAt = now;
    p.exhaleReadyAt = p.puffReadyAt = p.inhaleBlockedUntil = 0;
    p.stopInhale(now); p.steer(0, 0); p.aimAt(0, 0);
    return p;
  }
  private npc(role: string, gems: number, x: number, y: number): PlayerSchema {
    const id = `practice-${this.view.lesson}-${role}-${this.view.attempt}`;
    const p = new PlayerSchema(id, this.state.nextPlayerIndex++);
    p.name = CAST[role] ?? 'Rival';
    p.isBot = true; p.resetGems(gems, this.state.worldWidth, this.state.worldHeight);
    p.placeAt(x - p.width / 2, y - p.height / 2); p.dropProtection();
    this.state.players.set(id, p); return p;
  }
  /** Which way (+1 right, -1 left) has room for the rest of the scene, wherever the learner has wandered. */
  private openSide(p: PlayerSchema): 1 | -1 {
    return p.x + p.width / 2 > this.state.worldWidth - 520 ? -1 : 1;
  }
  /** The way the learner faces, or toward the middle when a wall is close that way. */
  private clearHeading(p: PlayerSchema): number {
    const x = p.x + p.width / 2, y = p.y + p.height / 2, { worldWidth: w, worldHeight: h } = this.state;
    const tx = x + Math.cos(p.facing) * 420, ty = y + Math.sin(p.facing) * 420;
    if (tx > 120 && tx < w - 120 && ty > 120 && ty < h - 120) return p.facing;
    const middle = Math.atan2(h / 2 - y, w / 2 - x);
    p.facing = middle; return middle;
  }
  /** Beside the learner and away from the giant, so catching and firing are two clear moves. */
  private offerCritter(critter: CritterSchema, p: PlayerSchema): void {
    const giant = this.state.players.get(this.targetId), x = p.x + p.width / 2;
    const side = giant && giant.x + giant.width / 2 < x ? 1 : -1;
    critter.place(x + side * (p.width / 2 + CRITTER_LESSON.critterGap), p.y + p.height / 2);
    this.critterRest = { x: critter.x, y: critter.y };
    this.objective('critter', '', critter.x, critter.y, this.targetId);
  }
  private giant(p: PlayerSchema): void {
    const giant = this.npc('giant', CRITTER_LESSON.giantGems, p.x + p.width / 2 + this.openSide(p) * CRITTER_LESSON.giantX, p.y + p.height / 2);
    giant.facing = this.openSide(p) > 0 ? Math.PI : 0;
    this.targetId = giant.sessionId; this.objective('player', this.targetId);
  }
  private gemTrail(p: PlayerSchema): void {
    for (let i = 0; i < 4; i++) {
      const gem = new GemSchema(p.x + p.width / 2 + this.openSide(p) * (100 + i * 28), p.y + p.height / 2); gem.value = 10;
      this.state.gems.set(`practice-gem-${this.view.attempt}-${i}`, gem);
    }
    this.state.fieldGems = 4;
  }
  private critter(x: number, y: number): CritterSchema {
    const critter = new CritterSchema(x, y, CRITTER_LESSON.critterKind);
    critter.facing = 0; this.state.critters.push(critter); return critter;
  }
  private objective(kind: string, id = '', x = 0, y = 0, framingId = id): void {
    this.view.objectiveKind = kind; this.view.targetId = id; this.view.framingTargetId = framingId; this.view.objectiveX = x; this.view.objectiveY = y;
  }
  private preload(p: PlayerSchema, gems: number, now: number): void {
    const ammo = this.npc('ammo', gems, p.x + p.width * .8 + 1, p.y + p.height / 2);
    this.ammoId = ammo.sessionId;
    p.startInhale(now); updateInhales(this.state, now, .001);
    if (p.gulping !== ammo.sessionId) throw new Error('Practice captive setup must satisfy ordinary capture rules');
    p.stopInhale(now); p.captureNeedsRelease = false;
  }
  private setup(now: number, carry = false): void {
    const lesson = this.view.lesson as PracticeLesson, stage = PRACTICE_STAGES[lesson][this.view.passed];
    if (!stage || !this.learner) return;
    this.view.phase = 'setup'; this.view.attempt++; this.view.stage = stage; this.view.cue = '';
    this.stageStartedAt = now; this.successAt = this.resetAt = this.puffAt = 0;
    this.nextPursuitAt = 0;
    this.shotStarted = this.rearBroken = this.waitForRespawn = false; this.respawnSeenAt = 0;
    this.readingAt = 0;
    const fresh = !carry || lesson === 'defense' || (lesson === 'combat' && (stage === 'lead' || stage === 'wound'));
    if (fresh) { this.view.resetSerial++; this.clearScene(now); }
    let p = this.learner;
    if (lesson === 'basics') {
      if (stage === 'bonk') {
        p = this.resetLearner(40, now);
        this.critter(0, 0).hold(this.learnerId); p.mouth = 'critter';
        this.giant(p);
      } else if (stage === 'grow') {
        // The gems just knocked loose are the ones to grab. A fresh start lays out a trail instead.
        if (!carry) p = this.resetLearner(40, now);
        this.growGoal = p.gems + CRITTER_LESSON.growBy;
        if (!this.state.gems.size) this.gemTrail(p);
        this.objective('gem', '', p.x + p.width / 2, p.y + p.height / 2);
      } else if (stage === 'snatch') {
        const giant = this.state.players.get(this.targetId);
        if (!carry || giant?.state !== 'alive') { this.clearScene(now); if (!carry) p = this.resetLearner(40, now); this.giant(p); }
        this.state.gems.clear(); this.state.critters.clear(); p.stopInhale(now); this.view.resetSerial++;
        // Beside the learner and away from the giant, so catching and firing are two clear moves.
        this.offerCritter(this.critter(0, 0), p);
      } else {
        if (carry) this.clearScene(now);
        if (!carry) p = this.resetLearner(40, now);
        else { p.stopInhale(now); p.steer(0, 0); p.aimAt(0, 0); }
        this.view.resetSerial++;
        // Straight ahead, so holding inhale is the whole lesson.
        const ahead = this.clearHeading(p), cx = p.x + p.width / 2, cy = p.y + p.height / 2, gap = p.width / 2 + 78;
        const ammo = this.npc('ammo', 12, cx + Math.cos(ahead) * gap, cy + Math.sin(ahead) * gap);
        this.ammoId = ammo.sessionId;
        if (this.view.sequence) {
          const angle = ahead + Math.atan2(COMBAT_LESSON.targetY, COMBAT_LESSON.targetX), far = Math.hypot(COMBAT_LESSON.targetX, COMBAT_LESSON.targetY);
          this.targetId = this.npc('smaller-rival', 20, cx + Math.cos(angle) * far, cy + Math.sin(angle) * far).sessionId;
        }
        this.objective('player', this.ammoId, 0, 0, this.view.sequence ? this.targetId : this.ammoId);
      }
    } else if (lesson === 'combat') {
      if (stage === 'shatter') {
        if (!carry || !p.gulping) { p = this.resetLearner(40, now); this.preload(p, 12, now); }
        if (!carry || !this.state.players.has(this.targetId)) {
          const target = this.npc('smaller-rival', 20, p.x + p.width / 2 + COMBAT_LESSON.targetX, p.y + p.height / 2 + COMBAT_LESSON.targetY);
          this.targetId = target.sessionId;
        }
        this.objective('player', this.targetId);
        if (!this.readied.has('combat/shatter')) { this.waitForReading(now); return; }
      } else if (stage === 'lead') {
        p = this.resetLearner(40, now); this.preload(p, 12, now);
        const x = PRACTICE_ARENA.x, y = PRACTICE_ARENA.y - MOVING_SHOT.distance;
        const target = this.npc('crossing-rival', 20, x - MOVING_SHOT.halfSpan, y);
        this.targetId = target.sessionId;
        this.objective('player', this.targetId, x, y);
        // Begin looking up the lane. There is no correction or tracking once play begins.
        p.facing = -Math.PI / 2; p.aimAt(0, -1);
        this.view.feedback = '';
      } else if (stage === 'wound') {
        p = this.resetLearner(40, now); this.preload(p, 12, now);
        const target = this.npc('near-rival', 75, p.x + p.width / 2 + 230, p.y + p.height / 2);
        this.targetId = target.sessionId; this.objective('player', this.targetId);
      } else {
        if (!carry) {
          p = this.resetLearner(this.finishBank.gems, now);
          const target = this.npc('injured-rival', this.finishBank.targetGems, p.x + p.width / 2 + 200, p.y + p.height / 2);
          target.injure(this.state.time); this.targetId = target.sessionId;
        }
        this.objective('player', this.targetId);
      }
    } else if (lesson === 'blackhole') {
      if (stage === 'capture') {
        p = this.resetLearner(250, now);
        const ammo = this.npc('ammo', 100, p.x + p.width + 65, p.y + p.height / 2);
        this.ammoId = ammo.sessionId; this.objective('player', this.ammoId);
      } else {
        if (!carry || !p.gulping) { p = this.resetLearner(250, now); this.preload(p, 100, now); }
        this.state.blackHoles.push(new BlackHoleSchema(BLACK_HOLE_LESSON.x, BLACK_HOLE_LESSON.y, 64, 0));
        this.objective('hole', '', BLACK_HOLE_LESSON.x, BLACK_HOLE_LESSON.y);
      }
    } else if (lesson === 'asteroid') {
      const relic = this.state.relic, checkpoint = stage === 'hook' ? undefined : this.asteroidCheckpoints.get(stage as 'tow' | 'strike');
      if (stage !== 'hook' && !checkpoint) throw new Error('Asteroid practice requires an earned haul checkpoint');
      if (!carry) {
        p = this.resetLearner(checkpoint?.gems ?? ASTEROID_LESSON.gems, now);
        p.placeAt(checkpoint?.x ?? ASTEROID_LESSON.x - p.width / 2, checkpoint?.y ?? ASTEROID_LESSON.y - p.height / 2);
        p.facing = checkpoint?.facing ?? 0;
        relic.relayX = ASTEROID_LESSON.relayX; relic.relayY = ASTEROID_LESSON.relayY;
        relic.x = relic.routeX = checkpoint?.relicX ?? ASTEROID_LESSON.relicX;
        relic.y = relic.routeY = checkpoint?.relicY ?? ASTEROID_LESSON.relicY;
        if (stage === 'hook') { relic.phase = 'available'; relic.expiresAt = this.state.time + RELIC.UNCLAIMED_MS; }
        else if (stage === 'tow' && checkpoint) {
          relic.phase = 'towed'; relic.carrierId = this.learnerId;
          relic.towEndsAt = this.state.time + checkpoint.towMs; relic.pausedUnclaimedMs = checkpoint.unclaimedMs;
        } else p.relicCometReady = true; // A retry restores only the charge already earned by actual delivery.
      }
      this.targetId = '';
      if (stage === 'hook') this.objective('relic', '', relic.x, relic.y);
      else if (stage === 'tow') this.objective('relay', '', relic.relayX, relic.relayY);
      else {
        relic.phase = 'waiting'; relic.availableAt = 2_147_483_647;
        // Close enough that the impact is always on screen; your own asteroid can't hurt you.
        const target = this.npc('asteroid-target', ASTEROID_LESSON.targetGems, 0, 0), x = p.x + p.width / 2, y = p.y + p.height / 2;
        const gap = (p.width + target.width) / 2 + ASTEROID_LESSON.targetGap, up = y > this.state.worldHeight / 2 ? -1 : 1;
        target.placeAt(x - target.width / 2, y + up * gap - target.height / 2); target.facing = Math.PI / 2;
        target.name = 'Asteroid target'; this.targetId = target.sessionId; this.objective('player', this.targetId);
      }
      if (!this.readied.has('asteroid/' + stage)) { this.waitForReading(now); return; }
    } else if (lesson === 'weapon') {
      if (stage === 'collect' || !carry) {
        p = this.resetLearner(40, now); this.state.weaponsOn = true;
        spawnWeapon(this.state, PRACTICE_ARENA.x + 140, PRACTICE_ARENA.y, 'pulsar');
        let i = 0;
        for (const part of this.state.pinwheel.parts) { part.x = PRACTICE_ARENA.x + 110 + i * 48; part.y = PRACTICE_ARENA.y + (i - 1) * 86; i++; }
        if (stage !== 'collect') {
          for (const part of this.state.pinwheel.parts) { part.x = p.x + p.width / 2; part.y = p.y + p.height / 2; }
          updateWeapons(this.state, .001, now);
        }
      }
      this.state.weaponsOn = true;
      if (stage === 'effect') {
        const w = this.state.pinwheel; if (!carry) deployWeapon(this.state, p);
        const target = this.npc('weapon-target', 60, w.x + Math.cos(w.angle) * 180, w.y + Math.sin(w.angle) * 180);
        this.targetId = target.sessionId; this.objective('player', this.targetId);
      } else {
        const part = this.state.pinwheel.parts.find(part => part.kind === 0);
        this.objective(stage === 'collect' ? 'parts' : 'placement', '', part?.x ?? 0, part?.y ?? 0);
      }
    } else {
      p = this.resetLearner(100, now);
      // Leave room above and below for portrait framing, including expanded injury help.
      p.placeAt(DEFENSE_LESSON.learnerX - p.width / 2, this.state.worldHeight / 2 - p.height / 2);
      const attacker = this.npc('attacker', stage === 'rear-cover' ? 100 : 180, p.x + p.width / 2 - (stage === 'rear-cover' ? 185 : DEFENSE_LESSON.injuredGap), p.y + p.height / 2);
      attacker.facing = 0; this.targetId = attacker.sessionId;
      this.objective('player', this.targetId);
      this.startX = p.x + p.width / 2; this.startY = p.y + p.height / 2;
      this.view.cue = 'warning';
      if (!this.readied.has(lesson + '/' + stage)) { this.waitForReading(now); return; }
      if (stage === 'injured-escape') { p.injure(this.state.time); this.injuryEndsAt = p.injuredUntil; this.view.cue = 'injured'; }
    }
    this.view.phase = 'waiting'; this.lastActivity = now;
  }
  private rememberFinish(): void {
    const p = this.learner, target = this.state.players.get(this.targetId);
    if (p && target) this.finishBank = { gems: p.gems, targetGems: target.gems };
  }
  private rememberAsteroid(stage: 'tow' | 'strike'): void {
    const p = this.learner, relic = this.state.relic;
    if (!p) throw new Error('An earned asteroid checkpoint requires its learner');
    this.asteroidCheckpoints.set(stage, { gems: p.gems, x: p.x, y: p.y, facing: p.facing,
      relicX: relic.x, relicY: relic.y, towMs: Math.max(0, relic.towEndsAt - this.state.time), unclaimedMs: relic.pausedUnclaimedMs });
  }
  private success(now: number, feedback = 'That worked.'): void {
    if (!this.acting) return;
    this.view.phase = 'success'; this.view.feedback = feedback; this.successAt = now; this.lastActivity = now;
    if (this.learner?.gulping) this.readingAt = now;
    this.progress.set(this.view.lesson as PracticeLesson, this.view.passed + 1);
  }
  private fail(now: number, feedback: string): void {
    if (!this.acting) return;
    this.view.phase = 'reset'; this.view.failures++; this.view.feedback = feedback; this.resetAt = now;
    const p = this.learner, attacker = this.state.players.get(this.targetId);
    p?.stopInhale(now); p?.steer(0, 0);
    attacker?.stopInhale(now); attacker?.steer(0, 0);
    this.waitForRespawn = p?.state !== 'alive'; this.respawnSeenAt = 0; this.lastActivity = now;
  }
  private advanceSuccess(now: number): void {
    const lesson = this.view.lesson as PracticeLesson, stage = this.view.stage, next = this.progress.get(lesson) ?? 0;
    if (next >= PRACTICE_STAGES[lesson].length) {
      this.completed.add(lesson); this.view.completed = [...this.completed].join(','); this.view.phase = 'complete';
      if (!(lesson === 'basics' && this.view.sequence && this.learner?.gulping)) { this.clearScene(now); this.objective(''); }
      this.lastActivity = now; return;
    }
    this.view.passed = next; this.view.failures = 0; this.view.feedback = '';
    if (lesson === 'combat' && stage === 'wound') this.rememberFinish();
    this.setup(now, true);
  }
  observe(type: string, data: Record<string, unknown>, now: number, attempt = this.view.attempt): void {
    if (attempt !== this.view.attempt || !this.acting) return;
    const own = data.byId === this.learnerId, lesson = this.view.lesson, stage = this.view.stage;
    if ((lesson === 'basics' || lesson === 'blackhole') && stage === 'capture' && type === 'capture' && own && data.targetId === this.ammoId) this.success(now, 'Gulp! Full cheeks mean you’re loaded.');
    if (lesson === 'basics' && (stage === 'bonk' || stage === 'snatch') && type === 'critterHit' && data.id === this.learnerId && data.targetId === this.targetId && Number(data.gems) > 0) {
      this.success(now, stage === 'bonk' ? `Bonk! You knocked ${Number(data.gems)} gems out of a giant.` : 'Bonk! Any critter is ammo.');
    }
    if (type === 'exhale' && data.id === this.learnerId && (stage === 'capture' || stage === 'snatch')) this.view.feedback = 'That was a puff. Press and hold to inhale.';
    if ((lesson === 'combat' || lesson === 'blackhole') && type === 'launch' && own && data.id === this.ammoId) this.shotStarted = true;
    if (lesson === 'combat') {
      if (stage === 'shatter' && type === 'combatReward' && own && data.targetId === this.targetId && data.how === 'cannon') this.success(now, 'Kapow! A smaller rival shatters in one hit.');
      if (stage === 'lead' && type === 'impact' && own && data.projectileId === this.ammoId && data.targetId === this.targetId) {
        this.success(now, 'Nice shot! You aimed just ahead of it.');
      }
      if (stage === 'wound' && type === 'impact' && own && data.projectileId === this.ammoId && data.targetId === this.targetId && Number(data.gems) > 0) {
        if (data.out === true) this.fail(now, 'That one was too strong. Here’s a fresh shot.');
        else { this.rememberFinish(); this.success(now, 'Cracked! Now it’s catchable.'); }
      }
      if (stage === 'finish' && type === 'combatReward' && own && data.targetId === this.targetId && data.how === 'mouth') {
        this.success(now, 'Gulp! All its gems are yours.');
      }
    } else if (lesson === 'blackhole' && stage === 'shoot' && type === 'combatReward' && own && data.targetId === this.ammoId && data.how === 'blackhole') {
      this.success(now, 'Swish! Watch the gems return to you.');
    } else if (lesson === 'asteroid' && stage === 'strike' && type === 'credit' && own && data.targetId === this.targetId && data.how === 'relicComet' && Number(data.gems) > 0) {
      this.success(now, 'Boom! Direct hit.');
    } else if (lesson === 'weapon') {
      if (stage === 'collect' && type === 'weaponAssembled' && own && this.state.pinwheel.owner === this.learnerId && this.state.pinwheel.phase === 'carried') this.success(now, 'Built it! Now set it down.');
      if (stage === 'place' && type === 'weaponPlaced' && own && this.state.pinwheel.owner === this.learnerId && this.state.pinwheel.phase === 'charging') this.success(now, 'Placed! It fires all by itself.');
      if (stage === 'effect' && type === 'credit' && own && data.targetId === this.targetId && data.how === 'pulsar' && Number(data.gems) > 0) this.success(now, 'Zap! Your weapon hit Dizzy for you.');
    } else if (lesson === 'defense' && stage === 'rear-cover') {
      if (type === 'exhale' && data.id === this.learnerId) { this.puffAt = now; this.view.phase = 'resolving'; this.view.cue = 'wrapping'; this.view.feedback = ''; }
      const wave = this.state.gustWaves.get(this.learnerId);
      if (type === 'gustHit' && data.rear === true && data.id === this.learnerId && data.targetId === this.targetId && wave) {
        this.rearBroken = true; this.view.cue = 'move-clear'; this.view.feedback = '';
      }
    }
  }
  beforeTick(now: number): void {
    if (this.connected && (this.view.phase === 'ready' || this.readingAt > 0 && !!this.learner?.gulping && ['success', 'complete'].includes(this.view.phase))) {
      this.preserveReadingTime(now);
    }
    if (!this.connected || !this.learner || !this.acting) { this.unhurriedAt = 0; return; }
    this.takeYourTime(now);
    if (this.view.lesson === 'combat' && this.view.stage === 'lead') {
      const rival = this.state.players.get(this.targetId);
      if (!rival || rival.state !== 'alive') return;
      const offset = rival.x + rival.width / 2 - this.view.objectiveX;
      const direction = Math.abs(offset) >= MOVING_SHOT.halfSpan ? -Math.sign(offset) : Math.sign(rival.steering().x) || 1;
      rival.steer(direction * (this.view.failures >= 2 ? MOVING_SHOT.retryPace : MOVING_SHOT.pace), 0);
      return;
    }
    if (this.view.lesson === 'basics' && this.view.stage === 'snatch') {
      const critter = this.state.critters[0];
      if (critter) this.critterRest = { x: critter.x, y: critter.y };
      return;
    }
    if (this.view.lesson !== 'defense') return;
    const attacker = this.state.players.get(this.targetId), p = this.learner;
    if (!attacker || attacker.state !== 'alive') return;
    if (now < this.nextPursuitAt) return;
    this.nextPursuitAt = now + DEFENSE_LESSON.pursuitMs;
    const dx = p.x + p.width / 2 - attacker.x - attacker.width / 2, dy = p.y + p.height / 2 - attacker.y - attacker.height / 2;
    const d = Math.hypot(dx, dy);
    attacker.aimAt(dx, dy);
    attacker.steer(d > p.width + 50 ? dx / Math.max(1, d) : 0, d > p.width + 50 ? dy / Math.max(1, d) : 0);
    if (now - this.stageStartedAt >= 800 && !this.rearBroken && !attacker.inhaling) {
      attacker.startInhale(now);
      if (this.view.cue === 'warning') this.view.cue = 'attacking';
    }
  }
  afterTick(now: number): void {
    if (!this.connected || !this.learner) return;
    const p = this.learner, lesson = this.view.lesson as PracticeLesson, stage = this.view.stage;
    if (this.view.phase === 'complete' && this.view.sequence && now - this.lastActivity >= 1400) {
      const next = nextCoreLesson(lesson);
      if (next) this.select(next, true, now, true, lesson === 'basics' && !!p.gulping);
      return;
    }
    if (this.view.phase === 'success' && lesson === 'combat' && ['shatter', 'lead', 'wound'].includes(stage)) {
      const spent = this.state.players.get(this.ammoId);
      if (spent && !spent.capturedBy) { clearCapture(this.state, spent.sessionId, now); this.state.players.delete(spent.sessionId); }
    }
    if (this.view.phase === 'reset') {
      if (this.waitForRespawn) {
        if (p.state !== 'alive') return;
        if (!this.respawnSeenAt) { this.respawnSeenAt = now; this.view.feedback = 'Back in clear space. This step will try again.'; }
        if (now - this.respawnSeenAt < 650) return;
      }
      if (now - this.resetAt >= 100) this.setup(now);
      return;
    }
    if (this.view.phase === 'success') {
      // Wounding and finishing are one continuous action; a pause would waste the real injury window.
      const delay = stage === 'bonk' || stage === 'snatch' ? CRITTER_LESSON.rewardMs : lesson === 'blackhole' && stage === 'shoot' ? BLACK_HOLE_LESSON.rewardMs : stage === 'shatter' || stage === 'lead' ? 1200 : this.immediateStep ? 0 : 650;
      if (now - this.successAt < delay) return;
      this.advanceSuccess(now); return;
    }
    if (!this.acting) return;
    this.coachInhale(p);
    if (p.state !== 'alive') { this.fail(now, 'Caught! You’ll respawn in clear space and try again.'); return; }
    const woundedEscape = lesson === 'defense' && stage === 'injured-escape';
    if (!woundedEscape && injuryVulnerable(this.state, p)) { this.fail(now, 'Ouch! Let’s try that step again.'); return; }
    const target = this.state.players.get(this.targetId), ammo = this.state.players.get(this.ammoId);
    if (lesson === 'asteroid') {
      const relic = this.state.relic, comet = this.state.relicComet;
      if (stage === 'hook') {
        this.objective('relic', '', relic.x, relic.y);
        if (relic.phase === 'towed' && relic.carrierId === this.learnerId) {
          this.rememberAsteroid('tow'); this.success(now, 'Hooked! Drag it to the relay ring.');
        } else if (relic.phase !== 'available') this.fail(now, 'The relic faded away. Here’s another.');
      } else if (stage === 'tow') {
        if (p.relicCometReady && relic.phase === 'waiting' && !relic.carrierId) {
          this.rememberAsteroid('strike'); this.success(now, 'Delivered! Your asteroid is ready.');
        } else if (relic.phase !== 'towed' || relic.carrierId !== this.learnerId) this.fail(now, 'You lost the relic. It’s hooked again for you.');
      } else {
        if (comet.ownerId === this.learnerId && comet.phase !== 'idle') this.view.cue = 'inbound';
        if (p.gulping) this.fail(now, 'Use Aim asteroid for this one, not inhale.');
        else if (!p.relicCometReady && comet.phase === 'idle') this.fail(now, 'It missed. Here’s another: aim at TARGET on the map.');
      }
    } else if (lesson === 'basics' && stage === 'grow') {
      if (p.gems >= this.growGoal) { this.success(now, 'Yum! Gems make you bigger.'); return; }
      if (!this.state.gems.size) this.gemTrail(p);
      let nearest = Infinity;
      for (const gem of this.state.gems.values()) {
        const d = Math.hypot(gem.x - p.x - p.width / 2, gem.y - p.y - p.height / 2);
        if (d < nearest) { nearest = d; this.objective('gem', '', gem.x, gem.y, this.targetId); }
      }
    } else if (stage === 'bonk') {
      const critter = this.state.critters[0];
      if (!critter || (!critter.heldBy && !critter.flying)) this.fail(now, 'Missed! Here’s another critter.');
      else if (critter.heldBy && now - this.stageStartedAt > CRITTER_LESSON.nudgeMs) this.view.feedback = 'One quick tap does it. No need to hold.';
    } else if (stage === 'snatch') {
      const critter = this.state.critters[0];
      if (!critter) this.fail(now, 'The critter hopped off. Here’s another.');
      else if (p.mouth === 'critter' || critter.flying) { this.view.cue = 'loaded'; this.view.feedback = ''; this.objective('player', this.targetId); }
      else {
        // It only scurries from a real inhale, so there is time to read; a miss brings it back within reach.
        if (this.view.cue === 'loaded') { this.view.feedback = 'Missed! Catch it and try again.'; this.offerCritter(critter, p); }
        this.view.cue = '';
        if (!p.inhaling) critter.place(this.critterRest.x, this.critterRest.y);
        this.objective('critter', '', critter.x, critter.y, this.targetId);
      }
    } else if (stage === 'capture') {
      if (!ammo || ammo.state !== 'alive') this.fail(now, 'Nibble got away. Here comes another.');
    } else if (stage === 'shoot' || (lesson === 'combat' && ['shatter', 'lead', 'wound'].includes(stage))) {
      if (!ammo || ammo.state !== 'alive' || (!ammo.capturedBy && !ammo.flying) || (this.shotStarted && !ammo.flying)) this.fail(now, 'Missed! Your shot is restored.');
    } else if (lesson === 'combat') {
      if (!target || target.state !== 'alive') { this.fail(now, 'So close! Move right up to it while you inhale.'); return; }
      if (!injuryVulnerable(this.state, target)) { this.fail(now, 'Its shell healed. Here’s another cracked one.'); return; }
      const distance = Math.hypot(target.x + target.width / 2 - p.x - p.width / 2, target.y + target.height / 2 - p.y - p.height / 2);
      this.view.cue = now < target.suctionSafeUntil ? 'recovering' : distance > COMBAT_LESSON.closeEnough ? 'far' : 'close';
    } else if (lesson === 'weapon') {
      const w = this.state.pinwheel;
      if (stage === 'collect') { const part = w.parts.find(part => part.carriedBy !== this.learnerId); if (part) this.objective('parts', '', part.x, part.y); }
      else if (stage === 'place' && w.phase === 'charging' && w.owner === this.learnerId) this.success(now, 'Placed! It fires all by itself.');
      else if ((stage === 'place' && w.phase !== 'carried') || (stage === 'effect' && (!target || w.phase === 'waiting'))) this.fail(now, 'Here’s your weapon back. Try again.');
    } else if (lesson === 'defense') {
      const moved = Math.hypot(p.x + p.width / 2 - this.startX, p.y + p.height / 2 - this.startY);
      if (stage === 'rear-cover') {
        if (p.inhaling && !this.puffAt) this.view.feedback = 'That was an inhale. Release, then tap briefly.';
        if (this.rearBroken && moved >= 145 && target) this.success(now, 'Whoosh! You got away.');
        else if (this.puffAt && now - this.puffAt > EXHALE.WAVE_WRAP_MS + EXHALE.WAVE_PUSH_MS + 500 && !this.rearBroken) this.fail(now, 'The puff missed. Run away from Chomper, then tap.');
        else if (now - this.stageStartedAt > 9000) this.fail(now, 'Give it a quick tap, then keep running.');
      } else if (this.state.time >= this.injuryEndsAt && !injuryVulnerable(this.state, p) && moved >= 180) this.success(now, 'All healed! You can inhale again.');
    }
    if (this.view.phase === 'success' && this.immediateStep) this.advanceSuccess(now);
  }
  /** A lesson never runs out while someone is still working out what to press: loaded shots and the relic wait. */
  private takeYourTime(now: number): void {
    const elapsed = this.unhurriedAt ? Math.max(0, now - this.unhurriedAt) : 0, p = this.learner, relic = this.state.relic;
    this.unhurriedAt = now;
    // The countdown still runs, as it does in the arena, but it refills instead of spitting the shot out.
    const held = p?.gulping && !this.shotStarted ? this.state.players.get(p.gulping) : undefined;
    if (p && held && p.gulpEndsAt - this.state.time < 1200) p.gulpEndsAt = this.state.time + held.captureHoldMs;
    if (this.view.lesson !== 'asteroid') return;
    if (relic.phase === 'available') relic.expiresAt += elapsed;
    else if (relic.phase === 'towed') relic.towEndsAt += elapsed;
  }
  /** Inhaling at empty space looks broken to a newcomer, so say which way to turn. */
  private coachInhale(p: PlayerSchema): void {
    const v = this.view;
    if (!p.inhaling || p.gulping || p.mouth || !['capture', 'snatch'].includes(v.stage)) return;
    const target = v.stage === 'capture' ? this.state.players.get(this.ammoId) : this.state.critters[0];
    if (!target) return;
    const half = target instanceof PlayerSchema ? target.width / 2 : 0;
    const angle = Math.atan2(target.y + half - p.y - p.height / 2, target.x + half - p.x - p.width / 2);
    const off = Math.abs(Math.atan2(Math.sin(angle - p.facing), Math.cos(angle - p.facing)));
    v.feedback = off > .7 ? 'Turn to face it, then keep holding.' : '';
  }
  shouldClose(now: number): boolean {
    return now - this.lastActivity > (['complete', 'choosing', 'finished'].includes(this.view.phase) ? PRACTICE_ARENA.finishedMs : PRACTICE_ARENA.idleMs);
  }
}
