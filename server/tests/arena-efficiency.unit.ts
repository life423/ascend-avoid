import assert from 'node:assert/strict';
import { Reflection } from '@colyseus/schema';
import { GEMS } from '../constants/gameConstants.js';
import { GameState } from '../schema/GameState.js';
import { GemSchema } from '../schema/GemSchema.js';
import { PlayerSchema } from '../schema/PlayerSchema.js';
import { collectGems, GemPickupGrid } from '../systems/gems.js';

// A reflected client must decode both the full state and incremental patches.
// Encoding must never round a simulation value or change a deadline.
{
  const server = new GameState(0);
  const source = new PlayerSchema('pilot', 1);
  server.players.set(source.sessionId, source);
  const client = Reflection.decode<GameState>(Reflection.encode(server));
  const exact = { x: 4145.123456789, y: 2056.00321, facing: -Math.PI / 3,
    movementVx: -139.45678, movementVy: 200.123456, injuredUntil: 1740000000000,
    width: 130.375, height: 130.375, gems: 1234567 };
  Object.assign(source, exact);
  client.decode(server.encodeAll());
  server.discardAllChanges();
  const check = () => {
    const received = client.players.get('pilot');
    assert(received);
    for (const key of ['x', 'y', 'facing', 'movementVx', 'movementVy'] as const) {
      assert.equal(source[key], exact[key]);
      assert.equal(received[key], Math.fround(exact[key]));
      assert(Math.abs(received[key] - source[key]) < .00025);
    }
    for (const key of ['width', 'height', 'injuredUntil', 'gems'] as const) {
      assert.equal(received[key], exact[key]);
    }
  };
  check();
  for (let i = 1; i <= 120; i++) {
    exact.x = 2080 + 2000 * Math.sin(i / 8);
    exact.y = 2080 + 2000 * Math.cos(i / 8);
    exact.facing = Math.sin(i) * Math.PI;
    exact.movementVx = Math.cos(i) * 400;
    exact.movementVy = Math.sin(i) * 400;
    Object.assign(source, exact);
    const patch = server.encode();
    // Five floating-point motion samples plus their Colyseus field and structure headers.
    assert(patch.length <= 32, 'ordinary motion should not require five tagged doubles');
    client.decode(patch);
    check();
  }
}

// Check the broad phase against the original full scan, including contested gems,
// edges, large bodies, swept paths, teleports, changing dimensions and pickup timers.
const now = 100_000;
const grid = new GemPickupGrid();
const indexed = new GameState(0), reference = new GameState(0);
let seed = 1729;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}
for (let trial = 0; trial < 60; trial++) {
  const width = trial % 2 ? 4200 : 1600, height = trial % 2 ? 4200 : 2000;
  const size = [20, 72, 350, 560][trial % 4];
  const x = trial % 3 === 0 ? 160 : Math.floor(random() * (width - size));
  const y = trial % 3 === 0 ? 320 : Math.floor(random() * (height - size));
  const fromX = x - [0, 1, 160, 300, 301][trial % 5];
  const gems = Array.from({length: 100}, () => [random() * width, random() * height]);
  gems.push([x - GEMS.RADIUS, y], [x - GEMS.RADIUS + 1, y], [x + size + GEMS.RADIUS, y],
    [x + size + GEMS.RADIUS - 1, y], [x, y], [fromX, y], [x + size / 2, y + size / 2]);
  for (const world of [indexed, reference]) {
    world.worldWidth = width; world.worldHeight = height;
    world.gems.clear(); world.fieldGems = 0;
    gems.forEach(([gx, gy], i) => {
      const gem = new GemSchema(gx, gy, i % 3 + 1);
      if (i % 7 === 0) gem.spray(0, 0, now - 1000, 'first', 3000);
      else if (i % 11 === 0) gem.drop(now);
      else world.fieldGems++;
      world.gems.set(String(i), gem);
    });
  }
  grid.rebuild(indexed);
  for (const id of ['first', 'second']) {
    const scores = [indexed, reference].map(world => {
      const player = new PlayerSchema(id, 1);
      Object.assign(player, {x, y, width: size, height: size});
      collectGems(world, player, now, fromX, y, world === indexed ? grid : undefined);
      return player.gems;
    });
    assert.equal(scores[0], scores[1]);
    assert.equal(indexed.fieldGems, reference.fieldGems);
    assert.deepEqual([...indexed.gems.keys()], [...reference.gems.keys()]);
  }
}
console.log('Arena efficiency checks passed for motion encoding, authoritative precision and pickup equivalence.');
