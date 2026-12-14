import assert from 'node:assert/strict';
import { Deferred, type Client } from 'colyseus';
import { PlayerMonitor } from '../owner/monitor.js';
import { emptyMonitorData, validateMonitorData } from '../owner/store.js';
import type { MonitorData, MonitorStore, PlayerSession } from '../owner/types.js';
import { GameRoom } from '../rooms/GameRoom.js';
import { TutorialRoom } from '../rooms/TutorialRoom.js';
import { GameState } from '../schema/GameState.js';
import { knockOutWithGems } from '../systems/inhale.js';

class MemoryStore implements MonitorStore {
  data: MonitorData = emptyMonitorData();
  unavailable = false;
  updates = 0;
  beforeUpdate?: (data: MonitorData) => void;
  async read(): Promise<MonitorData> {
    if (this.unavailable) throw new Error('Storage failure details must stay private');
    return structuredClone(this.data);
  }
  async update(change: (data: MonitorData) => void): Promise<MonitorData> {
    this.updates++;
    if (this.unavailable) throw new Error('Storage failure details must stay private');
    const latest = structuredClone(this.data);
    this.beforeUpdate?.(latest);
    change(latest);
    this.data = validateMonitorData(latest);
    return structuredClone(this.data);
  }
}

const day = 24 * 60 * 60 * 1000;
let now = Date.UTC(2026, 11, 1, 12);
const createMonitor = (store: MonitorStore | null = new MemoryStore(), serverId = 'server-current') => {
  const events: Record<string, unknown>[] = [];
  const monitor = new PlayerMonitor(store, { now: () => now, serverId, heartbeatMs: 0, log: event => events.push(event) });
  return { monitor, events };
};
const input = (sessionId: string, roomId = 'arena-a') => ({ roomId, sessionId, name: sessionId, mode: 'arena' as const });

