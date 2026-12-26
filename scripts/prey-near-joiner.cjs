// Prey check: is there someone small enough to catch near a player who joins mid-round?
// A scripted beginner joins a public-style arena (bots, rounds on) at several points in a round. It runs
// from creatures that can catch it, chases ones it can catch, and otherwise collects gems. A join "has prey"
// if, within its first PREY_WINDOW seconds, some creature it could catch (the shared 30% rule) shows up in
// its view. Fails (exit 1) when fewer than --threshold of all joins have prey, so balance changes that empty
// the arena of small creatures are caught before they ship. Deterministic for a given build and seed.
// Requires a build: npm run build:server && node scripts/prey-near-joiner.cjs
// Options: --seeds 1,2,...  --offsets 0.3,1.5,2.4 (minutes into the round)  --threshold 0.75  --jobs 4
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const DIST = path.resolve(process.env.PREY_DIST || path.join(__dirname, '../server/dist'));
const PREY_WINDOW = 60;
const DT = 1 / 30;

function one(seed, offsetMin) {
  const { GameState } = require(path.join(DIST, 'schema/GameState.js'));
  const { canCatch } = require(path.join(DIST, 'game/cannon.js'));
  const { viewShort } = require(path.join(DIST, 'game/camera.js'));
  const { fireCaptive } = require(path.join(DIST, 'systems/inhale.js'));
  const { enableRounds } = require(path.join(DIST, 'systems/rounds.js'));
  const { enableTwists } = require(path.join(DIST, 'systems/twists.js'));
  const { enableCritters } = require(path.join(DIST, 'systems/critters.js'));
  const { ROUND, WORLD } = require(path.join(DIST, 'constants/gameConstants.js'));
  let rng = seed >>> 0, clock = 1_000_000_000;
  Math.random = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
  Date.now = () => clock;
  const s = new GameState(undefined, WORLD.PUBLIC_SIZE);
  const tick = () => { clock += DT * 1000; s.update(DT, clock); };
  s.update(0, clock);
  // The same rules as a public arena
  enableCritters(s); enableRounds(s, clock); enableTwists(s, clock + s.roundEndsAt - s.time);
  // A protected spectator parked in a corner keeps the arena populated, as a live room is
  const host = s.addPlayer('host', 'Host', clock);
  host.protectFor(1e15, clock);
  // (a round reset respawns it with ordinary protection, so its protection is renewed every tick)
  const park = () => { host.placeAt(20, 20); host.protectFor(1e15, clock); };
  park();
  // Play through the first (partial) round, then join `offsetMin` into the next full one
  const offset = offsetMin * 60_000;
  const into = () => ROUND.LENGTH_MS - (s.roundEndsAt - s.time);
  while (s.roundNumber < 2) { tick(); park(); }
  while (!(s.roundPhase === 'playing' && into() >= offset)) { tick(); park(); }
  const me = s.addPlayer('beginner', 'Beginner', clock);
  let firstPrey = null, firstCatch = null, preySeconds = 0, gulpSince = 0;
  for (let i = 0; i < PREY_WINDOW / DT; i++) {
    park();
    if (me.state === 'alive' && !me.capturedBy && !me.flying) {
      if (me.mouth) s.spit(me, Math.cos(me.facing), Math.sin(me.facing), clock); // landed loaded
      const cx = me.x + me.width / 2, cy = me.y + me.height / 2, half = viewShort(me.width) / 2;
      let prey = null, preyD = half, threat = null, threatD = 350;
      s.players.forEach(o => {
        if (o === me || o === host || o.state !== 'alive' || o.capturedBy || o.flying) return;
        const d = Math.hypot(o.x + o.width / 2 - cx, o.y + o.height / 2 - cy) - o.width / 2;
        if (canCatch(o.width, me.width) && d < threatD) { threat = o; threatD = d; }
        if (canCatch(me.width, o.width) && !o.spawnProtected && d < preyD) { prey = o; preyD = d; }
      });
      if (prey && i % 30 === 0) { preySeconds++; if (firstPrey === null) firstPrey = Math.round(i * DT); }
      if (i % 8 === 0) {
        let tx, ty, aim = true;
        if (threat) { tx = cx - threat.x - threat.width / 2; ty = cy - threat.y - threat.height / 2; aim = false; }
        else if (prey) { tx = prey.x + prey.width / 2 - cx; ty = prey.y + prey.height / 2 - cy; }
        else { let g = null, gd = Infinity; s.gems.forEach(q => { const d = Math.hypot(q.x - cx, q.y - cy); if (d < gd) { gd = d; g = q; } }); if (g) { tx = g.x - cx; ty = g.y - cy; } }
        if (tx !== undefined) { const d = Math.hypot(tx, ty) || 1; me.steer(tx / d, ty / d); if (aim) me.aimAt(tx, ty); }
        if (me.gulping) { gulpSince ||= clock; if (clock - gulpSince > 1500) { fireCaptive(s, me, clock); gulpSince = 0; } }
        else if (!me.inhaling) me.startInhale(clock);
      }
    }
    tick();
    if (me.gulping && firstCatch === null) firstCatch = Math.round(i * DT);
  }
  return { seed, offsetMin, firstPrey, preySeconds, firstCatch };
}

if (process.argv.includes('--one')) {
  console.log(JSON.stringify(one(Number(arg('seed', 1)), Number(arg('offset', 1.5)))));
} else {
  const seeds = arg('seeds', '1,2,3,4,5,6,7,8').split(',').map(Number);
  const offsets = arg('offsets', '0.3,1.5,2.4').split(',').map(Number);
  const threshold = Number(arg('threshold', 0.75));
  const jobs = Number(arg('jobs', Math.max(1, os.cpus().length)));
  const queue = offsets.flatMap(offset => seeds.map(seed => ({ seed, offset })));
  const results = [];
  let running = 0;
  const next = () => {
    if (!queue.length) { if (!running) report(); return; }
    const { seed, offset } = queue.shift();
    running++;
    execFile(process.execPath, [__filename, '--one', '--seed', String(seed), '--offset', String(offset)], { env: process.env, maxBuffer: 1 << 20 }, (error, stdout, stderr) => {
      running--;
      if (error) { console.error(stderr || error.message); process.exitCode = 2; }
      else results.push(JSON.parse(stdout.trim().split('\n').pop()));
      next();
    });
  };
  const report = () => {
    results.sort((a, b) => a.offsetMin - b.offsetMin || a.seed - b.seed);
    for (const r of results) console.log(JSON.stringify(r));
    const withPrey = results.filter(r => r.firstPrey !== null).length;
    const share = withPrey / Math.max(1, results.length);
    const firsts = results.map(r => r.firstCatch).filter(v => v !== null).sort((a, b) => a - b);
    console.log(`Prey within ${PREY_WINDOW} s of joining: ${withPrey}/${results.length} joins (${Math.round(share * 100)}%, need ${Math.round(threshold * 100)}%). Caught someone within ${PREY_WINDOW} s: ${firsts.length}/${results.length}.`);
    if (process.exitCode) return;
    if (share < threshold) { console.error('Prey check FAILED: too few small creatures near new players. See scripts/prey-near-joiner.cjs.'); process.exitCode = 1; }
    else console.log('Prey check passed.');
  };
  for (let i = 0; i < Math.min(jobs, queue.length); i++) next();
}
