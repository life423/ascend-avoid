/**
 * Unified game constants shared between client and server
 * This file serves as the single source of truth for all game constants
 */

// Canvas defaults - improved aspect ratio
export const CANVAS = {
  BASE_WIDTH: 600,
  BASE_HEIGHT: 700,
  MAX_DESKTOP_WIDTH: 1600,  // Increased maximum width for desktop (especially for large monitors)
  MAX_MOBILE_WIDTH: 800     // Maximum width for mobile
};

// Player settings
export const PLAYER = {
  BASE_WIDTH: 30,
  BASE_HEIGHT: 30,
  MIN_STEP: 3,
  BASE_SPEED: 5,
  SIZE_RATIO: 0.04,
} as const;

// Obstacle settings
export const OBSTACLE = {
  BASE_SPEED: 2,
  MIN_WIDTH: 30,
  MAX_WIDTH: 60,
  MIN_WIDTH_RATIO: 0.08,
  MAX_WIDTH_RATIO: 0.18,
} as const;

// Game settings
export const GAME = {
  WINNING_LINE: 40,
  MAX_PLAYERS: 30, // hard human seat limit, including direct arena links
  STATE_UPDATE_RATE: 1000 / 30, // 30 updates per second
  ROOM_NAME: "game_room",
  MAX_OBSTACLES: 12,
  DIFFICULTY_INCREASE_RATE: 0.15,
} as const;

// Game states
export const STATE = {
  READY: 'ready',
  WAITING: "waiting",
  STARTING: "starting",
  PLAYING: "playing",
  GAME_OVER: "game_over",
  PAUSED: "paused",
} as const;

// Player states
export const PLAYER_STATE = {
  ALIVE: "alive",
  DEAD: "dead",
  SPAWNING: "spawning",
  SPECTATING: "spectating",
} as const;

/**
 * The online world: one big open arena several screens across. The camera follows each player
 * and every screen sees the same amount of it (VIEW_AREA, in square units), shaped to the screen
 * within the aspect limits, so a bigger monitor doesn't see more.
 */
