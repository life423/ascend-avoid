/**
 * The online world: one big open arena several screens across. The camera follows each player
 * and every screen sees the same amount of it (VIEW_AREA, in square units), shaped to the screen
 * within the aspect limits, so a bigger monitor doesn't see more.
 */
export const WORLD = {
  WIDTH: 4200, // big enough for 12-15x giants to roam, filled to match (gems, bots, showers)
  HEIGHT: 4200,
  PUBLIC_SIZE: 3600, // public arenas are smaller for the same 20 creatures, so somebody is usually on screen (tests and lessons keep the size above)
  VIEW_AREA: 720000,
  MIN_VIEW_ASPECT: 0.6,
  MAX_VIEW_ASPECT: 1.8,
  /** Small players see a closer view and big ones see farther: a newborn's view is VIEW_ZOOM_SMALL of
   * the width VIEW_AREA gives, widening with (width / newborn width) ^ VIEW_GROWTH, less than you
   * grow, so a giant still fills a good part of the screen (about a sixth of its height at 12x) */
  VIEW_ZOOM_SMALL: 0.8,
  VIEW_GROWTH: 0.15, // (much less than you grow: a giant fills its own screen)
  VIEW_ZOOM_MAX: 1.5, // and never zoomed out past this, so a huge creature looms like a boss on everyone's screen
  OBSTACLE_COUNT: 6, // lane traffic (comets and balls cross it at other angles); open space to fight and charge in
  RESPAWN_DELAY_MS: 2000,
  /** Public arenas: knocked out, everyone comes back with this share of the gems they had left, up to a limit (0 turns it off) */
  COMEBACK_SHARE: 0.5,
  COMEBACK_MAX: 50,
  SPAWN_PROTECTION_MS: 4000,
  /** Landing loaded in a public arena: protection waits for your opening shot, up to this long, then lasts this much after it (and never less than the usual time) */
  OPENING_SHOT_MS: 9000,
  OPENING_AFTER_MS: 3500,
  /** A respawn spot this far from all traffic is good enough */
  SPAWN_CLEARANCE: 220,
} as const;

/**
 * Gems: score and weight. They lie around the world, burst out of players who get hit, and make
 * you bigger, with longer hops and a slower rhythm when holding a direction.
 */
export const GEMS = {
  FIELD_COUNT: 950, // about 25% fewer background gems; combat sprays remain available on top
  FIELD_REPLENISH_PER_S: 30, // shared arena resource flow, rather than an unlimited reward for sweeping faster
  RADIUS: 9,
  // Earned growth follows creatureSize; live losses debit current body growth without an overflow reserve.
  BASE_MASS: 2, // newborn body mass; opening width = PLAYER_SIZE x sqrt(1 + gems * GROWTH_MASS_PER_GEM / this)
  GROWTH_OPENING_GEMS: 40, // keep the opening rewarding, then increase the crystal cost of visible size
  GROWTH_MASS_PER_GEM: 0.5, // slower earned growth; score/value, combat tuning and recovery rules are unchanged
  GROWTH_SCALE: 600, // diminishing late size gains; every player keeps the same uncapped gem total
  GROWTH_EXPONENT: 0.8, // retain useful size differences between established rivals, rather than flattening them logarithmically
  SIZE_SOFT_START_SHARE: 0.20, // local trial: delay extra taper to 20% of the shorter map side
  SIZE_MAX_SHARE: 0.35, // local trial: very late diameter approaches 35%; score remains uncapped
  SPRAY_SHARE: 0.5, // a hit sprays out this share of your gems...
  SURVIVE_AT: 3, // ...but with fewer than this, a hit knocks you out (your last gems burst out)
  SPRAY_PIECES: 24, // fewer distinct drops, preserving total spilled value
  FIELD_SPACING: 72, // minimum preferred spacing for newly replenished field crystals
  SETTLED_SPACING: 44, // gently separate crystals that collect in piles after landing
  SPRAY_SPEED_MIN: 260, // units per second...
  SPRAY_SPEED_MAX: 520,
  SPRAY_FRICTION: 2.5, // ...slowing by this factor a second, so they travel about 100-200 units
  SPRAY_PICKUP_DELAY_MS: 350, // they fly out before anyone can grab them
  SPRAY_LIFETIME_MS: 15000, // uncollected sprayed gems vanish
  HIT_RECOVERY_MS: 800, // after a hit you skid and blink: traffic passes through you and you can't hop
  OWNER_PICKUP_DELAY_MS: 3000, // a damaging hit leaves a usable contest window before its victim can reclaim the spill
  MISSILE_OWNER_PICKUP_DELAY_MS: 6000, // spent ammunition cannot regrow from its own spill during the landing shield
  DECAY_START: 300, // the opening has no upkeep; only excess gems shed, identically for every role
  DECAY_RATE: 0.001, // gentle shared upkeep: 0.1% of the excess/second; no bot-only tax
  MAX_GEMS: 2000, // cap on gems in the world at once (the field, plus room for combat sprays)
} as const;

