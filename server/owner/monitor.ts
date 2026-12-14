import { randomUUID } from 'node:crypto';
import logger from '../utils/logger';
import { createMonitorStore } from './store';
import type { MonitorData, MonitorSnapshot, MonitorStore, PlayerSession, SessionMode } from './types';

const RETENTION_DAYS = 30;
export const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;
const MAX_HISTORY_SESSIONS = 9000;
const MAX_HISTORY_BYTES = 3 * 1024 * 1024;
const IDLE_RETENTION_SWEEP_MS = 60 * 60 * 1000;

export interface StartPlayerSession {
  roomId: string;
  sessionId: string;
  name: string;
  mode: SessionMode;
  owner?: boolean;
}

interface MonitorOptions {
  now?: () => number;
  serverId?: string;
  /** Zero disables the automatic clock for isolated lifecycle tests. */
  heartbeatMs?: number;
  historyLimit?: number;
  historyBytes?: number;
  log?: (event: Record<string, unknown>) => void;
}

/** Server-owned connection history. A session is a browser connection, not a unique person. */
export class PlayerMonitor {
  readonly serverId: string;
  readonly serverStartedAt: number;
  onArenaJoin?: (session: PlayerSession, otherPlayers: number) => void | Promise<void>;
  private readonly now: () => number;
  private readonly log: (event: Record<string, unknown>) => void;
  private readonly active = new Map<string, PlayerSession>();
  private readonly local = new Map<string, PlayerSession>();
  private readonly history = new Map<string, PlayerSession>();
  private pending: Promise<void> = Promise.resolve();
  private queued = false;
  private revision = 0;
  private savedRevision = -1;
  private lastPersistAt = 0;
  private recovered = false;
  private historyAvailable = false;
  private historyTruncated = false;
  private readonly historyLimit: number;
  private readonly historyBytes: number;
  private readonly sessionRevisions = new Map<string, number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(private readonly store: MonitorStore | null, options: MonitorOptions = {}) {
    this.now = options.now ?? Date.now;
    this.log = options.log ?? (event => logger.info('player_presence', JSON.stringify(event)));
    this.serverId = options.serverId ?? randomUUID();
    this.serverStartedAt = this.now();
    this.historyLimit = Math.min(MAX_HISTORY_SESSIONS, Math.max(1, options.historyLimit ?? MAX_HISTORY_SESSIONS));
    this.historyBytes = Math.min(MAX_HISTORY_BYTES, Math.max(512, options.historyBytes ?? MAX_HISTORY_BYTES));
    this.queuePersist();
    const interval = options.heartbeatMs ?? 30_000;
    if (interval > 0) {
      this.timer = setInterval(() => this.heartbeat(), interval);
      this.timer.unref();
    }
  }

  private id(roomId: string, sessionId: string): string {
    return `${this.serverId}:${roomId}:${sessionId}`;
  }

  start(input: StartPlayerSession): void {
    if (this.disposed) return;
    const id = this.id(input.roomId, input.sessionId);
    // A repeated join message or reconnection of the same logical session is not a new arrival.
    if (this.local.has(id)) return;
    const at = this.now();
    const session: PlayerSession = {
      id, serverId: this.serverId, roomId: input.roomId, sessionId: input.sessionId,
      name: input.name, mode: input.mode, owner: input.owner === true,
      startedAt: at, lastSeenAt: at,
    };
    this.active.set(id, session);
    this.local.set(id, session);
    this.changed('joined', session);
    if (session.mode === 'arena' && !session.owner && this.onArenaJoin) {
      const count = [...this.active.values()].filter(player => player.roomId === session.roomId && player.mode === 'arena' && !player.owner).length;
      try {
        // A notification provider is never awaited by the game room.
        void Promise.resolve(this.onArenaJoin({ ...session }, count)).catch(() => {
          logger.warn('Player notification delivery failed');
        });
      } catch {
        logger.warn('Player notification delivery failed');
      }
    }
  }

  end(roomId: string, sessionId: string, reason = 'left'): void {
    const id = this.id(roomId, sessionId), session = this.active.get(id);
    if (!session) return;
    const at = Math.max(session.lastSeenAt, this.now());
    session.lastSeenAt = at;
    session.endedAt = at;
    session.endReason = reason;
    this.active.delete(id);
    this.changed('left', session);
  }

  rename(roomId: string, sessionId: string, name: string): void {
    const session = this.active.get(this.id(roomId, sessionId));
    if (!session || !name || session.name === name) return;
    session.name = name;
    session.lastSeenAt = Math.max(session.lastSeenAt, this.now());
    this.changed('renamed', session);
  }

