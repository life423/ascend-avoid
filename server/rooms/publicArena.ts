import { matchMaker, type Server } from 'colyseus';
import { GAME } from '../constants/gameConstants.js';
import { GameRoom } from './GameRoom.js';

const GROUP_SIZE = 3;
const NEARLY_FULL = 25;
const GROUP_WINDOW_MS = 350;
const OVERFLOW_WINDOW_MS = 1800;

type Listing = { clients: number; maxClients: number; locked: boolean };
type RoomListing = Listing & { roomId: string; createdAt?: Date | string | number };

/**
 * Where an ordinary Play request sits down: the busiest arena with a free seat, so the few humans online
 * end up together instead of spread over several arenas. An arena at NEARLY_FULL or more is used only when
 * no other arena has room, which keeps its last seats for arena links and lets a group that just opened a
 * new arena stay together.
 */
export function admissionTarget<T extends RoomListing>(rooms: T[]): T | undefined {
  const time = (room: RoomListing) => new Date(room.createdAt ?? 0).getTime();
  return rooms
    .filter(room => !room.locked && room.clients < room.maxClients)
    .sort((a, b) => Number(a.clients >= NEARLY_FULL) - Number(b.clients >= NEARLY_FULL)
      || b.clients - a.clients || time(a) - time(b))[0];
}

/** Remaining delay is measured from Play, so new requests never restart the clock. */
export function nextAdmission(rooms: Listing[], pending: number, elapsed: number): 'create' | 'joinOrCreate' | number {
  if (!rooms.length) return 'joinOrCreate';
  const available = rooms.filter(room => !room.locked && room.clients < room.maxClients);
  const open = available.reduce((sum, room) => sum + room.maxClients - room.clients, 0);
  if (open === 0) {
    // Two arrivals can play together immediately. Give one a chance to find a peer.
    if (pending === 1 && elapsed < OVERFLOW_WINDOW_MS) return OVERFLOW_WINDOW_MS - elapsed;
    return 'joinOrCreate';
  }
  if (pending > open) return 'create';
  if (available.some(room => room.clients < NEARLY_FULL)) return 'joinOrCreate';
  if (pending >= GROUP_SIZE) return 'create';
  return elapsed < GROUP_WINDOW_MS ? GROUP_WINDOW_MS - elapsed : 'joinOrCreate';
}

/**
 * Colyseus lists connected humans and pending seat reservations as clients.
 * Bots exist only in GameState. Keep links, private lessons and reconnects on
 * their normal paths so that only ordinary Play requests get redistributed.
 */
export function registerPublicArena(server: Server, roomType: typeof GameRoom = GameRoom): void {
  const name = GAME.ROOM_NAME;
  // admissionTarget picks the arena for ordinary Play; this order is only the fallback when that seat vanished.
  const handler = server.define(name, roomType).sortBy({ clients: -1, createdAt: 1 });

  // The single-process matchmaker can start several asynchronous room creations
  // before the first listing is visible. Serialize just the seat decisions, never
  // the WebSocket handshake or gameplay. Keep Colyseus auth, locks and retries.
  const controller = matchMaker.controller;
  const original = controller.invokeMethod;
  let tail: Promise<void> | undefined;
  let pending = 0;
  let wake: (() => void) | undefined;
  const recheck = () => wake?.();
  handler.on('leave', recheck);
  handler.on('dispose', recheck);

  // Only the head of the admission line waits. No seat or arena is created while waiting.
  function waitForChange(ms: number): Promise<void> {
    return new Promise(resolve => {
      const timer = setTimeout(recheck, Math.ceil(ms));
      wake = () => {
        clearTimeout(timer);
        wake = undefined;
        resolve();
      };
    });
  }

  controller.invokeMethod = (method, roomName, options, auth) => {
    if (method !== 'joinOrCreate' || roomName !== name) {
      return original.call(controller, method, roomName, options, auth);
    }

    const arrived = performance.now();
    const socket = auth?.request?.socket;
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
      pending--;
      recheck();
    };
    pending++;
    socket?.once('close', cancel);
    recheck();

    const ready = tail ?? Promise.resolve();
    const seat = ready.then(async () => {
      while (true) {
        const rooms = await matchMaker.query({ name, private: false });
        if (cancelled || socket?.destroyed || matchMaker.isGracefullyShuttingDown) throw new Error('Play request closed');
        const decision = nextAdmission(rooms, pending, performance.now() - arrived);
        if (decision === 'joinOrCreate') {
          const target = admissionTarget(rooms);
          if (target) {
            try {
              return await original.call(controller, 'joinById', target.roomId, options, auth);
            } catch {
              // The seat went to an arena link or the arena closed in the meantime: let Colyseus choose.
            }
          }
        }
        if (typeof decision !== 'number') {
          return original.call(controller, decision, name, options, auth);
        }
        await waitForChange(decision);
      }
    });
    const finish = () => {
      socket?.off('close', cancel);
      if (!cancelled) pending--;
      if (!pending) tail = undefined;
    };
    tail = seat.then(finish, finish);
    return seat;
  };
  server.onShutdown(() => {
    handler.off('leave', recheck);
    handler.off('dispose', recheck);
    controller.invokeMethod = original;
  });
}