/**
 * Legacy impact slides and their drag. Ordinary body contact only compresses and separates;
 * gusts and assembled-weapon pushes add a brief steerable drift instead of locking movement.
 */
export const PUSH = {
  STUN_IMMUNE_MS: 1200, // post-impact stun immunity; body contact and gusts do not stun
  DISTANCE: 140, // how far a shove sends someone your own weight (about two hops)...
  MIN_RATIO: 0.3, // ...scaled by your weight over theirs, kept within these limits
  MAX_RATIO: 3,
  FRICTION: 7, // shoved players slow by this factor a second (about half a second of sliding)
  STOP_SPEED: 40, // units per second; slower than this and the slide is over
  SAME_SHOVER_COOLDOWN_MS: 300, // one shove per hop, not one per frame of contact
  HIT_IMMUNITY_MS: 1500, // after losing gems to a hit, nothing can knock more loose for this long
  SKID_BODY_LENGTHS: 2, // a hit that costs gems sends you skidding this many of your own sizes...
  SKID_MIN: 60, // ...and at least this far
} as const;

/**
 * The arena shift: every few minutes the floor reshapes. The new shape is shown first, with a
 * grace period in which nobody can be hurt; then the rest of the arena drops away into a void
 * (going over the edge counts as a hit) until the whole arena returns.
 */
/**
 * Traffic runs in lanes, Frogger-style: 14 across and 14 down, each with its own direction and
 * speed (reshuffled at every arena shift). Obstacles in a lane keep a gap wider than the biggest
 * player, and lanes side by side are staggered, so traffic never lines up into a wall.
 */
export const TRAFFIC = {
  /**
   * Traffic is switched off: live worlds have no lane traffic, comets or balls, so the danger comes
   * from other players and the void during arena shifts. The code stays, dormant, so this one line
   * brings it back (the automated test still switches it on in its own world to keep it working).
   */
  ENABLED: false,
  LANES: 14, // in each direction (across and down), so lanes are 150 units apart
  MIN_GAP: 220, // between obstacles in the same lane
  STAGGER: 150, // between an entering obstacle and those in the lanes beside it
  /**
   * Traffic comes in waves: between them the arena is calm (no lane traffic, comets or balls).
   * Every WAVE_GAP_MIN_MS to WAVE_GAP_MAX_MS a chip warns "Traffic incoming" for WAVE_WARNING_MS,
   * then everything streams in for WAVE_MS and leaves on its own. Never alongside an arena shift.
   */
  WAVE_GAP_MIN_MS: 60000,
  WAVE_GAP_MAX_MS: 180000,
  WAVE_WARNING_MS: 3000,
  WAVE_MS: 25000,
  WAVE_SHIFT_MARGIN_MS: 5000, // a wave waits if it would end within this long of a shift starting
} as const;

/** Round hazards that roll diagonally and bounce off the arena's walls, cutting across the lanes */
export const BALLS = {
  COUNT: 3,
  RADIUS: 24,
  SPEED: 170, // units per second
} as const;

/**
 * Comets fly in from the edges at a slant (never along the traffic lanes), so the gaps between
 * lane traffic keep moving. The first STRAIGHT fly straight; the next CURVED bend gently, a few
 * degrees over a whole crossing. Readable, never random.
 */
export const COMETS = {
  STRAIGHT: 3,
  CURVED: 2,
  RADIUS: 20,
  SPEED_MIN: 200, // units per second
  SPEED_MAX: 270,
  MIN_SLANT: 25, // degrees off straight in from the edge...
  MAX_SLANT: 65, // ...so always well off the lanes' axes
  CURVE_MIN: 20, // degrees a curving comet bends over a whole crossing
  CURVE_MAX: 30,
} as const;