async function main(): Promise<void> {
  {
    const store = new MemoryStore(), { monitor } = createMonitor(store);
    await monitor.flush();
    const baseline = store.updates;
    now += 30_000;
    monitor.heartbeat(); await monitor.flush();
    assert.equal(store.updates, baseline, 'an idle arena avoids thirty-second storage writes');
    now += 60 * 60 * 1000;
    monitor.heartbeat(); await monitor.flush();
    assert.equal(store.updates, baseline + 1, 'idle retention still receives an hourly sweep');
    monitor.start(input('Heartbeat visitor')); await monitor.flush();
    const withPlayer = store.updates;
    now += 30_000;
    monitor.heartbeat(); await monitor.flush();
    assert.equal(store.updates, withPlayer + 1, 'active connections still persist their last-known time');
    await monitor.dispose();
  }
  {
    const store = new MemoryStore(), { monitor, events } = createMonitor(store);
    const alerts: { session: PlayerSession; count: number }[] = [];
    monitor.onArenaJoin = (session, count) => { alerts.push({ session, count }); };
    monitor.start(input('Alice'));
    monitor.start(input('Alice'));
    monitor.start({ ...input('Drew'), owner: true });
    monitor.start({ ...input('Learner', 'private-practice'), mode: 'practice' });
    let snapshot = await monitor.snapshot();
    assert.deepEqual(snapshot.online, { arena: 1, practice: 1, owner: 1 });
    assert.equal(snapshot.totals.joins, 2, 'owner connections are excluded; tutorials remain separate human sessions');
    assert.equal(alerts.length, 1, 'duplicate starts, practice, and owner connections do not produce alerts');
    assert.equal(alerts[0].count, 1);
    assert.equal(events.filter(event => event.event === 'joined').length, 3);
    assert.equal(snapshot.historyAvailable, true);
    assert(snapshot.active.every(session => session.id.startsWith('server-current:')));
    snapshot.active[0].name = 'Cannot mutate the tracker';
    assert.equal((await monitor.snapshot()).active[0].name, 'Alice');

    now += 40_000;
    monitor.rename('arena-a', 'Alice', 'Alice renamed');
    monitor.heartbeat();
    await monitor.flush();
    assert.equal(Object.values(store.data.sessions).find(session => session.sessionId === 'Alice')?.lastSeenAt, now);
    monitor.end('arena-a', 'Alice');
    monitor.end('arena-a', 'Alice');
    snapshot = await monitor.snapshot();
    assert.equal(snapshot.totals.departures, 1, 'duplicate leave calls count only once');
    assert.equal(snapshot.totals.completedSessions, 1);
    assert.equal(snapshot.totals.averageDurationSeconds, 40);
    assert.equal(snapshot.recent.find(session => session.sessionId === 'Alice')?.name, 'Alice renamed');
    assert.equal(alerts.length, 1, 'renames, heartbeats and departures do not send join alerts');
    monitor.closeRoom('private-practice');
    assert.equal((await monitor.snapshot()).online.practice, 0);
    assert.equal(Object.values(store.data.sessions).find(session => session.sessionId === 'Learner')?.endReason, 'room-closed');
    await monitor.dispose();
    assert.equal((await monitor.snapshot()).online.owner, 0);
  }

  {
    const store = new MemoryStore(), { monitor } = createMonitor(store);
    monitor.start(input('Before outage'));
    await monitor.flush();
    store.unavailable = true;
    now += 15_000;
    assert.doesNotThrow(() => monitor.start(input('During outage')));
    monitor.end('arena-a', 'Before outage');
    let snapshot = await monitor.snapshot();
    assert.equal(snapshot.historyAvailable, false);
    assert.equal(snapshot.online.arena, 1, 'live presence stays correct while storage is unavailable');
    assert.equal(snapshot.totals.joins, 2, 'unpersisted sessions remain visible in local history');
    store.unavailable = false;
    snapshot = await monitor.snapshot();
    assert.equal(snapshot.historyAvailable, true, 'a later snapshot retries failed writes');
    assert.equal(Object.values(store.data.sessions).length, 2, 'recovery saves arrivals and departures lost during the outage');
    assert(Object.values(store.data.sessions).find(session => session.sessionId === 'Before outage')?.endedAt);
    await monitor.dispose();
  }

  {
    const { monitor } = createMonitor();
    const counts: number[] = [];
    monitor.onArenaJoin = (_session, count) => { counts.push(count); };
    monitor.start(input('First room player', 'room-one'));
    monitor.start(input('Second room player', 'room-two'));
    monitor.start(input('Joining the first player', 'room-one'));
    assert.deepEqual(counts, [1, 1, 2], 'join alerts count human rivals in that arena, not unrelated rooms');
    assert.equal((await monitor.snapshot()).online.arena, 3, 'dashboard presence still spans all live rooms');
    await monitor.dispose();
  }

  {
    const store = new MemoryStore();
    for (let i = 0; i < 10000; i++) {
      const session: PlayerSession = {
        id: `older:arena:session-${i}`, serverId: 'older', roomId: 'arena', sessionId: `session-${i}`,
        name: 'Previous visitor', owner: false, mode: 'arena', startedAt: now - 200_000 + i,
        lastSeenAt: now - 100_000 + i, endedAt: now - 100_000 + i, endReason: 'left',
      };
      store.data.sessions[session.id] = session;
    }
    store.data.subscriptions.phone = {
      id: 'phone', label: 'Owner phone', endpoint: 'https://push.example/owner',
      keys: { p256dh: 'test', auth: 'test' }, createdAt: now,
    };
    const { monitor } = createMonitor(store);
    monitor.start(input('Newest visitor'));
    let snapshot = await monitor.snapshot();
    assert.equal(snapshot.historyAvailable, true, 'capacity pruning happens before the validated store rejects an oversized history');
    assert.equal(snapshot.historyLimit, 9000);
    assert.equal(snapshot.historyTruncated, true, 'limited totals are never represented as complete thirty-day totals');
    assert.equal(Object.keys(store.data.sessions).length, 9000);
    assert(snapshot.active.some(session => session.sessionId === 'Newest visitor'));
    assert(Object.values(store.data.sessions).some(session => session.sessionId === 'Newest visitor'));
    assert.equal(store.data.subscriptions.phone.label, 'Owner phone', 'full player history cannot evict the notification registry');
    now += 5_000;
    monitor.start(input('A later visitor'));
    snapshot = await monitor.snapshot();
    assert.equal(snapshot.historyAvailable, true);
    assert(Object.values(store.data.sessions).some(session => session.sessionId === 'A later visitor'));
    assert.equal(Object.keys(store.data.sessions).length, 9000);
    assert(Buffer.byteLength(JSON.stringify(store.data)) < 4 * 1024 * 1024);
    await monitor.dispose();
  }

  {
    const store = new MemoryStore();
    const monitor = new PlayerMonitor(store, { now: () => now, serverId: 'bounded', heartbeatMs: 0,
      historyLimit: 3, historyBytes: 1600, log: () => {} });
    monitor.start(input('Still online'));
    for (let i = 0; i < 10; i++) {
      now += 1000;
      monitor.start(input(`Ended-${i}`)); monitor.end('arena-a', `Ended-${i}`);
    }
    let snapshot = await monitor.snapshot();
    assert.equal(snapshot.historyTruncated, true);
    assert.equal(snapshot.online.arena, 1, 'old active connections remain live even when detail history fills');
    assert.equal(Object.keys(store.data.sessions).length, 3);
    assert(Object.values(store.data.sessions).some(session => session.sessionId === 'Still online'));
    now += 1000;
    monitor.start(input('New after limit')); monitor.end('arena-a', 'New after limit');
    monitor.heartbeat();
    snapshot = await monitor.snapshot();
    assert(snapshot.recent.some(session => session.sessionId === 'New after limit'));
    assert(!snapshot.recent.some(session => session.sessionId === 'Ended-0'), 'pruned local rows are not resurrected by a later heartbeat');
    assert.equal(snapshot.historyTruncated, true);
    await monitor.dispose();
  }

  {
    const store = new MemoryStore();
    const monitor = new PlayerMonitor(store, { now: () => now, serverId: 'byte-bound', heartbeatMs: 0,
      historyBytes: 1024, log: () => {} });
    for (let i = 0; i < 8; i++) {
      now += 1000;
      const session = { ...input(`long-session-${i}`), name: 'A'.repeat(100), roomId: 'room-'.repeat(20) + i };
      monitor.start(session); monitor.end(session.roomId, session.sessionId);
    }
    const snapshot = await monitor.snapshot();
    assert(snapshot.totals.joins > 0 && snapshot.totals.joins < 8, 'byte limits are enforced independently from the record-count limit');
    assert(Buffer.byteLength(JSON.stringify(store.data.sessions)) <= 1024);
    assert.equal(snapshot.historyAvailable, true);
    assert.equal(snapshot.historyTruncated, true);
    assert(snapshot.recent.some(session => session.sessionId === 'long-session-7'));
    await monitor.dispose();
  }

  {
    const store = new MemoryStore(), { monitor } = createMonitor(store);
    await monitor.flush();
    // Emulate a device subscription written after an earlier monitoring snapshot.
    store.beforeUpdate = data => {
      data.subscriptions.concurrent = {
        id: 'concurrent', label: 'Owner phone', endpoint: 'https://push.example/owner',
        keys: { p256dh: 'test', auth: 'test' }, createdAt: now,
      };
    };
    monitor.start(input('A visitor'));
    await monitor.flush();
    assert.equal(store.data.subscriptions.concurrent.label, 'Owner phone', 'presence mutations preserve independently updated device subscriptions');
    await monitor.dispose();
  }

  {
    const store = new MemoryStore();
    const previous: PlayerSession = {
      id: 'old-server:old-room:unfinished', serverId: 'old-server', roomId: 'old-room',
      sessionId: 'unfinished', name: 'Disconnected during restart', mode: 'arena', owner: false,
      startedAt: now - 120_000, lastSeenAt: now - 30_000,
    };
    store.data.sessions[previous.id] = previous;
    const { monitor } = createMonitor(store, 'new-server');
    const snapshot = await monitor.snapshot();
    const ended = snapshot.recent.find(session => session.id === previous.id);
    assert.equal(ended?.endedAt, previous.lastSeenAt, 'a process interruption ends at the last known heartbeat, not a guessed departure time');
    assert.equal(ended?.endReason, 'interrupted');
    assert.equal(snapshot.online.arena, 0, 'previous process connections are never shown as currently online');
    assert.equal(snapshot.totals.departures, 1);
    assert.equal(snapshot.totals.completedSessions, 0, 'approximate interrupted durations do not contaminate the completed-session average');
    assert.equal(snapshot.totals.averageDurationSeconds, 0);
    await monitor.dispose();
  }

  {
    const store = new MemoryStore(), { monitor } = createMonitor(store);
    const old = { ...input('Expired'), id: 'old:room:expired', serverId: 'old', owner: false,
      startedAt: now - 40 * day, lastSeenAt: now - 35 * day, endedAt: now - 35 * day, endReason: 'left' };
    store.data.sessions[old.id] = old;
    for (let i = 0; i < 205; i++) {
      now++;
      monitor.start(input(`visitor-${i}`));
      monitor.end('arena-a', `visitor-${i}`);
    }
    const snapshot = await monitor.snapshot();
    assert.equal(snapshot.recent.length, 200, 'the owner view has a bounded recent-session list');
    assert.equal(snapshot.totals.joins, 205, 'summary totals include retained history beyond the recent list');
    assert.equal(Object.keys(store.data.sessions).length, 205, 'history is retained rather than truncated to the UI list');
    assert.equal(store.data.sessions[old.id], undefined, 'expired sessions are removed from persistence');
    await monitor.dispose();
  }

  {
    const store = new MemoryStore(), { monitor } = createMonitor(store, 'new-revision');
    await monitor.snapshot(); // Initial recovery has already completed.
    monitor.start(input('Still playing on this revision'));
    await monitor.flush();
    const previous: PlayerSession = {
      id: 'old-revision:old-room:late-heartbeat', serverId: 'old-revision', roomId: 'old-room',
      sessionId: 'late-heartbeat', name: 'Previous revision visitor', mode: 'arena', owner: false,
      startedAt: now - 120_000, lastSeenAt: now - 30_000,
    };
    // During a rollout, an old revision may overwrite its ended row with one last heartbeat.
    store.data.sessions[previous.id] = { ...previous };
    const snapshot = await monitor.snapshot();
    const interrupted = snapshot.recent.find(session => session.id === previous.id);
    assert.equal(interrupted?.endReason, 'interrupted', 'late foreign rows are never labeled Playing after initial recovery');
    assert.equal(interrupted?.endedAt, previous.lastSeenAt, 'the view uses the old process’s last-known activity, not the new process’s clock');
    assert.equal(snapshot.online.arena, 1);
    assert.equal(snapshot.active[0].sessionId, 'Still playing on this revision');
    assert.equal(snapshot.recent.find(session => session.sessionId === 'Still playing on this revision')?.endedAt, undefined, 'local active state remains authoritative');
    assert.equal(snapshot.totals.departures, 1);
    assert.equal(snapshot.totals.completedSessions, 0, 'a rolling interruption is not an ordinary completed-session duration');
    await monitor.flush();
    assert.equal(store.data.sessions[previous.id].endReason, 'interrupted', 'a snapshot queues durable repair of a late old-revision heartbeat');
    assert.equal(store.data.sessions[previous.id].endedAt, previous.lastSeenAt);

    now += 15_000;
    store.data.sessions[previous.id] = { ...previous, lastSeenAt: now - 5000 };
    monitor.heartbeat(); await monitor.flush();
    assert.equal(store.data.sessions[previous.id].endedAt, now - 5000, 'later writes normalize a foreign row reintroduced again');
    assert.equal(store.data.sessions[previous.id].endReason, 'interrupted');
    assert.equal(store.data.sessions['new-revision:arena-a:Still playing on this revision'].endedAt, undefined);
    monitor.end('arena-a', 'Still playing on this revision'); await monitor.flush();
    const repairedIdleWrites = store.updates;
    now += 30_000;
    monitor.heartbeat(); await monitor.snapshot(); await monitor.flush();
    assert.equal(store.updates, repairedIdleWrites, 'once foreign rows are repaired, idle polling and heartbeats do not keep rewriting storage');
    await monitor.dispose();
  }

  {
    const { monitor } = createMonitor(null);
    monitor.onArenaJoin = () => { throw new Error('Provider details must stay private'); };
    assert.doesNotThrow(() => monitor.start(input('Notification failure')));
    monitor.onArenaJoin = async () => { throw new Error('Provider details must stay private'); };
    assert.doesNotThrow(() => monitor.start(input('Async notification failure')));
    const snapshot = await monitor.snapshot();
    assert.equal(snapshot.online.arena, 2);
    assert.equal(snapshot.historyAvailable, false, 'memory-only presence is not advertised as durable history');
    await monitor.dispose();
    monitor.start(input('After shutdown'));
    assert.equal((await monitor.snapshot()).online.arena, 0, 'shutdown cannot resurrect an active connection');
  }

  await roomLifecycle();
  console.log('Player presence: session lifecycle, bot/preview exclusion, ownership, practice, persistence recovery, retention and notifications passed.');
}

