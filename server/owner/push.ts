import { ECDH, createECDH, createHash, timingSafeEqual } from 'node:crypto';
import { sendNotification, type PushSubscription, type RequestOptions } from 'web-push';
import type { MonitorStore, OwnerSubscription, PlayerSession } from './types';

const MAX_DEVICES = 10;
const SEND_TIMEOUT_MS = 10000;
const JOIN_COOLDOWN_MS = 30000;
const ORIGIN = 'https://ascendavoid.com';
export interface PushResult { delivered: number; removed: number; failed: number }
export interface PushStatus {
  configured: boolean;
  publicKey: string | null;
  devices: Array<{ id: string; label: string; platform: 'web' | 'android'; createdAt: number; lastSuccessAt?: number }>;
  android?: { configured: boolean; reason?: string };
  reason?: string;
}
export type PushSender = (subscription: PushSubscription, payload: string, options: RequestOptions) => Promise<unknown>;
export interface OwnerPushOptions {
  publicKey?: string;
  privateKey?: string;
  subject?: string;
  send?: PushSender;
  now?: () => number;
  timeoutMs?: number;
}

/** Public browser push services only: owner input must never become an arbitrary HTTP request. */
export function isTrustedPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname;
    const known = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com', 'web.push.apple.com'].includes(host)
      || /^[a-z0-9-]+\.notify\.windows\.com$/.test(host);
    return known && value.length <= 4096 && url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash;
  } catch { return false; }
}

function decodeKey(value: unknown, length: number): Buffer | null {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return null;
  const decoded = Buffer.from(value, 'base64url');
  return decoded.length === length && decoded.toString('base64url') === value.replace(/=+$/, '') ? decoded : null;
}

function validPublicKey(value: unknown): value is string {
  const bytes = decodeKey(value, 65);
  if (!bytes || bytes[0] !== 4) return false;
  try { ECDH.convertKey(bytes, 'prime256v1'); return true; }
  catch { return false; }
}

function keyPair(publicKey: string, privateKey: string): boolean {
  const publicBytes = decodeKey(publicKey, 65), privateBytes = decodeKey(privateKey, 32);
  if (!publicBytes || !privateBytes) return false;
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(privateBytes);
    return timingSafeEqual(ecdh.getPublicKey(), publicBytes);
  } catch { return false; }
}

function validSubject(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'mailto:') && !url.username && !url.password && value.length <= 2048;
  } catch { return false; }
}

function cleanLabel(value: unknown): string {
  if (typeof value !== 'string') return 'Browser';
  return value.replace(/\p{Cc}/gu, '').trim().slice(0, 60) || 'Browser';
}

function subscription(value: unknown): PushSubscription {
  if (!value || typeof value !== 'object') throw new Error('Invalid browser notification subscription.');
  const input = value as Record<string, unknown>;
  const keys = input.keys && typeof input.keys === 'object' ? input.keys as Record<string, unknown> : null;
  if (typeof input.endpoint !== 'string' || !isTrustedPushEndpoint(input.endpoint) || !keys
    || !validPublicKey(keys.p256dh) || !decodeKey(keys.auth, 16)) throw new Error('Invalid browser notification subscription.');
  return { endpoint: input.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth as string } };
}

function sameDevice(left: OwnerSubscription, right: OwnerSubscription): boolean {
  return left.endpoint === right.endpoint && left.keys.p256dh === right.keys.p256dh && left.keys.auth === right.keys.auth;
}