export const SHIFT = {
  ENABLED: false, // arena shifts (the red zone, the shrinking floor and its jackpot) are switched off for now; true brings them back (tests turn them on per world)
  GRID: 10, // shapes are drawn on a 10x10 grid of tiles (420 units each)
  FIRST_AFTER_MS: 90000, // the first shift comes this long after a world starts...
  EVERY_MS: 150000, // ...then this long after the arena returns
  GRACE_MS: 8000, // the new shape is shown, and nobody can be hurt while they get onto it
  SHIFT_MS: 45000, // then the rest drops away for this long, and the whole arena returns
  FLOOR_SHARE_MIN: 0.35, // the floor covers 35-65% of the arena...
  FLOOR_SHARE_MAX: 0.65,
  BASE_SHARE: 0.42, // ...about this much with six players, growing slower than the player count
  MAX_REACH_TILES: 5, // every spot is within this many tiles of the new floor
  CANDIDATES: 6, // shapes tried each time; the best one is used
  GRACE_GEMS: 48, // gems that drop onto the new floor during the grace period
  SHOWER_EVERY_MS: 4000, // gem showers during the shift, richer as it goes on
  SHOWER_GEMS: 24,
  DROP_MS: 800, // a dropping gem can't be picked up until it lands
  JACKPOT_VALUE: 40,
  JACKPOT_DROPS_WITH_MS_LEFT: 12000,
  JACKPOT_CLAIM_MS: 600, // stand on it alone this long to claim it (a shove resets it; two on it stalls it)
  JACKPOT_RADIUS: 26,
  CREDIT_MS: 2500, // a hit or fall this soon after a shove is credited to the shover
} as const;

/**
 * Sizes and speeds in world units, matching solo play's feel. Solo measures in screen pixels (a
 * 30px player, ~39px hops, obstacles 22px thick moving 2.5-3.5px a frame); these are those at a
 * typical canvas scale of 0.65.
 */
/**
 * Turbines: machines that pop up around the arena for a minute or so, then move. The intake (it
 * never turns) pulls in loose gems and nearby players, and rips gems out of anyone in its inner
 * zone, one by one; each flies in, crosses the turbine and fires out of the exhaust, which sweeps
 * slowly back and forth across the far side, landing 400-700 units away as an ordinary gem. The
 * exhaust's wind pushes players too, small ones most. Gems are moved around, never lost. A creature
 * that reaches the intake is pulled through, loses a share of its gems, and is fired out of the exhaust.
 */
export const TURBINE = {
  ENABLED: true,
  COUNT_MIN: 2, // how many there are at once: between these two... (fewer since Dec 2026 so a new player's screen reads calmer)
  COUNT_MAX: 3, // ...rolled again every time one goes, so the number drifts; the only gap is a turbine on its way back (RESPAWN_*)
  BODY_RADIUS: 60, // the turbine itself is solid
  OPENING_WIDTH: 54, // shared intake throat and outlet width; only fitting creatures can pass
  INTAKE_REACH: 520, // how far in front of the intake its suction reaches...
  INTAKE_ARC: 0.7, // ...within this angle (radians) either side of where it points
  DANGER_REACH: 190, // anyone this close to the intake (edge to edge) has gems ripped out of them...
  STRIP_RATE: 3, // ...this many a second...
  STRIP_PER_ROOT: 1.5, // ...plus this times the square root of their weight (giants lose them fastest)
  GEM_PULL: 480, // units a second loose gems are pulled at near the intake (a quarter of that at the edge)
  PULL_RATIO: 1.35, // creatures are pulled at this times their own top speed right at the intake, easing (squared) to nothing at its reach: from about 75 units in, nobody outwalks it (the point of no return)
  THROUGH_GAP: 8, // a creature this close to the intake is pulled through it...
  THROUGH_SHARE: 0.25, // ...losing this share of its gems on the way (giants lose the most)...
  THROUGH_MIN: 1, // ...and at least this many...
  EXHAUST_LAUNCH: 1150, // ...then fired out of the exhaust this fast, flying (see CANNON)...
  PLAYER_DRAG: 1.1, // ...losing this share of its speed a second...
  PLAYER_FLIGHT_MS: 1400, // ...for at most this long (a throw, shorter than a captor's shot)
  TRAVEL_SPEED: 700, // units a second a stolen gem flies into the intake...
  MIN_TRAVEL_MS: 200,
  INSIDE_MS: 450, // ...then it crosses the turbine...
  EXHAUST_SPEED_MIN: 1050, // ...and fires out of the exhaust this fast (it travels about 400-700 units)
  EXHAUST_SPEED_MAX: 1780,
  EXHAUST_SPREAD: 0.3, // spread crystal landings across the exhaust rather than one dense trail
  LAUNCH_STOP_SPEED: 30, // a fired gem settles below this speed
  EXHAUST_SWEEP: Math.PI, // the exhaust sweeps across this angle (centered opposite the intake)...
  EXHAUST_CYCLE_MS: 10000, // ...left, right and back again this often
  EXHAUST_REACH: 650, // its wind reaches this far...
  EXHAUST_ARC: 0.38, // ...within this angle either side of where it points...
  WIND: 360, // ...pushing a newborn this fast right at the nozzle (see WIND_WEIGHT_POWER), easing to nothing at the end
  WIND_WEIGHT_POWER: 0.3, // ...divided by weight to this power, so giants get shoved too (about a third as hard at 100 gems)
  WARNING_MS: 3000, // a new turbine shows where it's coming for this long before it switches on...
  LIFE_MIN_MS: 60000, // ...runs this long...
  LIFE_MAX_MS: 90000,
  POWER_DOWN_MS: 2000, // ...powers down (finishing the gems already inside)...
  RESPAWN_MIN_MS: 3000, // ...and comes back somewhere else this much later
  RESPAWN_MAX_MS: 7000,
  EDGE_MARGIN: 600, // never this close to the world's edge,
  SPACING: 1150, // another turbine (five still fit comfortably),
  PLAYER_CLEARANCE: 450, // or a player
} as const;

