import type { ReportReason } from '../game/nameReports';

export type SessionMode = 'arena' | 'practice';

export interface PlayerSession {
  id: string;
  serverId: string;
  roomId: string;
  sessionId: string;
  name: string;
  mode: SessionMode;
  owner: boolean;
  startedAt: number;
  lastSeenAt: number;
  endedAt?: number;
  endReason?: string;
}

export interface OwnerSubscription {
  id: string;
  label: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: number;
  lastSuccessAt?: number;
}

/** Private native device credentials. Never return tokens or hashes in dashboard data. */
export interface NativeOwnerSubscription {
  id: string;
  label: string;
  token: string;
  deviceSecretHash: string;
  createdAt: number;
  lastSuccessAt?: number;
}

export interface NameReport {
  id: string;
  roomId: string;
  sessionId: string;
  name: string;
  reason: ReportReason;
  createdAt: number;
  restricted: boolean;
}

export interface MonitorData {
  version: 1;
  historyTruncated?: boolean;
  sessions: Record<string, PlayerSession>;
  subscriptions: Record<string, OwnerSubscription>;
  nativeSubscriptions?: Record<string, NativeOwnerSubscription>;
  nameReports?: NameReport[];
}

export interface MonitorStore {
  read(): Promise<MonitorData>;
  update(change: (data: MonitorData) => void): Promise<MonitorData>;
}

export interface MonitorSnapshot {
  serverStartedAt: number;
  retentionDays: number;
  historyAvailable: boolean;
  historyLimit?: number;
  historyTruncated?: boolean;
  online: { arena: number; practice: number; owner: number };
  totals: { joins: number; departures: number; completedSessions: number; averageDurationSeconds: number };
  active: PlayerSession[];
  recent: PlayerSession[];
}
