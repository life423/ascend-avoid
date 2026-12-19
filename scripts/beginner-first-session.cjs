// A scripted beginner's first minutes in an established arena, on the real server world, headless.
// The beginner heads for the nearest gem, holds inhale, and runs from any creature that could catch it
// within 350 units, deciding four times a second; it never strafes or puffs (roughly how a young first-time player starts). The arena
// first runs WARMUP minutes with one protected human parked in a corner so the bots build up the way a
// live arena does. Requires a build: npm run build:server && node scripts/beginner-first-session.cjs
// Options: --seeds 1,2,3  --warmup 20  --play 4
const path = require('node:path');
// BEGINNER_DIST compares another build (for example a copy of main's server/dist) with the same script
const DIST = path.resolve(process.env.BEGINNER_DIST || path.join(__dirname, '../server/dist'));
const { GameState } = require(path.join(DIST, 'schema/GameState.js'));
const { canCatch } = require(path.join(DIST, 'game/cannon.js'));
const { viewShort } = require(path.join(DIST, 'game/camera.js'));
const { fireCaptive } = require(path.join(DIST, 'systems/inhale.js'));

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const SEEDS = arg('seeds', '1,2,3,4,5').split(',').map(Number);
const WARMUP_MIN = Number(arg('warmup', 20));
const PLAY_MIN = Number(arg('play', 4));
const DT = 1 / 30;
const FLEE = 350;
const DECIDE_MS = 250; // a person (or a browser script) re-reads the screen a few times a second, not every tick

function run(seed) {
  let rng = seed >>> 0, clock = 1_000_000_000;
  const realRandom = Math.random, realNow = Date.now;
  Math.random = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
  Date.now = () => clock;
  try {
    const state = new GameState();
    const tick = () => { clock += DT * 1000; state.update(DT, clock); };
    state.update(0, clock);
    const host = state.addPlayer('host', 'Host', clock);
    host.protectFor(1e15, clock);
    host.placeAt(20, 20);
    for (let i = 0; i < WARMUP_MIN * 60 * 30; i++) { tick(); host.placeAt(20, 20); }
    const botGems = () => [...state.players.values()].filter(p => p.isBot).map(p => p.gems).sort((a, b) => b - a);
    const atJoin = botGems();

    const me = state.addPlayer('beginner', 'Beginner', clock);
    const half = viewShort(20) / 2;
    const spawns = [];
    const noteSpawn = () => {
      const cx = me.x + me.width / 2, cy = me.y + me.height / 2;
      spawns.push(Math.round(Math.min(cx, cy, state.worldWidth - cx, state.worldHeight - cy)));
    };
    noteSpawn();
    let knockouts = 0, captured = 0, captures = 0, best = 0, gulpSince = 0;
    let wasAlive = true, wasCaptured = false, wasGulping = false, lifeStart = clock;
    const lives = [];
    // Arena liveliness while the beginner plays: every capture and every launch, by anyone
    let arenaCaptures = 0, arenaLaunches = 0;
    const held = new Map(), flew = new Map();
    for (let i = 0; i < PLAY_MIN * 60 * 30; i++) {
      host.placeAt(20, 20);
      if (me.state === 'alive' && !me.capturedBy && !me.flying && i % Math.round(DECIDE_MS / 1000 / DT) === 0) {
        const cx = me.x + me.width / 2, cy = me.y + me.height / 2;
        let threat = null, threatD = FLEE;
        state.players.forEach(o => {
          if (o === me || o.state !== 'alive' || !canCatch(o.width, me.width)) return;
          const d = Math.hypot(o.x + o.width / 2 - cx, o.y + o.height / 2 - cy) - o.width / 2;
          if (d < threatD) { threat = o; threatD = d; }
        });
        if (threat) {
          const dx = cx - threat.x - threat.width / 2, dy = cy - threat.y - threat.height / 2, d = Math.hypot(dx, dy) || 1;
          me.steer(dx / d, dy / d);
        } else {
          let gem = null, gd = Infinity;
          state.gems.forEach(g => { const d = Math.hypot(g.x - cx, g.y - cy); if (d < gd) { gd = d; gem = g; } });
          if (gem) {
            const dx = gem.x - cx, dy = gem.y - cy, d = Math.hypot(dx, dy) || 1;
            me.steer(dx / d, dy / d);
            me.aimAt(dx, dy);
          }
        }
        if (me.gulping) {
          gulpSince ||= clock;
          if (clock - gulpSince > 2000) { fireCaptive(state, me, clock); gulpSince = 0; }
        } else if (!me.inhaling) me.startInhale(clock);
      }
      tick();
      best = Math.max(best, me.gems);
      const alive = me.state === 'alive';
      if (wasAlive && !alive) { knockouts++; lives.push((clock - lifeStart) / 1000); }
      if (!wasAlive && alive) { noteSpawn(); lifeStart = clock; }
      if (me.capturedBy && !wasCaptured) captured++;
      if (me.gulping && !wasGulping) captures++;
      state.players.forEach((p, id) => {
        if (p.capturedBy && !held.get(id)) arenaCaptures++;
        if (p.flying && !flew.get(id)) arenaLaunches++;
        held.set(id, Boolean(p.capturedBy)); flew.set(id, Boolean(p.flying));
      });
      wasAlive = alive; wasCaptured = Boolean(me.capturedBy); wasGulping = Boolean(me.gulping);
    }
    const atEnd = botGems();
    return {
      seed, knockouts, arenaCapturesPerMin: Math.round(arenaCaptures / PLAY_MIN * 10) / 10, arenaLaunchesPerMin: Math.round(arenaLaunches / PLAY_MIN * 10) / 10, capturedTimes: captured, capturesByBeginner: captures, bestGems: best,
      secondsPerKnockout: knockouts ? Math.round(PLAY_MIN * 60 / knockouts) : null,
      spawnEdgeDistance: spawns, spawnsUnderControls: spawns.filter(d => d < half).length,
      topBotAtJoin: atJoin[0], topBotAtEnd: atEnd[0], bots: atEnd.length, top5AtEnd: atEnd.slice(0, 5),
    };
  } finally {
    Math.random = realRandom;
    Date.now = realNow;
  }
}

const results = SEEDS.map(run);
for (const r of results) console.log(JSON.stringify(r));
const mean = key => Math.round(results.reduce((s, r) => s + (r[key] ?? 0), 0) / results.length * 10) / 10;
console.log(JSON.stringify({
  runs: results.length, warmupMinutes: WARMUP_MIN, playMinutes: PLAY_MIN,
  meanKnockouts: mean('knockouts'), meanArenaCapturesPerMin: mean('arenaCapturesPerMin'), meanArenaLaunchesPerMin: mean('arenaLaunchesPerMin'), meanCaptured: mean('capturedTimes'), meanBestGems: mean('bestGems'),
  meanCapturesByBeginner: mean('capturesByBeginner'), spawnsUnderControls: results.reduce((s, r) => s + r.spawnsUnderControls, 0),
  totalSpawns: results.reduce((s, r) => s + r.spawnEdgeDistance.length, 0),
  meanTopBotAtJoin: mean('topBotAtJoin'), maxTopBotAtJoin: Math.max(...results.map(r => r.topBotAtJoin)),
}));