/** Short, announced resource contests in the continuous world. */
export const SURGE = {
  FIRST_MS: 30000,
  GAP_MIN_MS: 60000,
  GAP_MAX_MS: 90000,
  WARNING_MS: 8000,
  ACTIVE_MS: 18000,
  SHOWER_MS: 3000,
  PIECES: 10,
  VALUE: 2,
  RADIUS: 190,
  JACKPOT_WITH_MS_LEFT: 5000,
} as const;

/** Shot-only positional hazards; no walking collision or outer gravity. Provisional layout. */
export const BLACK_HOLE = {
  CORE_RADIUS: 64,
  RING_RADIUS: 96,
  WARNING_MS: 4000,
  ACTIVE_MS: 90000,
  STAGGER_MS: 12000,
  CLOSING_MS: 3000,
  DORMANT_MS: 1500,
  RETRY_MS: 1000,
  PLAYER_CLEARANCE: 120,
  RELOCATE_MIN: 600,
  RIM_CLEARANCE: 8,
  RIM_RECOVERY_SPEED: 180,
  // Upper holes leave a full-width route above them for the larger trial giant.
  POSITIONS: [[0.25, 0.40], [0.75, 0.40], [0.50, 0.74]],
} as const;

/**
 * Rounds: the public arena plays short rounds that end on the clock (every LENGTH_MS of wall-clock
 * time, so 2:00, 2:05, 2:10...). Whoever holds the most gems when time runs out wins. Then everyone,
 * bots and people alike, starts over from zero gems in a fresh field after a short results pause.
 */
export const ROUND = {
  LENGTH_MS: 3 * 60_000,
  /** A room that opens with less than this left of the current slot plays to the following one instead */
  MIN_FIRST_MS: 60_000,
  /** The podium pause: nobody moves or can be hurt, and the next round's clock is already running */
  RESULTS_MS: 7_000,
  /** How many finishers the results screen names */
  PODIUM: 3,
} as const;

/**
 * Every public round features one thing, in this order, so there is less to learn at once and each
 * round plays differently. Weapons and the comet relic appear only in their own rounds.
 */
export const ROUND_TWISTS = {
  // Weapon Workshop is ready to use but sits out: three matching parts is a lot to ask while you're still learning to survive
  ORDER: ['critters', 'gems', 'comet', 'zoom'] as RoundTwist[],
  TEXT: {
    critters: { name: 'Critter Party', hint: 'Inhale a critter, spit it at a giant' },
    weapons: { name: 'Weapon Workshop', hint: 'Collect 3 matching parts to build a weapon' },
    gems: { name: 'Gem Rush', hint: 'Every gem on the ground counts double' },
    comet: { name: 'Comet Hunt', hint: 'Tow the relic to the middle, then drop a comet' },
    zoom: { name: 'Zoomies', hint: 'Everybody moves faster' },
  },
  CRITTERS: 40, // critters in the arena during a Critter Party (otherwise CRITTERS.COUNT)
  ZOOM_SPEED: 1.25,
  /** Gems lying in the field count double at the start of every round, for a quick start, and in the last stretch, so nothing is settled early */
  FAST_START_MS: 30_000,
  FINAL_MS: 40_000,
} as const;
export type RoundTwist = 'critters' | 'weapons' | 'gems' | 'comet' | 'zoom';
