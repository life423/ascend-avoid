import { WORLD, GEMS } from './world.js';

export const PINWHEEL = {
  ENABLED: true,
  CLAIM_MS: 18000,
  FIRST_MS: 5000,
  RESPAWN_MS: 20000,
  PARTS_MS: 120000,
  SNAP: 72,
  PART_RADIUS: 22,
  PART_THEFT_MS: 650,
  PULL_SPEED: 260,
  GUST_SPEED: 600,
  CHARGE_MS: 1200,
  ACTIVE_MS: 8000,
  SHOT_MS: 320,
  SPIN: Math.PI * 0.65,
  BOLT_SPEED: 420,
  BOLT_RANGE: 650,
  BOLT_RADIUS: 8,
  HIT_PUSH: 65,
  HIT_SHARE: 0.45,
  HIT_PER_ROOT: 2.4,
  HIT_MIN_GEMS: 12,
  KO_GEMS: 8,
  HIT_IMMUNE_MS: 500,
} as const;

/** Four forward crescents: recover/rotate, lock/charge, release. No stun or steering lock. */
export const SHOCKWAVE = {
  CHARGE_MS: 1200,
  ACTIVE_MS: 9900,
  BEAT_MS: 2600,
  WINDUP_MS: 1000,
  FOLLOW_THROUGH_MS: 180,
  TURN_STEP: Math.PI / 6,
  HALF_ARC: Math.PI / 4,
  FRONT_HALF_WIDTH: 6,
  FADE_MS: 120,
  WAVE_MS: 900,
  START_RADIUS: 44,
  RANGE: 360,
  PUSH_SPEED: 420,
  MIN_PUSH_SPEED: 180,
  DAMAGE_SHARE: 0.15,
  DAMAGE_MIN_GEMS: 6,
  KO_GEMS: 8,
} as const;

export const WEAPON_RECIPES = {
  pinwheel: { name: 'Pinwheel', title: 'PINWHEEL CANNON', parts: ['HUB', 'ROTOR', 'BARREL'], letters: ['H', 'R', 'B'] },
  pulsar: { name: 'Pulsar Array', title: 'PULSAR ARRAY', parts: ['PLASMA CELL', 'FIELD COIL', 'EMITTER'], letters: ['C', 'F', 'E'] },
  sentinel: { name: 'Sentinel Satellite', title: 'SENTINEL SATELLITE', parts: ['SOLAR WING', 'TRACKER', 'LASER'], letters: ['S', 'T', 'L'] },
  ricochet: { name: 'Ricochet Satellite', title: 'RICOCHET SATELLITE', parts: ['MIRROR', 'GYRO', 'PULSE GUN'], letters: ['M', 'G', 'P'] },
  ion: { name: 'Ion Sweeper', title: 'ION SWEEPER', parts: ['ION CELL', 'LENS', 'SWEEP ARM'], letters: ['I', 'L', 'A'] },
  comet: { name: 'Comet Battery', title: 'COMET BATTERY', parts: ['FUEL POD', 'CHAMBER', 'RAIL'], letters: ['F', 'C', 'R'] },
} as const;
export type WeaponKind = keyof typeof WEAPON_RECIPES;

export const WEAPON_FLEET = { SETS: 6, PARTS_INTERVAL_MS: 12000, ORBIT_RESPAWN_MS: 35000, CLAIM_PULSE_MS: 900, ORBIT_MS: 26000, ORBIT_ENTRY_MS: 1800, ION_RANGE: 560, ION_PERIOD_MS: 1800, ION_WARNING_MS: 600, ION_FIRE_MS: 500 } as const;

/** Visible launch/approach, shared by every builder and target; damage itself is unchanged. */
export const WEAPON_SHOTS = {
  ARM_MS: 550,
  CHARGE_MS: 650,
  WARNING_S: 1.2,
  BOT_REACT_MIN_MS: 250,
  BOT_REACT_MAX_MS: 450,
} as const;

/** Provisional relic haul and center-tested comet strike. */
export const RELIC = {
  MIN_WIDTH: 1100,
  RADIUS: 250,
  RELAY_RADIUS: 375,
  TOW_GAP: 18,
  TOW_SPEED: 650,
  CARRIER_TOW_MS: 60_000,
  FIRST_MS: 45_000,
  UNCLAIMED_MS: 40_000,
  RESPAWN_MS: 90_000,
  RETRY_MS: 2500,
  WARNING_MS: 6500,
  DIRECT_RADIUS: 350,
  GRAZE_RADIUS: 425,
  INNER_RADIUS: 500,
  OUTER_RADIUS: Math.min(WORLD.WIDTH, WORLD.HEIGHT) * GEMS.SIZE_MAX_SHARE / 2,
  IMPACT_VISIBLE_MS: 650,
  DAMAGE_SHARE: .75,
  GRAZE_DAMAGE_SHARE: .50,
  INJURY_DAMAGE_SHARE: .10,
  SHOVE_SPEED: 460,
} as const;

/** Provisional assembled-weapon counterplay; independent of player-fired cannonballs. */
export const WEAPON_FAIRNESS = {
  CORE_RADIUS_MAX: 90,
  GRAZE_DAMAGE_SHARE: 0.25,
  SHARED_HIT_MS: 900,
  FULL_GUARD_WIDTH: 500,
} as const;

/** Provisional injury gating only; weapon damage, cadence and guards stay unchanged. */
export const WEAPON_INJURY = {
  MASS_SHARE: 0.05,
  BURST_WINDOW_MS: 2000,
} as const;
