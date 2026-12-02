import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { FcmSender, FcmDeliveryError, type NativeSender, type NativeMessage } from './fcm';
import type { MonitorStore, NativeOwnerSubscription, PlayerSession } from './types';
import type { PushResult } from './push';

const COOLDOWN_MS = 30000;
export class NativeCredentialError extends Error {
  constructor() { super('Native owner device credentials were not accepted.'); }
}
export interface NativePushOptions { sender?: NativeSender; now?: () => number }
export interface NativeDeviceStatus { id: string; label: string; platform: 'android'; createdAt: number; lastSuccessAt?: number }
export interface NativePushStatus { configured: boolean; reason?: string; devices: NativeDeviceStatus[] }

function validToken(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_:-]{20,4096}$/.test(token);
}
function label(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\p{Cc}/gu, '').trim().slice(0, 60) || 'Android app' : 'Android app';
}
function credentials(value: unknown): { id: string; hash: Buffer } {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  if (typeof input.id !== 'string' || !/^[a-f0-9]{64}$/.test(input.id)
    || typeof input.deviceSecret !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.deviceSecret)
    || Buffer.from(input.deviceSecret, 'base64url').toString('base64url') !== input.deviceSecret) throw new NativeCredentialError();
  return { id: input.id, hash: createHash('sha256').update(input.deviceSecret).digest() };
}
function check(device: NativeOwnerSubscription | undefined, hash: Buffer): NativeOwnerSubscription {
  const expected = device?.deviceSecretHash || '0'.repeat(64);
  if (!timingSafeEqual(Buffer.from(expected, 'hex'), hash) || !device) throw new NativeCredentialError();
  return device;
}