type Handler = (client: Client, message: unknown) => void;
class ObservedRoom extends GameRoom {
  constructor(private readonly tracker: PlayerMonitor, id: string) {
    super(); this.autoDispose = false; this.setPatchRate(0); this.roomId = id;
  }
  protected get presenceMonitor(): PlayerMonitor { return this.tracker; }
  protected async configureArena(): Promise<void> {
    this.setState(new GameState(0));
    this.state.botFill = 4;
    this.state.setTurbines('off'); this.state.weaponsOn = this.state.surgesOn = this.state.trafficHits = false;
  }
  setSimulationInterval(): void { /* Individual state transitions are exercised explicitly. */ }
  receive(type: string, client: Client, message: unknown): void {
    (this as unknown as { onMessageHandlers: Record<string, Handler> }).onMessageHandlers[type](client, message);
  }
  cleanup(): void { this.onDispose(); this.clock.stop(); this.clock.clear(); }
}

class ObservedTutorial extends TutorialRoom {
  reconnectAllowed = true;
  constructor(private readonly tracker: PlayerMonitor, id: string) {
    super(); this.autoDispose = false; this.setPatchRate(0); this.roomId = id;
  }
  protected get presenceMonitor(): PlayerMonitor { return this.tracker; }
  setSimulationInterval(): void { /* No background simulation is needed for presence assertions. */ }
  async setPrivate(): Promise<void> { /* Matchmaker persistence is outside this unit fixture. */ }
  async lock(): Promise<void> { /* Matchmaker persistence is outside this unit fixture. */ }
  allowReconnection(client: Client): ReturnType<TutorialRoom['allowReconnection']> {
    const deferred = new Deferred<Client>();
    if (this.reconnectAllowed) deferred.resolve(client);
    else deferred.reject(new Error('The reconnection window expired'));
    return deferred;
  }
  cleanup(): void { this.onDispose(); this.clock.stop(); this.clock.clear(); }
}