  closeRoom(roomId: string): void {
    for (const session of this.active.values()) {
      if (session.roomId === roomId) this.end(roomId, session.sessionId, 'room-closed');
    }
  }

  /** An alive server connection supplies the last-known bound if a process stops abruptly. */
  heartbeat(): void {
    if (this.disposed) return;
    const at = this.now();
    for (const session of this.active.values()) session.lastSeenAt = Math.max(session.lastSeenAt, at);
    if (this.active.size) {
      this.revision++;
      for (const id of this.local.keys()) {
        if (this.active.has(id)) this.sessionRevisions.set(id, this.revision);
      }
    }
    this.pruneLocal(at);
    // An empty arena needs only an hourly retention sweep, not a write every 30 seconds.
    if (this.active.size || !this.recovered || this.savedRevision < this.revision
      || at - this.lastPersistAt >= IDLE_RETENTION_SWEEP_MS) this.queuePersist();
  }

  private changed(event: string, session: PlayerSession): void {
    this.revision++;
    this.local.set(session.id, session);
    this.sessionRevisions.set(session.id, this.revision);
    try { this.log({ event, ...session }); } catch { /* Logging cannot interrupt play. */ }
    this.pruneLocal(this.now());
    this.queuePersist();
  }

  private pruneLocal(at: number): void {
    const cutoff = at - RETENTION_MS;
    for (const [id, session] of this.local) {
      if (session.endedAt !== undefined && session.endedAt < cutoff) {
        this.local.delete(id);
        this.sessionRevisions.delete(id);
      }
    }
    for (const [id, session] of this.history) {
      if ((session.endedAt ?? session.lastSeenAt) < cutoff) this.history.delete(id);
    }
    if (this.local.size > this.historyLimit) {
      const kept = new Set(this.retainDetails([...this.local.values()], new Set(this.active.keys())).map(session => session.id));
      for (const id of this.local.keys()) {
        if (!kept.has(id)) { this.local.delete(id); this.sessionRevisions.delete(id); }
      }
      this.historyTruncated = true;
    }
  }

  /** Reserve space for the push registry even when a promotion brings a large session history. */
  private retainDetails(sessions: PlayerSession[], activeIds: Set<string>): PlayerSession[] {
    sessions.sort((a, b) => Number(activeIds.has(b.id)) - Number(activeIds.has(a.id))
      || (b.endedAt ?? b.lastSeenAt) - (a.endedAt ?? a.lastSeenAt)
      || b.startedAt - a.startedAt || a.id.localeCompare(b.id));
    const kept: PlayerSession[] = [];
    let bytes = 2;
    for (const session of sessions) {
      const size = Buffer.byteLength(JSON.stringify(session)) + Buffer.byteLength(JSON.stringify(session.id)) + 2;
      if (kept.length >= this.historyLimit || bytes + size > this.historyBytes) continue;
      kept.push(session);
      bytes += size;
    }
    return kept;
  }

  private queuePersist(): void {
    if (!this.store || this.queued) return;
    this.queued = true;
    this.pending = this.pending.then(async () => {
      this.queued = false;
      await this.persistOnce();
    });
  }

  private async persistOnce(): Promise<void> {
    if (!this.store) return;
    const revision = this.revision, at = this.now();
    this.pruneLocal(at);
    const sessions = [...this.local.values()].map(session => ({ ...session }));
    const versions = new Map(this.sessionRevisions);
    const activeIds = new Set(this.active.keys()), wasTruncated = this.historyTruncated;
    try {
      const data = await this.store.update(latest => {
        if (latest.nameReports) latest.nameReports = latest.nameReports.filter(r => r.createdAt > at - RETENTION_MS);
        // An older revision can write another heartbeat after this process starts.
        // This single-replica monitor never treats another process's rows as live.
        for (const [id, session] of Object.entries(latest.sessions)) {
          if (this.foreignUnfinished(session)) latest.sessions[id] = this.interrupted(session);
        }
        for (const [id, session] of Object.entries(latest.sessions)) {
          if ((session.endedAt ?? session.lastSeenAt) < at - RETENTION_MS) delete latest.sessions[id];
        }
        // Mutate only sessions, preserving concurrent subscription and other-server updates.
        for (const session of sessions) latest.sessions[session.id] = { ...session };
        const details = this.retainDetails(Object.values(latest.sessions), activeIds);
        const keep = new Set(details.map(session => session.id));
        for (const id of Object.keys(latest.sessions)) {
          if (!keep.has(id)) { delete latest.sessions[id]; latest.historyTruncated = true; }
        }
        if (wasTruncated) latest.historyTruncated = true;
      });
      this.remember(data);
      for (const session of sessions) {
        // A newer live update during this write must survive for the next queued mutation.
        if (!data.sessions[session.id] && this.sessionRevisions.get(session.id) === versions.get(session.id)) {
          this.local.delete(session.id);
          this.sessionRevisions.delete(session.id);
        }
      }
      this.savedRevision = Math.max(this.savedRevision, revision);
      this.lastPersistAt = at;
      this.recovered = true;
      this.historyAvailable = true;
    } catch {
      this.historyAvailable = false;
      logger.warn('Player history storage unavailable; current connections remain tracked');
    }
  }

