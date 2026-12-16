// Run once per compiled server, in a fresh process. Compare digests across revisions,
// never across JS engines. A digest includes every tick before network encoding.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(resolve(process.argv[2] || 'server/dist', 'index.js'));
const { GameState } = require('./schema/GameState.js');
const { initializeWeaponSets, deployWeapon } = require('./systems/weapons.js');
const { enableRelic } = require('./systems/relic.js');
const { exhale, fireCaptive } = require('./systems/inhale.js');
const { sprayGems } = require('./systems/gems.js');

let now = 1750000000000;
Date.now = () => now;
const events = {};
for (const [players, seed] of [[1, 73], [12, 500], [32, 2026], [48, 9001]]) {
  let rng = seed;
  Math.random = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 2 ** 32;
  };
  const state = new GameState();
  initializeWeaponSets(state);
  enableRelic(state);
  const emitted = [];
  state.onEvent = (type, data) => {
    emitted.push([type, data]);
    events[type] = (events[type] || 0) + 1;
  };
  const pilots = Array.from({ length: players }, (_, i) => {
    const player = state.addPlayer('id' + i, 'Test ' + i, now);
    player.setGems(i % 8 === 0 ? 1500 : i * 5, state.worldWidth, state.worldHeight);
    return player;
  });
  const digest = createHash('sha256');
  let bytes = 0;
  state.encodeAll();
  state.discardAllChanges();
  const ticks = 1200;
  const frameTimes = [33, 34, 33, 33, 37, 30];
  for (let i = 0; i < ticks; i++) {
    const ms = frameTimes[i % frameTimes.length];
    now += ms;
    pilots.forEach((p, j) => {
      const a = i * 0.022 + j * 1.3;
      p.steer(Math.cos(a), Math.sin(a));
      p.aimAt(Math.cos(a + 0.1), Math.sin(a + 0.1));
      const phase = (i + j) % 83;
      if (phase === 0) p.startInhale(now);
      if (phase === 36) {
        p.releasedAt = now;
        p.stopInhale();
        p.captureNeedsRelease = false;
      }
      if (phase === 39) {
        if (p.gulping) fireCaptive(state, p, now);
        else exhale(state, p, now);
      }
      if ((i + j) % 37 === 0) deployWeapon(state, p);
    });
    if (i % 157 === 0) sprayGems(state, pilots[0].x + 20, pilots[0].y + 20, 30, now, 'id0');
    if (i === 390 || i === 850) state.hitPlayer(pilots[0], now);
    state.update(ms / 1000, now);
    digest.update(JSON.stringify([state.toJSON(), emitted, state.fieldGems, state.nextGemId, rng]));
    emitted.length = 0;
    // Count two deltas per three simulation ticks, excluding handshake and full snapshot.
    if (i % 3 !== 0) bytes += state.encode().length;
  }
  console.log(JSON.stringify({ players, ticks, digest: digest.digest('hex'), bytes }));
}
console.log(JSON.stringify({ events }));