/** Only explicitly enrolled, authenticated owner devices receive notifications. */
export class OwnerPush {
  readonly publicKey: string | null;
  readonly available: boolean;
  private readonly privateKey: string;
  private readonly subject: string;
  private readonly send: PushSender;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly recentRooms = new Map<string, number>();
  constructor(private readonly store: MonitorStore | null, options: OwnerPushOptions = {}) {
    const publicKey = options.publicKey ?? process.env.OWNER_PUSH_PUBLIC_KEY ?? '';
    this.privateKey = options.privateKey ?? process.env.OWNER_PUSH_PRIVATE_KEY ?? '';
    this.subject = options.subject ?? process.env.OWNER_PUSH_SUBJECT ?? `${ORIGIN}/privacy-policy.html`;
    this.send = options.send || sendNotification;
    this.now = options.now || Date.now;
    this.timeoutMs = Math.min(SEND_TIMEOUT_MS, Math.max(1, options.timeoutMs || SEND_TIMEOUT_MS));
    this.available = !!store && keyPair(publicKey, this.privateKey) && validSubject(this.subject);
    this.publicKey = this.available ? publicKey : null;
  }
  async status(): Promise<PushStatus> {
    if (!this.store) return { configured: false, publicKey: null, devices: [], reason: 'Private storage and push keys are required for player alerts.' };
    try {
      const data = await this.store.read();
      return { configured: this.available, publicKey: this.publicKey,
        ...(!this.available ? { reason: 'Browser push keys have not been configured.' } : {}),
        devices: Object.values(data.subscriptions).map(({ id, label, createdAt, lastSuccessAt }) => ({ id, label, platform: 'web', createdAt, ...(lastSuccessAt === undefined ? {} : { lastSuccessAt }) })) };
    } catch { return { configured: false, publicKey: this.publicKey, devices: [], reason: 'Private player storage is temporarily unavailable.' }; }
  }
  async subscribe(raw: unknown, label?: unknown): Promise<{ id: string; label: string }> {
    if (!this.available || !this.store) throw new Error('Owner player alerts are not configured.');
    const candidate = subscription(raw);
    const id = createHash('sha256').update(candidate.endpoint).digest('hex');
    const deviceLabel = cleanLabel(label);
    await this.store.update(data => {
      const existing = data.subscriptions[id];
      if (!existing && Object.keys(data.subscriptions).length + Object.keys(data.nativeSubscriptions || {}).length >= MAX_DEVICES) throw new Error('Remove an old alert device before adding another.');
      const unchangedKeys = existing?.keys.p256dh === candidate.keys.p256dh && existing.keys.auth === candidate.keys.auth;
      data.subscriptions[id] = { id, label: deviceLabel, endpoint: candidate.endpoint, keys: candidate.keys,
        createdAt: existing?.createdAt ?? this.now(), ...(!unchangedKeys || existing.lastSuccessAt === undefined ? {} : { lastSuccessAt: existing.lastSuccessAt }) };
    });
    return { id, label: deviceLabel };
  }
  async remove(id: string): Promise<void> {
    if (!this.store) throw new Error('Owner player alerts are not configured.');
    await this.store.update(data => { delete data.subscriptions[id]; });
  }
  async notifyJoin(player: PlayerSession, online?: number): Promise<PushResult> {
    if (!this.available || player.owner || player.mode !== 'arena') return { delivered: 0, removed: 0, failed: 0 };
    const now = this.now();
    const last = this.recentRooms.get(player.roomId);
    if (last !== undefined && now - last < JOIN_COOLDOWN_MS) return { delivered: 0, removed: 0, failed: 0 };
    // Reserve before asynchronous delivery so concurrent joins/reconnects cannot race.
    this.recentRooms.delete(player.roomId);
    this.recentRooms.set(player.roomId, now);
    if (this.recentRooms.size > 1000) this.recentRooms.delete(this.recentRooms.keys().next().value as string);
    const count = Number.isFinite(online) ? Math.max(1, Math.floor(online as number)) : 1;
    const roomId = player.roomId;
    return this.deliver({ type: 'human-joined', roomId, playerName: player.name, online: count,
      title: 'A player joined Ascend Avoid', body: `${player.name} joined — ${count} human ${count === 1 ? 'player' : 'players'} in the arena.`,
      url: `${ORIGIN}/?room=${encodeURIComponent(roomId)}`, tag: `ascend-player-${roomId}` });
  }
  async test(id: string): Promise<PushResult> {
    if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Choose a registered alert device.');
    if (!this.available) throw new Error('Owner player alerts are not configured.');
    return this.deliver({ type: 'test', title: 'Ascend Avoid alerts are ready', body: 'This device can receive player arrival alerts.',
      url: `${ORIGIN}/owner/`, tag: 'ascend-owner-test' }, id);
  }
  private async deliver(payload: Record<string, unknown>, onlyId?: string): Promise<PushResult> {
    const result: PushResult = { delivered: 0, removed: 0, failed: 0 };
    if (!this.available || !this.store) return result;
    let devices: OwnerSubscription[];
    try { devices = Object.values((await this.store.read()).subscriptions).filter(device => onlyId === undefined || device.id === onlyId); }
    catch { return { ...result, failed: 1 }; }
    if (onlyId !== undefined && devices.length === 0) throw new Error('Choose a registered alert device.');
    // Keep delivery parallel and bounded by the ten-device enrollment limit.
    await Promise.all(devices.map(async device => {
      if (!isTrustedPushEndpoint(device.endpoint)) { result.failed++; return; }
      let timer: ReturnType<typeof setTimeout> | undefined;
      let succeeded = false, expired = false;
      try {
        const deadline = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('Notification delivery timed out.')), this.timeoutMs);
          timer.unref?.();
        });
        await Promise.race([this.send({ endpoint: device.endpoint, keys: device.keys }, JSON.stringify(payload), {
          vapidDetails: { subject: this.subject, publicKey: this.publicKey as string, privateKey: this.privateKey },
          TTL: 60, urgency: 'high', timeout: this.timeoutMs,
        }), deadline]);
        succeeded = true;
        result.delivered++;
      } catch (error) {
        const status = error && typeof error === 'object' && 'statusCode' in error ? (error as { statusCode?: unknown }).statusCode : undefined;
        expired = status === 404 || status === 410;
        if (!expired) result.failed++;
      } finally { if (timer) clearTimeout(timer); }
      if (!succeeded && !expired) return;
      try {
        const updated = await this.store?.update(data => {
          const current = data.subscriptions[device.id];
          if (!current || !sameDevice(current, device)) return;
          if (expired) { delete data.subscriptions[device.id]; }
          else current.lastSuccessAt = this.now();
        });
        if (expired && updated && !updated.subscriptions[device.id]) result.removed++;
      } catch { result.failed++; }
    }));
    return result;
  }
}
