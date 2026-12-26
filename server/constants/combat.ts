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
 * Wild critters: small harmless creatures that wander the public arena. Any creature can inhale one
 * into its mouth and spit it at a rival, which knocks some gems loose but never knocks anyone out.
 * They give every creature something to catch and shoot from its first second, under one rule.
 */
export const CRITTERS = {
  COUNT: 16,
  RADIUS: 10,
  WANDER_SPEED: 55, // drifting about...
  FLEE_SPEED: 120, // ...scurrying away from a creature this close (plus its radius), so catching one is a little chase
  FLEE_RANGE: 150,
  TURN_MS_MIN: 1400,
  TURN_MS_MAX: 3200,
  PULL: 420, // pulled toward an inhaling mouth like a bomb
  SPIT_SPEED: 950,
  FLIGHT_MS: 900, // a spat critter flies this long, then lands dazed and wanders off again
  CURVE: 1.2, // in flight it bends this many radians a second toward somebody close ahead, so a near miss connects...
  CURVE_RANGE: 380, // ...within this far of their edge...
  CURVE_ARC: 32, // ...and this many degrees either side of where it's going
  CATCH_ARC: 60, // inhaling with an empty mouth, facing within this many degrees of a spat critter as it arrives: you catch it instead, ready to spit back
  OPENING_CURVE: 5, // the shot everyone lands with bends this hard instead...
  OPENING_ARC: 80, // ...toward somebody this many degrees either side: face them roughly and it connects, face away and it misses
  SPIT_COOLDOWN_MS: 400,
  HIT_SHARE: 0.1, // a hit knocks this share of the target's gems loose...
  HIT_MIN: 3, // ...at least this many...
  HIT_MAX: 250, // ...at most this many, and never below the knockout line: a runaway leader still feels it
  DAZE_RATIO: 1.3, // someone this much wider than the thrower is also dazed for a moment, and drops whoever it holds...
  DAZE_MS: 500, // ...this long, under the usual pause between stuns
  EARN_GEMS: 30, // picking up this many gems flushes out a critter just ahead of you, if none is near: collecting earns your next shot...
  EARN_CLEAR: 260, // ...(near is within this far of your edge)...
  EARN_GAP_MS: 12000, // ...at most this often...
  EARN_DAZE_MS: 1800, // ...and it sits dazed this long before it runs
  EARN_ROOM: 24, // ...while the arena has fewer than this many spares
  START_AIM_RANGE: 700, // everyone lands in a public arena holding a critter, facing the nearest creature within this far (someone bigger first)
  SPARE_GAP: 700, // the extra critters that brings are taken away once they've landed with nobody this close to see it
  RESPAWN_MS: 4000, // after a hit the critter scampers off and a fresh one turns up elsewhere this much later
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

/**
 * Breaking free of a mouth: every fresh press while caught is a wriggle, and enough of them pop the
 * captive out behind its captor, who is briefly dazed and coughs up some gems. One rule for everyone;
 * a captor beats it by firing sooner.
 */
export const STRUGGLE = {
  TAPS_MIN: 7, // presses to get out of a mouth just big enough to catch you...
  TAPS_MAX: 11, // ...and out of one RATIO_MAX times your width or more
  RATIO_MAX: 4,
  TAP_GAP_MS: 170, // a press this long after the last counts in full, a quicker one only in part, so hammering faster gains nothing
  POP_PUSH: 190, // thrown this far clear
  CAPTOR_DAZE_MS: 600,
  SPILL_SHARE: 0.08, // the captor coughs up this share of its gems...
  SPILL_MIN: 3, // ...at least this many...
  SPILL_MAX: 60, // ...at most this many, and never below the knockout line
} as const;

/**
 * Rush: pulling off something bold makes you fast for a moment, whatever your size. It keeps a giant's
 * hunt moving, and gives a small creature the getaway it earned. One rule for everyone.
 */
export const RUSH = {
  SPEED: 1.35, // times your usual top speed
  HIT_MS: 3500, // landing a cannonball, or finishing someone off
  ESCAPE_MS: 2500, // wriggling out of a mouth
  CRITTER_MS: 2000, // landing a spat critter
} as const;

/** Provisional body-projectile injury qualification; does not change damage or the injury timer. */
export const PROJECTILE_INJURY = {
  MIN_POWER_SHARE: 0.08,
} as const;

/** Tap with an empty mouth to shove once. The rear arc has no stun or lingering barrier. */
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
  GEM_LOOSE_SHARE: 0.04, // a puff or gust that shoves a creature knocks this share of its gems loose...
  GEM_LOOSE_MIN: 2, // ...at least this many...
  GEM_LOOSE_MAX: 25, // ...at most this many per shove, and never below the knockout line
} as const;
