import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { Server, matchMaker } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { GAME } from '../constants/gameConstants.js';
import { GameRoom } from '../rooms/GameRoom.js';
import { admissionTarget, nextAdmission, registerPublicArena } from '../rooms/publicArena.js';

const room = (clients: number) => ({ clients, locked: clients === 30, maxClients: 30 });
assert.equal(nextAdmission([], 1, 0), 'joinOrCreate', 'first human starts immediately');
assert.equal(nextAdmission([room(29), room(17), room(4)], 10, 0), 'joinOrCreate');
assert.equal(nextAdmission([room(25)], 2, 300), 50);
assert.equal(nextAdmission([room(25)], 2, 350), 'joinOrCreate');
assert.equal(nextAdmission([room(25)], 3, 45), 'create', 'a group starts early');
assert.equal(nextAdmission([room(29)], 2, 25), 'create', 'avoid stranding the second player');
assert.equal(nextAdmission([room(30)], 1, 1500), 300);
assert.equal(nextAdmission([room(30)], 1, 1800), 'joinOrCreate', 'the wait is bounded');
assert.equal(nextAdmission([room(30)], 2, 5), 'joinOrCreate', 'a pair can start now');
assert.equal(nextAdmission([room(29)], 1, 600), 'joinOrCreate', 'a freed seat ends the overflow wait');

const listing = (roomId: string, clients: number, createdAt = 0) => ({ ...room(clients), roomId, createdAt });
assert.equal(admissionTarget([listing('quiet', 2), listing('busy', 9), listing('mid', 5)])?.roomId, 'busy',
  'humans join the busiest arena with space, not the emptiest');
assert.equal(admissionTarget([listing('late', 9, 2), listing('early', 9, 1)])?.roomId, 'early', 'ties go to the older arena');
assert.equal(admissionTarget([listing('nearly', 26), listing('group', 3)])?.roomId, 'group',
  'a nearly full arena keeps its last seats while another has room');
assert.equal(admissionTarget([listing('full', 30), listing('nearly', 27)])?.roomId, 'nearly', 'nearly full still beats none');
assert.equal(admissionTarget([listing('full', 30)]), undefined, 'no free seat means a new arena');

// Exercise real Colyseus reservations without consuming them over WebSockets.
// The multiplayer suite covers connected players, bots, links and departures.
class SlowArena extends GameRoom {
  async onCreate(): Promise<void> {
    this.setSeatReservationTime(4);
    await wait(250); // A cold room can still be initializing when more people press Play.
  }
}

async function run() {
  const server = new Server({ transport: new WebSocketTransport(), greet: false, gracefullyShutdown: false });
  const controller = matchMaker.controller;
  const original = controller.invokeMethod;
  registerPublicArena(server, SlowArena);
  await server.listen(0, '127.0.0.1');
  const join = () => controller.invokeMethod('joinOrCreate', GAME.ROOM_NAME, { name: 'Pilot' });
  const burst = (count: number) => Promise.all(Array.from({ length: count }, join));
  const populations = async () => (await matchMaker.query({ name: GAME.ROOM_NAME }))
    .map(room => room.clients).sort((a, b) => b - a);
  try {
    await burst(24);
    assert.deepEqual(await populations(), [24], 'concurrent cold starts share one room');
    await join();
    assert.deepEqual(await populations(), [25]);
    const first = join();
    await wait(60);
    const second = join();
    await wait(60);
    assert.deepEqual(await populations(), [25], 'no seat taken while the group is forming');
    const arrivals = await Promise.all([first, second, join()]);
    assert.equal(new Set(arrivals.map(r => r.room.roomId)).size, 1);
    assert.deepEqual(await populations(), [25, 3], 'open early with three people even though five seats remain');
    await burst(22);
    assert.deepEqual(await populations(), [25, 25], 'fill the quieter arena before starting another');
    for (const listing of await matchMaker.query({ name: GAME.ROOM_NAME })) {
      for (let i = 0; i < 5; i++) await controller.invokeMethod('joinById', listing.roomId);
    }
    assert.deepEqual(await populations(), [30, 30], 'reservations count even before the sockets open');
    const socket = new EventEmitter();
    const abandoned = controller.invokeMethod('joinOrCreate', GAME.ROOM_NAME, {}, { request: { socket } });
    await wait(50);
    socket.emit('close');
    await assert.rejects(abandoned, /closed/);
    assert.deepEqual(await populations(), [30, 30], 'cancelled arrival left no phantom arena');
    const solo = join();
    await wait(150);
    assert.deepEqual(await populations(), [30, 30], 'overflow waits for company');
    await Promise.all([solo, join()]);
    assert.deepEqual(await populations(), [30, 30, 2], 'second arrival releases both immediately');
    const deadline = Date.now() + 5000;
    while ((await populations()).length && Date.now() < deadline) await wait(50);
    assert.deepEqual(await populations(), [], 'unclaimed seats expire and empty rooms close');
  } finally {
    await server.gracefullyShutdown(false);
  }
  assert.equal(controller.invokeMethod, original);
  console.log('Arena distribution passed for concurrent starts, bursts, pending seats and expiry.');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
