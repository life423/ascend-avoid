import { randomUUID } from 'node:crypto';
import { chmod, mkdir, open, readFile, rename, unlink, stat } from 'node:fs/promises';
import path from 'node:path';
import { reportReasons, type ReportReason } from '../game/nameReports';
import type { MonitorData, MonitorStore, OwnerSubscription, PlayerSession } from './types';

export const MAX_MONITOR_BYTES = 4 * 1024 * 1024;
const MAX_SESSIONS = 10000;
const MAX_DEVICES = 10;
export const MAX_NAME_REPORTS = 200;
const CACHE_MS = 5000;
const REQUEST_MS = 10000;
const RETRIES = 5;
const own = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max = 200, empty = false): value is string => typeof value === 'string' && value.length <= max && (empty || value.length > 0);
const time = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const invalid = (): never => { throw new Error('Invalid private player history data.'); };

export function emptyMonitorData(): MonitorData {
  return { version: 1, sessions: Object.create(null) as Record<string, PlayerSession>, subscriptions: Object.create(null) as Record<string, OwnerSubscription> };
}

/** Validate and copy persisted data; never trust a JSON object's inherited keys. */
export function validateMonitorData(value: unknown): MonitorData {
  if (!record(value) || value.version !== 1 || !record(value.sessions) || !record(value.subscriptions)
    || (own(value, 'historyTruncated') && typeof value.historyTruncated !== 'boolean')) return invalid();
  if (own(value, 'nativeSubscriptions') && !record(value.nativeSubscriptions)) return invalid();
  const nativeSubscriptions = (value.nativeSubscriptions || {}) as Record<string, unknown>;
  if (Object.keys(value.sessions).length > MAX_SESSIONS
    || Object.keys(value.subscriptions).length + Object.keys(nativeSubscriptions).length > MAX_DEVICES) return invalid();
  const result = emptyMonitorData();
  if (own(value, 'nameReports')) {
    if (!Array.isArray(value.nameReports) || value.nameReports.length > MAX_NAME_REPORTS) return invalid();
    result.nameReports = value.nameReports.map(item => {
      if (!record(item) || !text(item.id, 64) || !text(item.sessionId, 128) || !text(item.roomId, 128)
        || !text(item.name, 80) || !time(item.createdAt) || typeof item.restricted !== 'boolean'
        || !reportReasons.includes(item.reason as ReportReason)) return invalid();
      return { id: item.id, roomId: item.roomId, sessionId: item.sessionId, name: item.name,
        reason: item.reason as ReportReason, createdAt: item.createdAt, restricted: item.restricted };
    });
  }
  if (own(value, 'historyTruncated')) result.historyTruncated = value.historyTruncated as boolean;
  for (const [id, item] of Object.entries(value.sessions)) {
    if (!text(id) || ['__proto__', 'constructor', 'prototype'].includes(id) || !record(item) || item.id !== id
      || !text(item.serverId) || !text(item.roomId) || !text(item.sessionId) || !text(item.name, 100, true)
      || (item.mode !== 'arena' && item.mode !== 'practice') || typeof item.owner !== 'boolean'
      || !time(item.startedAt) || !time(item.lastSeenAt)
      || (own(item, 'endedAt') && !time(item.endedAt)) || (own(item, 'endReason') && !text(item.endReason, 100, true))) return invalid();
    result.sessions[id] = {
      id, serverId: item.serverId, roomId: item.roomId, sessionId: item.sessionId, name: item.name,
      mode: item.mode, owner: item.owner, startedAt: item.startedAt, lastSeenAt: item.lastSeenAt,
      ...(own(item, 'endedAt') ? { endedAt: item.endedAt as number } : {}),
      ...(own(item, 'endReason') ? { endReason: item.endReason as string } : {}),
    };
  }
  for (const [id, item] of Object.entries(value.subscriptions)) {
    if (!text(id) || ['__proto__', 'constructor', 'prototype'].includes(id) || !record(item) || item.id !== id
      || !text(item.label, 60, true) || !text(item.endpoint, 4096) || !record(item.keys)
      || !text(item.keys.p256dh, 128) || !text(item.keys.auth, 128) || !time(item.createdAt)
      || (own(item, 'lastSuccessAt') && !time(item.lastSuccessAt))) return invalid();
    try {
      const endpoint = new URL(item.endpoint);
      if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.hash) return invalid();
    } catch { return invalid(); }
    result.subscriptions[id] = { id, label: item.label, endpoint: item.endpoint,
      keys: { p256dh: item.keys.p256dh, auth: item.keys.auth }, createdAt: item.createdAt,
      ...(own(item, 'lastSuccessAt') ? { lastSuccessAt: item.lastSuccessAt as number } : {}) };
  }
  if (own(value, 'nativeSubscriptions')) result.nativeSubscriptions = {};
  const tokens = new Set<string>();
  for (const [id, item] of Object.entries(nativeSubscriptions)) {
    if (!/^[a-f0-9]{64}$/.test(id) || own(value.subscriptions, id) || !record(item) || item.id !== id
      || !text(item.label, 60, true) || !text(item.token, 4096) || !/^[A-Za-z0-9_:-]{20,4096}$/.test(item.token)
      || !text(item.deviceSecretHash, 64) || !/^[a-f0-9]{64}$/.test(item.deviceSecretHash)
      || !time(item.createdAt) || (own(item, 'lastSuccessAt') && !time(item.lastSuccessAt))
      || tokens.has(item.token)) return invalid();
    tokens.add(item.token);
    (result.nativeSubscriptions as NonNullable<MonitorData['nativeSubscriptions']>)[id] = {
      id, label: item.label, token: item.token, deviceSecretHash: item.deviceSecretHash, createdAt: item.createdAt,
      ...(own(item, 'lastSuccessAt') ? { lastSuccessAt: item.lastSuccessAt as number } : {}),
    };
  }
  if (Buffer.byteLength(JSON.stringify(result)) > MAX_MONITOR_BYTES) return invalid();
  return result;
}