function browserClient(sessionId: string, auth: unknown = undefined): Client {
  return { sessionId, auth, send: () => {}, leave: () => {} } as unknown as Client;
}

async function roomLifecycle(): Promise<void> {
  const { monitor, events } = createMonitor();
  const alerts: string[] = [];
  monitor.onArenaJoin = session => { alerts.push(session.name); };
  const room = new ObservedRoom(monitor, 'real-room');
  await room.onCreate();
  const viewer = browserClient('viewer');
  room.onJoin(viewer, { spectator: true });
  assert(room.state.players.size >= 4, 'the ordinary preview contains server bots');
  assert([...room.state.players.values()].every(player => player.isBot));
  assert.equal((await monitor.snapshot()).totals.joins, 0, 'preview connections and its bot population are not human joins');
  room.receive('joinArena', viewer, { name: '' });
  room.receive('joinArena', viewer, { name: 'pilot@example.org' });
  assert.equal((await monitor.snapshot()).online.arena, 0, 'an invalid Play request does not become a human player');
  room.receive('joinArena', viewer, { name: 'Visitor' });
  room.receive('joinArena', viewer, { name: 'Duplicate' });
  assert.equal((await monitor.snapshot()).online.arena, 1);
  assert.deepEqual(alerts, ['Visitor']);
  assert.equal((await monitor.snapshot()).totals.joins, 1, 'duplicate Play messages cannot manufacture arrivals');
  room.receive('updateName', viewer, { name: '<New>\nname' });
  room.receive('updateName', viewer, { name: '202-555-0148' });
  room.receive('updateName', viewer, { name: 'pilot@example.org' });
  assert.equal((await monitor.snapshot()).active[0].name, 'Newname');
  assert.equal(room.state.players.get('viewer')?.name, 'Newname');
  const player = room.state.players.get('viewer')!;
  for (let i = 0; i < 3; i++) {
    now += 3_000;
    knockOutWithGems(room.state, player, now);
    room.state.spawn(player, now + 2_000);
  }
  assert.equal((await monitor.snapshot()).totals.joins, 1, 'ordinary knockouts and respawns do not change connection history');
  const forged = browserClient('forged');
  forged.auth = room.onAuth(forged, { owner: true });
  const forgedOptions = { playerName: 'pilot@example.org', owner: true };
  room.onJoin(forged, forgedOptions);
  assert.match(alerts[1], /^Player \d+$/, 'legacy names are screened before notifications');
  assert.equal((await monitor.snapshot()).online.owner, 0, 'client-supplied owner flags cannot suppress counts or alerts');
  const owner = browserClient('owner', { owner: true });
  room.onJoin(owner, { name: 'Drew' });
  assert.equal((await monitor.snapshot()).online.owner, 1);
  assert.equal(alerts.length, 2, 'authenticated owner joins do not create owner alerts');
  room.onLeave(viewer);
  room.onLeave(viewer);
  assert.doesNotMatch(JSON.stringify(await monitor.snapshot()), /pilot@example|202-555/);
  assert.equal((await monitor.snapshot()).totals.departures, 1);
  const previewOnly = browserClient('preview-only');
  room.onJoin(previewOnly, { spectator: true }); room.onLeave(previewOnly);
  assert.equal((await monitor.snapshot()).totals.joins, 2);
  room.cleanup();
  assert.deepEqual((await monitor.snapshot()).online, { arena: 0, practice: 0, owner: 0 });

  const tutorial = new ObservedTutorial(monitor, 'private-room');
  const token = 'a'.repeat(64), learner = browserClient('learner');
  await tutorial.onCreate({ token });
  assert.equal(tutorial.onAuth(learner, { token: 'b'.repeat(64) }), false, 'private tutorial authorization remains intact');
  learner.auth = tutorial.onAuth(learner, { token });
  tutorial.onJoin(learner, { name: 'pilot@example.org' });
  assert.match(tutorial.state.players.get('learner')?.name ?? '', /^Player \d+$/);
  let snapshot = await monitor.snapshot();
  assert.equal(snapshot.online.practice, 1);
  assert.equal(snapshot.online.arena, 0);
  assert.equal(alerts.length, 2, 'practice never sends public-player alerts');
  const joins = snapshot.totals.joins;
  await tutorial.onLeave(learner, false);
  snapshot = await monitor.snapshot();
  assert.equal(snapshot.online.practice, 1, 'brief tutorial transport reconnection retains presence');
  assert.equal(snapshot.totals.joins, joins);
  tutorial.reconnectAllowed = false;
  await tutorial.onLeave(learner, false);
  assert.equal((await monitor.snapshot()).online.practice, 0);
  tutorial.cleanup();
  assert.doesNotMatch(JSON.stringify(events), /pilot@example|202-555/, 'rejected names stay out of the event log');
  await monitor.dispose();
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
