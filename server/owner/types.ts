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

export interface MonitorData {
  version: 1;
  historyTruncated?: boolean;
  sessions: Record<string, PlayerSession>;
  subscriptions: Record<string, OwnerSubscription>;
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