/** Owner enrollment is handled by admin routes; device secrets grant only self-service and a game marker. */
export class NativeOwnerPush {
  readonly available: boolean;
  private readonly sender: NativeSender;
  private readonly now: () => number;
  private readonly recentRooms = new Map<string, number>();
  constructor(private readonly store: MonitorStore | null, options: NativePushOptions = {}) {
    this.sender = options.sender || new FcmSender();
    this.now = options.now || Date.now;
    this.available = !!store && this.sender.configured;
  }
  config(): { configured: boolean; options: NativeSender['options'] } {
    return { configured: this.available, options: this.available ? this.sender.options : null };
  }
  async status(): Promise<NativePushStatus> {
    if (!this.store) return { configured: false, reason: 'Private storage is required for Android alerts.', devices: [] };
    try {
      const data = await this.store.read();
      return { configured: this.available,
        ...(!this.available ? { reason: 'Android owner alerts have not been configured.' } : {}),
        devices: Object.values(data.nativeSubscriptions || {}).map(({ id, label: name, createdAt, lastSuccessAt }) => ({ id, label: name, platform: 'android', createdAt,
          ...(lastSuccessAt === undefined ? {} : { lastSuccessAt }) })) };
    } catch { return { configured: false, reason: 'Private player storage is temporarily unavailable.', devices: [] }; }
  }
  async register(token: unknown, deviceLabel?: unknown): Promise<{ id: string; label: string; deviceSecret: string }> {
    if (!this.available || !this.store) throw new Error('Android owner alerts are not configured.');
    if (!validToken(token)) throw new Error('Invalid Android registration.');
    const deviceSecret = randomBytes(32).toString('base64url');
    const deviceSecretHash = createHash('sha256').update(deviceSecret).digest('hex');
    const candidateId = randomBytes(32).toString('hex');
    const name = label(deviceLabel);
    let id = candidateId;
    await this.store.update(data => {
      data.nativeSubscriptions ??= {};
      const existing = Object.values(data.nativeSubscriptions).find(device => device.token === token);
      id = existing?.id || candidateId;
      if (!existing && Object.keys(data.subscriptions).length + Object.keys(data.nativeSubscriptions).length >= 10) {
        throw new Error('Remove an old alert device before adding another.');
      }
      data.nativeSubscriptions[id] = { id, label: name, token, deviceSecretHash, createdAt: existing?.createdAt ?? this.now() };
    });
    // The secret is returned only for this authenticated enrollment, never persisted in plaintext.
    return { id, label: name, deviceSecret };
  }
  async authenticate(raw: unknown): Promise<void> {
    if (!this.store) throw new NativeCredentialError();
    const candidate = credentials(raw);
    check((await this.store.read()).nativeSubscriptions?.[candidate.id], candidate.hash);
  }
  async refresh(raw: unknown, token: unknown): Promise<void> {
    const candidate = credentials(raw);
    if (!this.store) throw new NativeCredentialError();
    if (!validToken(token)) throw new Error('Invalid Android registration.');
    await this.authenticate(raw);
    await this.store.update(data => {
      const device = check(data.nativeSubscriptions?.[candidate.id], candidate.hash);
      if (Object.values(data.nativeSubscriptions || {}).some(other => other.id !== device.id && other.token === token)) {
        throw new Error('This Android registration is already in use.');
      }
      if (device.token !== token) { device.token = token; delete device.lastSuccessAt; }
    });
  }
  async revoke(raw: unknown): Promise<void> {
    const candidate = credentials(raw);
    if (!this.store) throw new NativeCredentialError();
    await this.authenticate(raw);
    await this.store.update(data => {
      check(data.nativeSubscriptions?.[candidate.id], candidate.hash);
      delete data.nativeSubscriptions?.[candidate.id];
    });
  }
  async remove(id: string): Promise<void> {
    if (!this.store) throw new Error('Android owner alerts are not configured.');
    await this.store.update(data => { delete data.nativeSubscriptions?.[id]; });
  }
  async test(id: string): Promise<PushResult> {
    if (!/^[a-f0-9]{64}$/.test(id) || !this.available) throw new Error('Choose a registered Android alert device.');
    return this.deliver({ type: 'test', roomId: '', playerName: '', online: 0,
      title: 'Ascend Avoid alerts are ready', body: 'This app can receive player arrival alerts.' }, id);
  }
  async notifyJoin(player: PlayerSession, online?: number): Promise<PushResult> {
    if (!this.available || player.owner || player.mode !== 'arena' || !/^[A-Za-z0-9_-]{1,64}$/.test(player.roomId)) return { delivered: 0, removed: 0, failed: 0 };
    const now = this.now(), last = this.recentRooms.get(player.roomId);
    if (last !== undefined && now - last < COOLDOWN_MS) return { delivered: 0, removed: 0, failed: 0 };
    this.recentRooms.delete(player.roomId);
    this.recentRooms.set(player.roomId, now);
    if (this.recentRooms.size > 1000) this.recentRooms.delete(this.recentRooms.keys().next().value as string);
    const count = Number.isFinite(online) ? Math.max(1, Math.floor(online as number)) : 1;
    const name = player.name.replace(/\p{Cc}/gu, '').slice(0, 100);
    return this.deliver({ type: 'human-joined', roomId: player.roomId, playerName: name, online: count,
      title: 'A player joined Ascend Avoid', body: `${name} joined — ${count} human ${count === 1 ? 'player' : 'players'} in the arena.` });
  }
  private async deliver(message: NativeMessage, onlyId?: string): Promise<PushResult> {
    const result: PushResult = { delivered: 0, removed: 0, failed: 0 };
    if (!this.store || !this.available) return result;
    let devices: NativeOwnerSubscription[];
    try { devices = Object.values((await this.store.read()).nativeSubscriptions || {}).filter(device => onlyId === undefined || device.id === onlyId); }
    catch { return { ...result, failed: 1 }; }
    if (onlyId !== undefined && !devices.length) throw new Error('Choose a registered Android alert device.');
    await Promise.all(devices.map(async device => {
      let success = false, expired = false;
      try { await this.sender.send(device.token, message); result.delivered++; success = true; }
      catch (error) { expired = error instanceof FcmDeliveryError && error.expired; if (!expired) result.failed++; }
      if (!success && !expired) return;
      try {
        const updated = await this.store?.update(data => {
          const current = data.nativeSubscriptions?.[device.id];
          if (!current || current.token !== device.token || current.deviceSecretHash !== device.deviceSecretHash) return;
          if (expired) delete data.nativeSubscriptions?.[device.id];
          else current.lastSuccessAt = this.now();
        });
        if (expired && updated && !updated.nativeSubscriptions?.[device.id]) result.removed++;
      } catch { result.failed++; }
    }));
    return result;
  }
}