export const WORLD = {
  WIDTH: 4200, // big enough for 12-15x giants to roam, filled to match (gems, bots, showers)
  HEIGHT: 4200,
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
  SPAWN_PROTECTION_MS: 4000,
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
 * Bots keep a quiet world lively. They hop by the same rules as people (so they're never
 * faster), dodge the traffic they see coming, chase gems and shove now and then.
 */
export const BOTS = {
  FILL_TO: 20, // room to roam; bots yield their places to arriving people
  NAMES: ["Bolt", "Pixel", "Zippy", "Nova", "Sprocket", "Blip", "Widget", "Gizmo", "Rivet", "Chip", "Pebble", "Comet", "Fizz", "Mochi", "Dot", "Tangle", "Scoot", "Bubble", "Ziggy", "Pogo", "Nibble", "Quark", "Jinx", "Wisp", "Flick", "Dizzy", "Tumble", "Pip", "Zoom", "Waffle", "Sprout", "Gadget", "Fidget", "Noodle", "Sizzle", "Bumble", "Twig", "Pixie", "Rocket", "Dash"],
  THINK_MS_MIN: 200, // each bot decides on a hop every 200-320 ms (it varies by bot)...
  THINK_MS_MAX: 320,
  LOOK_AHEAD: 0.7, // ...watching the next 0.7 seconds of traffic...
  SAFETY_MARGIN: 10, // ...and keeping this far clear of it
  MISTAKE_CHANCE: 0.07, // how often a bot hops at random instead (varies by bot, up to 1.5x this)
  MAX_AGGRESSION: 0.35, // how keen the keenest bot is to shove whoever is next to it
  HUNT_RANGE: 700, // bots go after creatures they can rob or capture within about this far (more for bolder bots)...
  GEM_SIGHT: 1000, // bots go for gems within this distance...
  FLEE_RANGE: 420, // (a giant's inhale reaches about 400)
  CROWD_SPACE: 220,
  CROWD_PENALTY: 110,
  MAX_PURSUERS: 2,
  DISPERSE_NEIGHBORS: 3,
  DISPERSE_MS: 6000,
  PURSUIT_PENALTY: 0.6, // a creature other bots are already after appeals this much less per pursuer (a frenzy, not a dogpile)
  SPILL_CROWD_PENALTY: 0.8, // a gem within SPILL_CROWD_RANGE of where other bots are already heading appeals this much less per bot (a spill still draws a crowd, then it spreads out)
  SPILL_CROWD_RANGE: 260,
  HUNT_GIVE_UP_MS: 6000, // a chase that hasn't closed to inhale reach in this long is dropped...
  SHUN_MS: 5000, // ...and that creature left alone for this long
  MAX_ROBBERS: 2, // including this bot: at most two attackers per victim
  FIRE_RANGE: 1100, // holding someone, a bot looks for another creature within this far to fire them at...
  FIRE_MIN_CAPTURE_MS: 1400, // AI planning only: never immediately fire a newly caught captive
  FIRE_SETTLE_MS: 450, // keep the mouth aligned continuously before choosing to shoot
  FIRE_AIM: 0.18, // ...and fires once its facing is within this many radians of it...
  FIRE_REACT_MIN_MS: 400,
  FIRE_REACT_MAX_MS: 650,
  FIRE_READ_MS: 250,
  FIRE_OBSERVE_MS: 450,
  FIRE_ERROR_MIN: 0.12,
  FIRE_ERROR_MAX: 0.24,
  GUST_REACT_MIN_MS: 300,
  GUST_REACT_MAX_MS: 650,
  GUST_SKILL: 0.75, // missed opportunities and ordinary turning/breath rules keep defense fallible
  WEAPON_PLACE_READ_MS: 900, // read the completed cargo and choose a spot; shared deployment rules still apply
  WEAPON_PLACE_WAIT_MS: 4000, // do not carry a completed weapon forever if its chosen spot is obstructed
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

/**
 * Which way creatures face (where the mouth and its inhale point; you still walk wherever you
 * steer). Turning is like turning a real body: heavier creatures turn slower at most, and are slow
 * to start turning and slow to stop (see turnStep), and anyone inhaling turns slower still, so a
 * cone can't be whipped round onto someone circling you.
 */
export const FACING = {
  TURN_RATE: 5.5, // radians a second at most for a newborn...
  TURN_FALLOFF: 0.25,
  INHALE_TURN: 0.55,
  TURN_ACCEL: 30, // how fast turning builds up or slows down (radians a second, each second) for a newborn...
  ACCEL_FALLOFF: 0.35, // large bodies respond promptly while retaining a lower turn rate
} as const;

/**
 * Inhaling, the one button: everything in a cone in front of your mouth (longer the bigger you
 * are). Gems are pulled in and swallowed. Injured creatures can be robbed of gems (STEAL_RATE) and
 * pulled bodily toward your mouth, by mass: harder the heavier you are next to it, the closer it is
 * and the more squarely in front (BODY_PULL). One 1.3 times narrower or more (EAT_RATIO)
 * is caught once it's held right at your mouth (see CANNON). Size resists being pulled, not being
 * robbed; heavier creatures move and turn slower.
 */
export const INHALE = {
  REACH: 80, // plus REACH_PER_SIZE times your width: 120 for a newborn, about 365 at 100 gems, 650 at 400 (the cone on screen is exactly this long)
  REACH_PER_SIZE: 2,
  ARC: 35, // degrees either side of where you face
  PULL_GEMS: 520, // units a second
  PULL_BOMBS: 420,
  BODY_PULL: 360, // base pull before size resistance, range, alignment and lock modifiers
  BODY_PULL_MAX: 3, // ...times your width over its (mass, with pull and resistance each growing as the square root of mass), up to this...
  PEER_BODY_PULL: 0.25, // near-sized bodies strongly resist being dragged; does not change gem theft
  BODY_PULL_FULL_RATIO: 2, // full bodily pull when the hunter is twice the prey's width
  BODY_STRAFE_ESCAPE: 0.5, // purposeful movement across the airflow can halve body pull
  RETREAT_SPEED_KEEP: 0.5, // outer suction preserves half a faster runner's deliberate radial speed advantage
  PREY_PULL_CAP: 0.9, // ...but never more than this share of its own top speed: react early, or slip out of the cone sideways, and it can get away...
  PREY_PULL_CLOSE: 1.6, // maximum inner pull for much smaller prey; reaching capture size alone grants no boost
  EAT_RATIO: 1.3, // healthy capture needs a hunter at least 30% wider; pull strength ramps separately
  FINISH_MOUTH_REACH: 0.20, // front-shell contact for an injured finish
  CAPTURE_REACH: 0.35, // ...held this close to your mouth (times your width, plus its radius)...
  LOCK_MS: 650, // base time to full pull; larger inhalers still take longer to establish their airflow
  LOCK_DECAY_MS: 350, // ...that fades this fast once it's out of the cone (or you stop), so breaking the cone frees it
  LOCK_START: 0.65, // noticeable pull as soon as the cone connects, then stronger with sustained aim
  DRAIN_START: 0.8, // injury theft starts at 80% pressure, then smoothly reaches full; no second long windup
  HOLD_DECAY: 6, // ...and out of the airflow, the time held drains away this many times faster than it built (2s is gone in a third of a second)
  CLOSE_RANGE: 0.25, // the share of the reach nearest the mouth where the pull gets much stronger...
  CLOSE_BOOST: 1.5, // raw strength rises near the mouth; relative-size resistance still applies
  MAX_MS: 5000, // a full breath lasts this long while you inhale (time to build a lock and drag someone in)...
  REFILL_MS: 3000, // ...and refills from empty in this long, starting from wherever it is (a short puff costs a short wait)
  MIN_BREATH: 0.1, // you can start inhaling with at least this share of a breath
  STEAL_RATE: 10, // minimum gems/s before geometry, relative size and pressure
  STEAL_SHARE_PER_S: 0.3, // otherwise 30%/s of gems held when the injury began; shrinking cannot soften the finish
  STEAL_EDGE_SHARE: 0.25, // injured victims share the inhale's drain by how squarely they sit in the cone: dead center counts 1, the very edge this
  CONTACT_GAP: 4, // a creature touching you (within this many units) anywhere across your front...
  CONTACT_ARC: 100, // ...up to this many degrees either side of where you face, is caught by your inhale with no aiming...
  CONTACT_WEIGHT: 0.85, // ...as firmly as one this squarely in the cone (once there's a gap, aiming matters again)
  STEAL_FALLOFF: 1, // drain fades evenly from the mouth to the tip of the cone, just as the cone fades on screen
  STEAL_ESCAPE: 0.75, // getting away cuts the drain by up to this much...
  STEAL_ESCAPE_AWAY: 0.6, // ...counting speed straight away at this share, and speed across the cone in full (strafing escapes best)...
  STEAL_POINT_BLANK: 0.25, // ...but less and less within this share of the reach: right at the mouth there's no getting away
  GROUP_EXTRA_MAX: 0.6, // valid combined body pull/theft approaches at most 1.6x the strongest connection
  INJURY_MS: 7000, // fixed exposure: neither further hits nor inhaling extend an active window
  DRAIN_FLOOR: 0, // an injured creature drained completely is knocked out; healthy newborns are safe
  CLASH_MARGIN: 0.15, // two creatures inhaling each other never both siphon: only the stronger pull does, once it's ahead by this share (closer than that, whoever has held the other longer keeps the flow), so a clash has a winner, not an endless exchange
  STOLE_NOTICE: 5, // a theft this big gets a banner and a line in the feed
} as const;

/**
 * Bombs lie around the arena. Inhale one and it's safe in your mouth for as long as you like. Tap to
 * spit it: it slides, slows to a stop and bounces off walls, and its fuse starts. When it goes off,
 * everyone within BLAST_RADIUS is knocked outward (lighter creatures farther) and has gems knocked
 * loose (more near the middle); under GEMS.SURVIVE_AT gems it knocks you out. Other bombs in the
 * blast go off too. Anyone can nudge a bomb by walking into it. A lit bomb
 * can still be inhaled, but its fuse keeps ticking. A bomb that has gone off turns up somewhere else.
 */
export const BOMBS = {
  ENABLED: false, // switched off while inhale-only combat is tested (the smoke test switches them on in its world)
  COUNT: 6,
  RADIUS: 15,
  SPIT_SPEED: 620,
  FRICTION: 2.3, // how fast a sliding bomb slows (it slides about SPIT_SPEED / FRICTION units)
  FUSE_MS: 2200,
  CHAIN_MS: 150, // a bomb caught in a blast goes off this soon after
  BLAST_RADIUS: 150,
  PUSH_MIN: 160, // knockback at the blast's edge...
  PUSH_MAX: 380, // ...and at its middle (lighter creatures fly farther)
  SHARE_MIN: 0.08, // share of gems knocked loose at the edge...
  SHARE_MAX: 0.25, // ...and at the middle
  LOOSE_MAX: 30,
  RESPAWN_MS: 6000,
  SPIT_COOLDOWN_MS: 400,
} as const;

/**
 * Player airflow connections (see game/airflow): one airflow quality (0-1) from shared geometry
 * drives the soft latch, its gentle aim assist, the cone focusing into a stream, drain, the drain
 * drain ramp and breath. Deep body overlap smothers the air: worse, not better.
 */
export const LATCH = {
  ACQUIRE_QUALITY: 0.3, // airflow this clean on a creature catches it (the latch)...
  KEEP_QUALITY: 0.12, // ...it holds while the airflow stays at least this clean...
  CURVE_ARC: 50, // a focused beam can bend: the latched creature is judged (and the latch kept) up to this many degrees further round, times how focused it is...
  CURVE_WEIGHT: 0.85, // ...and counts as in your airflow (drain, pull) at this weight times the focus
  BREAK_ANGLE: 75, // ...within this many degrees of your facing...
  RANGE: 1.15, // ...and this share of your inhale's reach...
  MEMORY_MS: 350, // ...and survives a moment below those (a little sideways step doesn't lose it)
  SMOOTHING: 6, // airflow quality is smoothed at this rate a second (its stability)
  ASSIST: 0.6, // a focused latch adds this much aim toward its target (your own turning does the rest)...
  SIZE_MIN: 0.75, // ...times sqrt(your width / theirs), kept within these
  SIZE_MAX: 1.35,
  HYSTERESIS: 0.25, // inhaling each other: the other side needs a latch this much better to take the focused connection...
  TIE: 0.1, // ...and from nothing, within this of each other, neither gets it
  OVERLAP_SMOTHER: 0.4, // bodies overlapping by this share of the smaller one's width smother the air completely
  OVERLAP_DRAIN_MIN: 0.25,
  SCALE_FULL_RATIO: 0.85, // near-peer width is needed for full theft strength (about 72% of target mass)
  SCALE_MIN_RATIO: 0.1, // very small thieves retain a little theft; larger rivals smoothly overcome resistance
  SCALE_MIN: 0.08, // minimum size-based theft strength; no total allowance or guaranteed surviving gem
  RAMP_MIN_QUALITY: 0.35, // the drain ramp builds only on airflow at least this clean; below, it fades...
  RAMP_FADE: 1.5, // ...this many times as fast as it built
  BEAM_FOCUS_FROM: 0.25, // the cone starts focusing into a stream at this quality...
  BEAM_FULL_AT: 0.6, // ...and is a tight stream by this (qualities a real fight reaches)
  BEAM_STABLE_MS: 400, // a focused connection has to hold this long before it saves breath
  BEAM_EFFICIENT_FROM: 0.4, // breath use falls from this beam quality...
  BEAM_NEUTRAL_AT: 0.75, // ...to nothing here...
  BEAM_RECHARGE_MS: 9000, // ...and above, it refills (at best empty to full in this long; out of combat it's INHALE.REFILL_MS)...
  DANGER_SHARE: 0.5, // only the inner share of an inhale's reach is lethal: gem drain fades to nothing over the outer part (range catches, closeness kills)
  PRESSURE_BUILD_S: 0.35, // drain on a newly caught creature builds from nothing over this long for a newborn...
  PRESSURE_SIZE_GROWTH: 0.35, // ...longer as (width / newborn) ^ this for bigger inhalers (about 0.7s at 100 gems); the pull lock too
  BEAM_RECHARGE_CAP: 0.8, // ...but never past this share of a full breath while inhaling
} as const;

/**
 * The camera (see game/camera): a soft-follow rig. It follows you on a critically damped spring,
 * leading your movement a little (and your facing, more while inhaling), never far off you; and
 * it zooms by how big you should look on screen, but never so close that a bigger creature could
 * reach the lethal part of its airflow before you'd have seen it coming (the threat horizon).
 */
export const CAMERA = {
  SIZE_SHARE: 0.06, // a newborn would fill this share of the screen's short side...
  SIZE_SHARE_GROWTH: 0.45, // ...growing as (width / a newborn's) ^ this (about 10% at 25 gems, 15% at 100), so growth outpaces the zoom...
  SIZE_SHARE_MAX: 0.35, // ...up to this. Late-game target: about 1500 gems is 27x a newborn's width and fills about 27% of the screen, a newborn beside it about 1%
  GROWTH_FRAME_SHARE_MAX: 0.7, // keep sudden large pickups framed while ordinary zoom easing catches up
  THREAT_RATIO: 1.5, // ...but the view always shows a creature this many times wider coming...
  REACTION_S: 0.9, // ...this long before the lethal part of its airflow could reach you (this wins at small sizes)...
  THREAT_MAX_WIDTH: 150, // ...planned for creatures up to this wide; past it there's little bigger to fear, so your growth fills the screen
  LOCKED: true as boolean, // ordinary movement follows without lag; large-player inhale framing is smoothed separately
  INHALE_FRAME_FROM_WIDTH: 240, // ease in the framing with physical size; small-player view is unchanged
  INHALE_FRAME_FULL_WIDTH: 600,
  INHALE_LOOK_SHARE: 0.30, // desired forward lead; containment also retains the followed body
  LOOK_AHEAD_S: 0.22, // (soft follow) the camera leads your movement by this much of your velocity...
  FACING: 0.02, // ...plus a little toward where you face (a share of the view's short side)...
  INHALE_FACING: 0.06, // ...more while inhaling, where the fight is...
  MAX_OFFSET: 0.12, // ...never more than this share of the view off you
  LOOK_SMOOTH: 3, // look-ahead changes smoothed at this rate a second (no jitter from the stick)
  FOLLOW_OMEGA: 7, // position follows on a critically damped spring this stiff (settles in about half a second)...
  ZOOM_OMEGA: 2.5, // ...zoom on a softer one
} as const;

/** Capture tuning is provisional. Hold timing is fixed from pre-transfer physical widths. */
export const CANNON = {
  HOLD_MIN_MS: 5000,
  HOLD_DOUBLE_MS: 8000,
  HOLD_MAX_MS: 12000,
  BULLET_SIZE: 50, // visible and swept diameter in flight
  PAYLOAD_SIZE: 60, // retained growth and combat power of a standard captive
  FLIGHT_SPEED_SCALE: 0.85, // flight tuning is independent of capture and knockout tuning
  BREAK_PUSH: 70, // ...pushed this far clear
  ESCAPE_SAFE_MS: 4000, // a full four seconds to move clear after escape/release; damage still applies
  LAND_SAFE_MS: 4000, // same four-second suction/capture recovery after a surviving flight
  RELEASE_CLEARANCE: 24, // a freed captive starts outside the captor's body rather than inside its mouth
  LAUNCH_SPEED_MIN: 1250, // launch speed (units a second) for a captor just big enough to catch its captive (CAPTURE_RATIO wider)...
  LAUNCH_SPEED_PER_DOUBLING: 300, // ...plus this every time the captor is twice as wide again, relative to its captive...
  LAUNCH_SPEED_MAX: 2000, // ...up to this (reached at LAUNCH_RATIO_CAP times wider)
  LAUNCH_RATIO_CAP: 8,
  LAUNCH_CLEARANCE: 4, // the captive is set this far clear of the captor's body before it flies, so the two never start the flight overlapping
  DRAG: 0.35, // exponential drag; a standard shot carries about 1,800–2,900 units over its lifetime
  STOP_SPEED: 140, // ...and ends below this speed...
  FLIGHT_MS: 2600, // ...or after this long (a turbine's throw has its own: TURBINE.PLAYER_DRAG, PLAYER_FLIGHT_MS)
  STEER: 520, // turbine throws only: lateral steering acceleration; player-fired missiles ignore input
  LAUNCHER_GRACE_MS: 300, // a projectile can't hit its launcher this soon
  IMPACT_SPEED_REF: 1250,
  SHOOTER_MASS_WEIGHT: 0.10, // provisional geometric-mean contribution, snapshotted at firing
  SHOOTER_MASS_CAP: 0.75, // never add more than this fraction of ammunition physical mass
  IMPACT_MASS_PIVOT: 1.2, // stronger substantial player missiles; tiny relative mass still has strong resistance
  IMPACT_BASE_GEMS: 100, // bounded contact energy makes small/midgame hits more decisive
  TURBINE_IMPACT_MASS_PIVOT: 2.4, // turbine transport retains its existing damage profile
  TURBINE_IMPACT_BASE_GEMS: 80,
  IMPACT_MAX_SHARE: 0.85, // ceiling, never a floor; tiny shots cannot erase most of a giant's progress
  PEER_HIT_SHARE: 0.25, // local candidate: equal-width rival floor, scaled by squared physical width ratio; stronger early hits remain
  CAPTURE_FIRE_DELAY_MS: 0, // headless trial: shared minimum from capture to firing; normal games unchanged
  LETHAL_ENERGY_RATIO: 1.2, // effective ammo/target mass × bounded squared speed; substantial hits finish more often
  SHATTER_SHOOTER_RATIO: 1.2, // any landed player-fired missile shatters when its launcher was at least 20% wider than the target
  IMPACT_KO_GEMS: 12, // heavily damaged targets below this mass are knocked out and return at a fresh spawn
  BURNUP_GEMS: 12, // a smaller player-fired missile also burns up at flight end if it misses
  MISSILE_WIDTH_KEEP: 0.1, // the missile player keeps one tenth of their width after impact, floored at newborn size
  IMPACT_IMMUNE_MS: 1200, // a creature just hit can't be hit by another flier for this long
  IMPACT_STUN_MS: 450, // the target is stunned this long...
  IMPACT_SUCTION_SAFE_MS: 1500, // shared nonlethal-hit recovery: about a second of movement after the 450ms daze
  TARGET_SHOVE: 120, // ...and knocked up to this far along the hit (less the heavier it is than the flier)
  BOUNCE: 0.35, // the flier bounces back keeping this share of its speed; one damaging hit per launch
} as const;

/** Provisional body-projectile injury qualification; does not change damage or the injury timer. */
export const PROJECTILE_INJURY = {
  MIN_POWER_SHARE: 0.08,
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
  COUNT_MIN: 3, // how many there are at once: between these two...
  COUNT_MAX: 5, // ...rolled again every time one goes, so the number drifts; the only gap is a turbine on its way back (RESPAWN_*)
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

/**
 * Exhaling: the button tapped with nothing in your mouth. A short puff out of the mouth: loose gems in
 * front of it are blown away, and creatures in it are shoved back by weight. The inhale's opposite, and
 * the small creature's answer to being robbed: a shove out of a mouth's reach.
 */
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


export const WEAPON_FLEET = { SETS: 9, PARTS_INTERVAL_MS: 12000, ORBIT_RESPAWN_MS: 35000, CLAIM_PULSE_MS: 900, ORBIT_MS: 26000, ORBIT_ENTRY_MS: 1800, ION_RANGE: 560, ION_PERIOD_MS: 1800, ION_WARNING_MS: 600, ION_FIRE_MS: 500 } as const;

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

export const EXHALE = {
  WAVE_WRAP_MS: 220,
  WAVE_PUSH_MS: 140, // one passing gust, never continuous cover
  WAVE_FADE_MS: 480, // visual dissipation after wrapping; no lasting shield
  WAVE_HALF_ARC: 70 * Math.PI / 180, // 140-degree rear sweep and matching wrap artwork
  WAVE_THICKNESS: 12,
  IMPULSE_RELATIVE_SPEED: 560,
  IMPULSE_ADDED_SPEED_CAP: 560,
  IMPULSE_RECOIL_CAP: 420,
  REAR_IMPULSE_SCALE: 3, // rear wind only; front recoil and weapon pushes retain their tuning
  REAR_SPEED_CAP: 280, // shared ceiling even when several gusts arrive together
  REAR_DRAG: 7, // finite steerable drift, with no stun or collision barrier
  REACH: 160, // the puff reaches this far from the mouth, plus REACH_PER_SIZE times your width (about 200 for a newborn, 450 at 100 gems)
  REACH_PER_SIZE: 2,
  ARC: 55, // degrees either side of where you face
  GEM_PUSH: 420, // loose gems right at the mouth are blown away at this (units a second), easing to nothing at the reach
  BODY_PUSH: 400,
  PUSH_RATIO_MIN: 0.5, // even a small defender makes real space against a giant
  PUSH_RATIO_MAX: 1.8,
  PUSH_MAX: 500,
  DEFENSE_PUSH: 200,
  COOLDOWN_MS: 0, // local trial: availability is governed by breath, not a fixed timer
  WALL_SLIP_INPUT: 0.2, // require deliberate movement along a wall
  PARRY_MS: 350, // minimum restart lock on a broken inhale
  DRAG: 12, // short steerable air impulse, separate from control-locking impact skids
  BREATH_COST: 0.75, // provisional: 75 percentage points of the full meter, not of remaining breath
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

export const ARENA_RULES = {
  PLAYER_SIZE: 20, // a new player's size; gems make you bigger (GEMS.BASE_MASS)
  HOP: 60, // one tap = one hop, while you're small...
  HOP_BEYOND_SIZE: 12, // ...and once you're big, your size plus this, so a hop always clears you
  MOVE_SPEED: 320, // top speed (units a second) for a newborn...
  SPEED_FALLOFF: 0.25, // half the width gives about 19% more walking speed; no flat minimum
  // Contact grip: creatures are soft bodies, not billiard balls
  CONTACT_SQUISH: 0.15, // touching creatures squish up to this share of the smaller one's width into each other before pushing back hard...
  SCALE_SHOVE_RATIO: 4, // something this many times wider moving into a creature pushes it aside instead of being stopped by it
  CONTACT_TOUCH: 3, // ...count as touching within this many units...
  CONTACT_GRIP: 0.15, // allow creatures to slide sideways out of a crowd rather than stick together
  MOVE_RESPONSE: 14, // how quickly you reach the speed you're steering (and glide to a stop)
  HOP_REPEAT_DELAY: 0.2, // holding a direction: the first repeat hop comes after this many seconds,
  HOP_REPEAT: 1 / 6, // then one every this many seconds (six a second)
  EDGE_MARGIN: 8, // closest you can get to the edge of the world
  CORNER_RADIUS: 700, // rounded physical arena wall; scales down for smaller practice arenas
  OBSTACLE_THICKNESS: 34,
  OBSTACLE_MIN_LENGTH: 48,
  OBSTACLE_MAX_LENGTH: 108,
  OBSTACLE_SPEED: 270, // units per second; each obstacle varies by up to 20% either way
  HOP_COOLDOWN_MS: 60, // server-side limit per direction, far faster than anyone taps
  PLAYER_HIT_SHRINK: 0.1, // a hit needs this share of a player's size in overlap (on each side)...
  OBSTACLE_HIT_INSET: 2, // ...and this much with an obstacle's drawn shape
} as const;

// Key mappings
export const KEYS = {
  UP: ['ArrowUp', 'Up', 'w', 'W'],
  DOWN: ['ArrowDown', 'Down', 's', 'S'],
  LEFT: ['ArrowLeft', 'Left', 'a', 'A'],
  RIGHT: ['ArrowRight', 'Right', 'd', 'D'],
  RESTART: ['r', 'R'],
  SHOOT: [' ', 'Space', 'Enter'], // Spacebar, Space, and Enter
} as const;

// Player colors for differentiation - improved contrast with dark background
export const PLAYER_COLORS = [
  "#FF5252", // Red
  "#FF9800", // Orange
  "#FFEB3B", // Yellow
  "#4CAF50", // Green
  "#00BCD4", // Cyan
  "#64FFDA", // Mint
  "#E91E63", // Pink
  "#3F51B5", // Indigo
  "#00E5FF", // Light Cyan
  "#76FF03", // Bright Green
  "#FFC400", // Amber
  "#F50057", // Pink
  "#D500F9", // Purple
  "#00B0FF", // Light Blue
  "#F44336", // Red (darker)
  "#FF5722", // Deep Orange
  "#651FFF", // Deep Purple
  "#2979FF", // Bright Blue
  "#18FFFF", // Aqua
  "#1DE9B6", // Teal
  "#00E676", // Green
  "#C6FF00", // Lime
  "#FFC107", // Amber
  "#FF3D00", // Deep Orange
  "#FF9100", // Orange
  "#FFEA00", // Yellow
  "#76FF03"  // Lime
] as const;

// Device-specific settings - improved for better game feel
export const DEVICE_SETTINGS = {
  // Desktop settings
  DESKTOP: {
    PLAYER_SIZE_RATIO: 0.035,
    MIN_STEP: 10,
    OBSTACLE_MIN_WIDTH_RATIO: 0.08,
    OBSTACLE_MAX_WIDTH_RATIO: 0.18,
    BASE_SPEED: 3.5,
    DIFFICULTY_INCREASE_RATE: 0.18
  },
  // Mobile settings 
  MOBILE: {
    PLAYER_SIZE_RATIO: 0.045,
    MIN_STEP: 4,
    OBSTACLE_MIN_WIDTH_RATIO: 0.1,
    OBSTACLE_MAX_WIDTH_RATIO: 0.2,
    BASE_SPEED: 2.5,
    DIFFICULTY_INCREASE_RATE: 0.15
  }
} as const;

// Export desktop settings directly for backward compatibility
export const DESKTOP_SETTINGS = DEVICE_SETTINGS.DESKTOP;

// Bundle all constants for convenient access
export const GAME_CONSTANTS = {
  SURGE,
  LATCH,
  CAMERA,
  CANNON,
  CANVAS,
  PLAYER,
  OBSTACLE,
  GAME,
  STATE,
  PLAYER_STATE,
  ARENA_RULES,
  WORLD,
  GEMS,
  PUSH,
  BOTS,
  TRAFFIC,
  BALLS,
  COMETS,
  FACING,
  INHALE,
  BOMBS,
  TURBINE,
  SHIFT,
  KEYS,
  DEVICE_SETTINGS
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