  private foreignUnfinished(session: PlayerSession): boolean {
    return session.serverId !== this.serverId && session.endedAt === undefined;
  }

  private interrupted(session: PlayerSession): PlayerSession {
    // No final disconnect receipt exists; retain only the last-known time bound.
    return { ...session, endedAt: Math.max(session.startedAt, session.lastSeenAt), endReason: 'interrupted' };
  }

  /** Returns whether a late write from another revision needs persistence repair. */
  private remember(data: MonitorData): boolean {
    let repair = false;
    this.historyTruncated ||= data.historyTruncated === true;
    this.history.clear();
    for (const session of Object.values(data.sessions)) {
      const foreign = this.foreignUnfinished(session);
      repair ||= foreign;
      this.history.set(session.id, foreign ? this.interrupted(session) : { ...session });
    }
    return repair;
  }

  /** Await outstanding writes, retrying a previous storage failure once per call. */
  async flush(): Promise<void> {
    if (this.store && (!this.recovered || this.savedRevision < this.revision)) this.queuePersist();
    for (;;) {
      const pending = this.pending;
      await pending;
      if (pending === this.pending) break;
    }
  }

  async snapshot(): Promise<MonitorSnapshot> {
    await this.flush();
    if (this.store) {
      try {
        if (this.remember(await this.store.read())) this.queuePersist();
        this.historyAvailable = this.recovered && this.savedRevision >= this.revision;
      } catch {
        this.historyAvailable = false;
      }
    }
    const cutoff = this.now() - RETENTION_MS;
    this.pruneLocal(this.now());
    const sessions = new Map(this.history);
    for (const [id, session] of this.local) sessions.set(id, session);
    const candidates = [...sessions.values()].filter(session => session.endedAt === undefined || session.endedAt >= cutoff);
    const retained = this.retainDetails(candidates, new Set(this.active.keys()));
    this.historyTruncated ||= retained.length < candidates.length;
    const others = retained.filter(session => !session.owner);
    const departed = others.filter(session => session.endedAt !== undefined && session.endedAt >= cutoff);
    const completed = departed.filter(session => session.endReason !== 'interrupted');
    const duration = completed.reduce((sum, session) => sum + Math.max(0, (session.endedAt ?? session.startedAt) - session.startedAt), 0);
    const active = [...this.active.values()].map(session => ({ ...session }));
    return {
      serverStartedAt: this.serverStartedAt,
      retentionDays: RETENTION_DAYS,
      historyLimit: this.historyLimit,
      historyTruncated: this.historyTruncated,
      historyAvailable: this.historyAvailable,
      online: {
        arena: active.filter(session => session.mode === 'arena' && !session.owner).length,
        practice: active.filter(session => session.mode === 'practice' && !session.owner).length,
        owner: active.filter(session => session.owner).length,
      },
      totals: {
        joins: others.filter(session => session.startedAt >= cutoff).length,
        departures: departed.length,
        completedSessions: completed.length,
        averageDurationSeconds: completed.length ? Math.round(duration / completed.length / 1000) : 0,
      },
      active,
      recent: retained.sort((a, b) => b.startedAt - a.startedAt || a.id.localeCompare(b.id)).slice(0, 200).map(session => ({ ...session })),
    };
  }

  async dispose(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const session of this.active.values()) this.end(session.roomId, session.sessionId, 'server-shutdown');
    this.disposed = true;
    await this.flush();
  }
}

// All owner endpoints and notification delivery share this instance's update mutex.
export const ownerMonitorStore = createMonitorStore();
export const playerMonitor = new PlayerMonitor(ownerMonitorStore);