function decode(body: string): MonitorData {
  if (Buffer.byteLength(body) > MAX_MONITOR_BYTES) return invalid();
  try { return validateMonitorData(JSON.parse(body)); }
  catch { return invalid(); }
}

class Conflict extends Error {}
type Loaded = { data: MonitorData; etag?: string };

abstract class SerialMonitorStore implements MonitorStore {
  private queue: Promise<unknown> = Promise.resolve();
  private cache: { data: MonitorData; at: number } | null = null;
  constructor(protected readonly now: () => number = Date.now) {}
  protected abstract load(): Promise<Loaded>;
  protected abstract save(data: MonitorData, etag?: string): Promise<void>;
  private serial<T>(action: () => Promise<T>): Promise<T> {
    const work = this.queue.then(action);
    this.queue = work.catch(() => {});
    return work;
  }
  read(): Promise<MonitorData> {
    return this.serial(async () => {
      const now = this.now();
      if (!this.cache || now < this.cache.at || now - this.cache.at >= CACHE_MS) {
        this.cache = { data: (await this.load()).data, at: now };
      }
      return structuredClone(this.cache.data);
    });
  }
  /** The mutator may run again after a concurrent writer; keep it side-effect free. */
  update(change: (data: MonitorData) => void): Promise<MonitorData> {
    return this.serial(async () => {
      this.cache = null;
      for (let attempt = 0; attempt < RETRIES; attempt++) {
        const loaded = await this.load();
        const changed = structuredClone(loaded.data);
        change(changed);
        const data = validateMonitorData(changed);
        try {
          await this.save(data, loaded.etag);
          this.cache = { data, at: this.now() };
          return structuredClone(data);
        } catch (error) {
          if (!(error instanceof Conflict)) throw error;
        }
      }
      throw new Error('Private player history is busy. Please retry.');
    });
  }
}

/** Explicit development-only persistence. Production always uses private Azure storage. */
export class FileMonitorStore extends SerialMonitorStore {
  constructor(private readonly filename: string, now?: () => number) { super(now); }
  protected async load(): Promise<Loaded> {
    try {
      if ((await stat(this.filename)).size > MAX_MONITOR_BYTES) return invalid();
      return { data: decode(await readFile(this.filename, 'utf8')) };
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { data: emptyMonitorData() };
      throw error;
    }
  }
  protected async save(data: MonitorData): Promise<void> {
    await mkdir(path.dirname(this.filename), { recursive: true, mode: 0o700 });
    const temporary = `${this.filename}.${randomUUID()}.tmp`;
    let handle;
    try {
      handle = await open(temporary, 'wx', 0o600);
      await handle.writeFile(JSON.stringify(data));
      await handle.sync();
      await handle.close();
      handle = undefined;
      await rename(temporary, this.filename);
      await chmod(this.filename, 0o600);
    } finally {
      await handle?.close().catch(() => {});
      await unlink(temporary).catch(() => {});
    }
  }
}

export interface AzureStoreOptions {
  identityEndpoint: string;
  identityHeader: string;
  fetch?: typeof fetch;
  now?: () => number;
  requestTimeoutMs?: number;
}

export function validOwnerBlobUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /^[a-z0-9]{3,24}\.blob\.core\.windows\.net$/.test(url.hostname)
      && !url.port && !url.username && !url.password && !url.search && !url.hash
      && /^\/[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\/owner-monitor\.json$/.test(url.pathname);
  } catch { return false; }
}

function validIdentityEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1', '[::1]', '169.254.169.254'].includes(url.hostname)
      && !url.username && !url.password && !url.hash;
  } catch { return false; }
}

async function boundedBody(response: Response): Promise<string> {
  if (Number(response.headers.get('content-length') || 0) > MAX_MONITOR_BYTES) return invalid();
  const reader = response.body?.getReader();
  if (!reader) return invalid();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > MAX_MONITOR_BYTES) return invalid();
      chunks.push(next.value);
    }
    return Buffer.concat(chunks).toString('utf8');
  } finally { await reader.cancel().catch(() => {}); }
}

/** Azure Blob ETags protect updates from other server processes or revisions. */
export class AzureBlobMonitorStore extends SerialMonitorStore {
  private readonly fetcher: typeof fetch;
  private token: { value: string; expiresAt: number } | null = null;
  constructor(private readonly url: string, private readonly options: AzureStoreOptions) {
    super(options.now);
    if (!validOwnerBlobUrl(url) || !validIdentityEndpoint(options.identityEndpoint) || !options.identityHeader) {
      throw new Error('Private player storage is not configured correctly.');
    }
    this.fetcher = options.fetch || fetch;
  }
  private async request(url: string, init: RequestInit): Promise<Response> {
    const timeout = Math.min(REQUEST_MS, Math.max(1, this.options.requestTimeoutMs || REQUEST_MS));
    try { return await this.fetcher(url, { ...init, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(timeout) }); }
    catch { throw new Error('Private player storage is temporarily unavailable.'); }
  }
  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - this.now() > 60000) return this.token.value;
    const url = new URL(this.options.identityEndpoint);
    url.searchParams.set('resource', 'https://storage.azure.com/');
    url.searchParams.set('api-version', '2019-08-01');
    const response = await this.request(url.href, { headers: { 'X-IDENTITY-HEADER': this.options.identityHeader } });
    if (!response.ok) { await response.body?.cancel().catch(() => {}); throw new Error('Private player storage identity is unavailable.'); }
    let value: unknown;
    try { value = JSON.parse(await boundedBody(response)); }
    catch { throw new Error('Private player storage identity is unavailable.'); }
    if (!record(value) || !text(value.access_token, 20000)) throw new Error('Private player storage identity is unavailable.');
    const expiresAt = typeof value.expires_on === 'number' || typeof value.expires_on === 'string' ? Number(value.expires_on) * 1000 : NaN;
    if (!Number.isFinite(expiresAt) || expiresAt <= this.now()) throw new Error('Private player storage identity is unavailable.');
    this.token = { value: value.access_token, expiresAt };
    return this.token.value;
  }
  private async headers(): Promise<Record<string, string>> {
    return { Authorization: `Bearer ${await this.accessToken()}`, 'x-ms-version': '2021-12-02', 'x-ms-date': new Date(this.now()).toUTCString() };
  }
  protected async load(): Promise<Loaded> {
    const response = await this.request(this.url, { headers: await this.headers() });
    if (response.status === 404) { await response.body?.cancel().catch(() => {}); return { data: emptyMonitorData() }; }
    if (!response.ok) {
      if ([401, 403].includes(response.status)) this.token = null;
      await response.body?.cancel().catch(() => {});
      throw new Error('Private player history could not be read.');
    }
    const etag = response.headers.get('etag');
    if (!etag || etag === '*' || /[\r\n]/.test(etag) || etag.length > 200) { await response.body?.cancel().catch(() => {}); throw new Error('Private player storage returned an invalid version.'); }
    return { data: decode(await boundedBody(response)), etag };
  }
  protected async save(data: MonitorData, etag?: string): Promise<void> {
    const response = await this.request(this.url, { method: 'PUT',
      headers: { ...await this.headers(), 'Content-Type': 'application/json', 'x-ms-blob-type': 'BlockBlob', ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }) },
      body: JSON.stringify(data) });
    await response.body?.cancel().catch(() => {});
    if ([409, 412].includes(response.status)) throw new Conflict();
    if (!response.ok) {
      if ([401, 403].includes(response.status)) this.token = null;
      throw new Error('Private player history could not be saved.');
    }
  }
}

export function createMonitorStore(env: NodeJS.ProcessEnv = process.env, options: { fetch?: typeof fetch; now?: () => number } = {}): MonitorStore | null {
  if (env.OWNER_BLOB_URL) {
    try { return new AzureBlobMonitorStore(env.OWNER_BLOB_URL, { identityEndpoint: env.IDENTITY_ENDPOINT || '', identityHeader: env.IDENTITY_HEADER || '', ...options }); }
    catch { return null; }
  }
  if (env.NODE_ENV !== 'production' && env.OWNER_DATA_FILE) return new FileMonitorStore(path.resolve(env.OWNER_DATA_FILE), options.now);
  return null;
}
