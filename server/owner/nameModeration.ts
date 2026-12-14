import { randomUUID } from 'node:crypto';
import { nameKey, type ReportResult } from '../game/nameReports';
import type { MonitorData, MonitorStore, NameReport } from './types';
import { RETENTION_MS } from './monitor';
import { MAX_NAME_REPORTS } from './store';

const current = (data: MonitorData) => (data.nameReports ?? []).filter(r => r.createdAt > Date.now() - RETENTION_MS);

/** One store and one set of live rooms per server. Never wait on storage in the game loop. */
class NameModeration {
  private restrictions = new Map<string, number>();
  private listeners = new Set<() => void>();
  private loaded = false;
  constructor(private store: MonitorStore) {}

  private sync(data: MonitorData): void {
    this.loaded = true;
    this.restrictions = new Map(current(data).filter(r => r.restricted).map(r => [nameKey(r.name), r.createdAt + RETENTION_MS]));
    for (const change of this.listeners) change();
  }

  async watch(change: () => void): Promise<() => void> {
    if (!this.loaded) {
      try { this.sync(await this.store.read()); }
      catch { /* Retry with a later room or dashboard load. Keep gameplay available. */ }
    }
    this.listeners.add(change);
    return () => this.listeners.delete(change);
  }

  restricted(name: string): boolean {
    return (this.restrictions.get(nameKey(name)) ?? 0) > Date.now();
  }

  async list(): Promise<NameReport[]> {
    const data = await this.store.read();
    if (!this.loaded) this.sync(data);
    return current(data);
  }

  async report(target: Pick<NameReport, 'roomId' | 'sessionId' | 'name' | 'reason'>): Promise<ReportResult> {
    const entry = { ...target, id: randomUUID(), createdAt: Date.now(), restricted: false };
    const duplicate = (r: NameReport) => r.roomId === target.roomId && r.sessionId === target.sessionId && r.name === target.name;
    const data = await this.store.update(latest => {
      const reports = current(latest);
      if (!reports.some(duplicate) && reports.length < MAX_NAME_REPORTS) reports.unshift(entry);
      latest.nameReports = reports;
    });
    return data.nameReports?.some(duplicate) ? 'sent' : 'unavailable';
  }

  async review(id: string, action: 'restrict' | 'dismiss'): Promise<boolean> {
    let found = false;
    const data = await this.store.update(latest => {
      const reports = current(latest);
      const report = reports.find(r => r.id === id);
      found = !!report;
      if (!report) return;
      if (action === 'restrict') {
        report.restricted = true;
        latest.nameReports = reports.filter(r => r === report || nameKey(r.name) !== nameKey(report.name));
      } else latest.nameReports = reports.filter(r => r.id !== id);
    });
    this.sync(data);
    return found;
  }
}

const services = new WeakMap<MonitorStore, NameModeration>();
export function moderationFor(store: MonitorStore | null): NameModeration | undefined {
  if (!store) return;
  let service = services.get(store);
  if (!service) { service = new NameModeration(store); services.set(store, service); }
  return service;
}
