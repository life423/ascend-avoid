/** Stable entry point for shared client, simulation and tooling imports. */
import { WORLD, GEMS, PUSH, TRAFFIC, BALLS, COMETS, SHIFT, TURBINE, SURGE } from './world.js';
import { FACING, INHALE, BOMBS, LATCH, CANNON, CRITTERS } from './combat.js';

export { WORLD, GEMS, PUSH, TRAFFIC, BALLS, COMETS, SHIFT, TURBINE, SURGE, BLACK_HOLE, ROUND, ROUND_TWISTS, type RoundTwist } from './world.js';
export { FACING, INHALE, BOMBS, LATCH, CANNON, CRITTERS, STRUGGLE, RUSH, PROJECTILE_INJURY, EXHALE } from './combat.js';
export { PINWHEEL, SHOCKWAVE, WEAPON_RECIPES, WEAPON_FLEET, WEAPON_SHOTS, RELIC, WEAPON_FAIRNESS, WEAPON_INJURY, type WeaponKind } from './weapons.js';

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
  CRITTER_RANGE: 430, // holding a critter, a bot spits it at the biggest creature within this far of its edge, so a giant never gets to relax
  PILE_ON_MS: 5000, // once somebody has been shot at, or hit, bots shoot at others for this long: one fight at a time, whoever it is
  FIRE_RANGE: 1100, // holding someone, a bot looks for another creature within this far to fire them at...
  FIRE_MIN_CAPTURE_MS: 1600, // AI planning only: never immediately fire a newly caught captive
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
  // Skill tiers: every arena gets a mix (a few clumsy, most average, a few sharp). Tiers change only
  // how well a bot decides (how fast it notices, how well it aims, how often it slips up, how greedy
  // it is), never a rule: every bot still moves, inhales and fires under the same rules as people.
  SKILLS: {
    clumsy: { share: 0.25, thinkMs: [300, 420], mistakes: 2, noticeMs: [800, 1200], aim: 1.6, fireReact: 1.5, hunt: 0.75, inhaleAim: 0.45, content: [450, 800] },
    average: { share: 0.6, thinkMs: [220, 320], mistakes: 1, noticeMs: [500, 800], aim: 1, fireReact: 1, hunt: 1, inhaleAim: 0.28, content: [800, 1400] },
    sharp: { share: 0.15, thinkMs: [190, 250], mistakes: 0.5, noticeMs: [300, 500], aim: 0.75, fireReact: 0.85, hunt: 1.1, inhaleAim: 0.16, content: [1400, 2200] },
  },
  STRUGGLE_START_MS: [500, 900], // a caught bot takes this long to realize it, then wriggles once every so often:
  STRUGGLE_TAP_MS: { clumsy: 440, average: 350, sharp: 270 },
  INHALE_AIM_SETTLE_MS: 1200, // a bot's first aim at someone is off by its tier's error, and it corrects over about this long, like a thumb on a stick
  AFTER_CATCH_SHUN_MS: 30000, // a bot that just caught someone looks for someone else to chase for this long
  RECENT_CATCH_MS: 45000, // a creature caught by any bot this recently is less appealing to every bot...
  RECENT_CATCH_PENALTY: 1.5, // ...by this much per recent catch, so attention spreads across the arena instead of farming one creature
  CONTENT_LEAD_FACTOR: 2.5, // ...and once it holds this many times the arena's median gems (its appetite alone is not enough)
  CONTENT_RIVAL_RATIO: 0.8, // a satisfied bot only takes on creatures at least this share of its width: it can rob a rival in a theft window, but is not wide enough to catch (and fire) any of them
  CAPTURE_VALUE: 15, // what a catch is worth to a bot (as ammunition), compared with gems it could rob
  // Liveliness: how bots decide, never a rule
  STEER_JITTER: 0.08, // a bot heading straight for its goal is off by up to this many radians, like a thumb on a stick
  GRUDGE_MS: 20000, // a bot that was caught or robbed holds a grudge against whoever did it for this long...
  GRUDGE_APPEAL: 3, // ...finding them this many times more appealing to hunt...
  GRUDGE_SHOT: 1500, // ...and much keener to fire at them (compared with cannonTargetAppeal's scores)
  RICH_PREY_LEAD: 2, // one of the arena's leaders (past the typical creature's gems, fully at this many times them) draws hunters from farther away...
  RICH_PREY_RANGE: 0.8, // ...up to this much more than the bot's usual hunting range
  RICH_PREY_GEMS: 600, // a loaded bot values knocking out a creature by its gems (at least KO_FLOOR_GEMS) out of this many
  KO_FLOOR_GEMS: 40,
  // Minnows: about three bots in ten play small and skittish. Once a minnow holds FULL_GEMS it stops gathering,
  // hunting and inhaling, and idles in quiet spots, so every arena keeps a few creatures small enough to catch.
  // Only its choices differ: it moves, grows, flees and is caught under exactly the same rules as everyone.
  MINNOW: { SHARE: 0.3, FULL_GEMS: 8, DRIFT: 120, DRIFT_MS: [4000, 9000], WARY: 120, CROSS_RANGE: 800, CROSS_AHEAD: 230, CROSS_WIDTH: 130 }, // (one near somebody who has just landed strolls back and forth ahead of them)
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
  CRITTERS,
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
