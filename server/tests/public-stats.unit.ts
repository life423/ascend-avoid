import assert from 'node:assert/strict';
import { PlayerMonitor, calendarDay } from '../owner/monitor.js';
import { emptyMonitorData, validateMonitorData } from '../owner/store.js';
import type { MonitorData, MonitorStore } from '../owner/types.js';

class MemoryStore implements MonitorStore {
  data: MonitorData = emptyMonitorData();
  async read(): Promise<MonitorData> { return structuredClone(this.data); }
  async update(change: (data: MonitorData) => void): Promise<MonitorData> {
    const latest = structuredClone(this.data);
    change(latest);
    this.data = validateMonitorData(latest);
    return structuredClone(this.data);
  }
}

const minute = 60_000;
async function main(): Promise<void> {
  // Chicago is UTC-6 in December: local midnight on 18 Dec is 06:00 UTC.
  const midnight = Date.UTC(2026, 11, 18, 6);
  assert.deepEqual(calendarDay(midnight + 1, 'America/Chicago'), { start: midnight, date: '2026-12-18' });
  assert.deepEqual(calendarDay(midnight - 1, 'America/Chicago'), { start: midnight - 24 * 60 * minute, date: '2026-12-17' });
  // Summer time is UTC-5.
  assert.equal(calendarDay(Date.UTC(2026, 6, 4, 12), 'America/Chicago').start, Date.UTC(2026, 6, 4, 5));

  let now = midnight - 30 * minute; // 23:30 the evening before
  const store = new MemoryStore();
  const monitor = new PlayerMonitor(store, { now: () => now, serverId: 'stats-server', heartbeatMs: 0, log: () => {} });
  const join = (sessionId: string, mode: 'arena' | 'practice' = 'arena', owner = false) =>
    monitor.start({ roomId: 'room-a', sessionId, name: `Name ${sessionId}`, mode, owner });

  join('late-night'); // started yesterday, still playing after midnight: counts today
  join('yesterday-only');
  now += 10 * minute;
  monitor.end('room-a', 'yesterday-only');
  now = midnight + 60 * minute;
  join('a'); join('b'); join('owner', 'arena', true); join('learner', 'practice');
  const peakAt = now;
  now += 5 * minute;
  monitor.end('room-a', 'a');
  now += 5 * minute;
  join('c');
  await monitor.flush();

  const stats = monitor.publicStats('America/Chicago');
  assert.equal(stats.date, '2026-12-18');
  assert.deepEqual(stats.online, { humans: 4, arena: 3, practice: 1 }, 'bots never register and the owner is never counted');
  assert.equal(stats.peakToday.humans, 4, 'late-night, a, b and learner overlapped; the owner is excluded');
  assert.equal(stats.peakToday.at, peakAt);
  assert.equal(stats.peakToday.arena, 3);
  assert.equal(stats.historyAvailable, true);
  const text = JSON.stringify(stats);
  for (const secret of ['Name', 'room-a', 'late-night', 'stats-server']) assert.ok(!text.includes(secret), `public stats must not reveal ${secret}`);

  // A departure and an arrival at the same moment is a hand-over, not two players at once.
  now += minute;
  monitor.end('room-a', 'b'); join('d');
  assert.equal(monitor.publicStats('America/Chicago').peakToday.humans, 4);

  // A restarted server reads today's earlier sessions from stored history.
  await monitor.dispose();
  now += minute;
  const restarted = new PlayerMonitor(store, { now: () => now, serverId: 'stats-server-2', heartbeatMs: 0, log: () => {} });
  await restarted.flush();
  const after = restarted.publicStats('America/Chicago');
  assert.equal(after.online.humans, 0);
  assert.equal(after.peakToday.humans, 4, 'the peak survives a deploy');
  await restarted.dispose();

  // Without storage the peak only covers this process, and the response says so.
  const memoryOnly = new PlayerMonitor(null, { now: () => now, heartbeatMs: 0, log: () => {} });
  assert.equal(memoryOnly.publicStats('America/Chicago').historyAvailable, false);
  await memoryOnly.dispose();
  console.log('public stats: ok');
}

void main().catch(error => { console.error(error); process.exit(1); });
