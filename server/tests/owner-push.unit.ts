import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { OwnerPush, isTrustedPushEndpoint, type PushSender } from '../owner/push';
import { emptyMonitorData, validateMonitorData } from '../owner/store';
import type { MonitorData, MonitorStore, PlayerSession } from '../owner/types';

const NOW = 1800000000000;
function keys(): { publicKey: string; privateKey: string } {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  // getPrivateKey drops leading zero bytes (about 1 key in 256), but a VAPID private key is always 32 bytes.
  const privateKey = Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32);
  return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: privateKey.toString('base64url') };
}
const vapid = keys();
const browser = keys();
const subscribe = (name = 'first') => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: browser.publicKey, auth: Buffer.alloc(16, 7).toString('base64url') } });
const player = (values: Partial<PlayerSession> = {}): PlayerSession => ({ id: 'visit', serverId: 'server', roomId: 'arena1', sessionId: 'player1', name: 'Nova', mode: 'arena', owner: false, startedAt: NOW, lastSeenAt: NOW, ...values });

class MemoryStore implements MonitorStore {
  data = emptyMonitorData();
  fail = false;
  private queue: Promise<unknown> = Promise.resolve();
  async read(): Promise<MonitorData> {
    if (this.fail) throw new Error('private endpoint or secret details must stay private');
    return structuredClone(this.data);
  }
  update(change: (data: MonitorData) => void): Promise<MonitorData> {
    const work = this.queue.then(async () => {
      const changed = await this.read();
      change(changed);
      this.data = validateMonitorData(changed);
      return structuredClone(this.data);
    });
    this.queue = work.catch(() => {});
    return work;
  }
}

async function main(): Promise<void> {
  for (const endpoint of ['https://fcm.googleapis.com/fcm/send/one', 'https://updates.push.services.mozilla.com/wpush/v2/token', 'https://web.push.apple.com/token', 'https://wns2-am2p.notify.windows.com/w/token']) {
    assert(isTrustedPushEndpoint(endpoint), 'recognized public browser push services are allowed');
  }
  for (const endpoint of ['http://fcm.googleapis.com/fcm/send/one', 'https://127.0.0.1/token', 'https://169.254.169.254/token', 'https://localhost/token', 'https://fcm.googleapis.com.evil.example/token', 'https://fcm.googleapis.com@127.0.0.1/token', 'https://fcm.googleapis.com:8443/token', 'https://fcm.googleapis.com/token#fragment', 'https://example.com/token']) {
    assert.equal(isTrustedPushEndpoint(endpoint), false, 'an owner subscription cannot turn the server into an arbitrary HTTP client');
  }
  {
    const disabled = new OwnerPush(null, { ...vapid });
    assert.equal(disabled.available, false);
    assert.equal(disabled.publicKey, null);
    assert.equal((await disabled.status()).configured, false);
    await assert.rejects(disabled.subscribe(subscribe()), /not configured/);
    await assert.rejects(disabled.test('f'.repeat(64)), /not configured/);
    assert.deepEqual(await disabled.notifyJoin(player()), { delivered: 0, removed: 0, failed: 0 });
    const mismatched = new OwnerPush(new MemoryStore(), { publicKey: vapid.publicKey, privateKey: keys().privateKey });
    assert.equal(mismatched.available, false, 'mismatched VAPID keys are rejected before registration');
  }
  {
    const store = new MemoryStore();
    let sends = 0;
    const push = new OwnerPush(store, { ...vapid, send: async () => { sends++; }, now: () => NOW });
    const first = await push.subscribe(subscribe(), ' Pixel\nphone ');
    assert.match(first.id, /^[a-f0-9]{64}$/);
    assert.equal(first.label, 'Pixelphone');
    assert.equal('endpoint' in first, false);
    assert.equal('keys' in first, false);
    const again = await push.subscribe(subscribe(), 'My phone');
    assert.equal(first.id, again.id, 'enrollment is idempotent for a browser endpoint');
    assert.equal(Object.keys(store.data.subscriptions).length, 1);
    const status = await push.status();
    assert.equal(status.configured, true);
    assert.equal(status.publicKey, vapid.publicKey);
    assert.equal(status.devices[0].label, 'My phone');
    const publicStatus = JSON.stringify(status);
    for (const secret of [subscribe().endpoint, subscribe().keys.auth, subscribe().keys.p256dh, vapid.privateKey]) {
      assert.equal(publicStatus.includes(secret), false, 'status exposes neither device endpoints nor encryption/private keys');
    }
    await push.notifyJoin(player({ owner: true }), 3);
    await push.notifyJoin(player({ mode: 'practice' }), 3);
    assert.equal(sends, 0, 'owner and private tutorial joins never send arena arrival alerts');
    await push.remove(first.id);
    assert.equal(Object.keys(store.data.subscriptions).length, 0);
    await assert.rejects(push.test(first.id), /registered alert device/);
    assert.equal(sends, 0, 'an unknown test target is not broadcast to other devices');
  }
  {
    const push = new OwnerPush(new MemoryStore(), { ...vapid, send: async () => {} });
    for (const invalid of [null, {}, { ...subscribe(), endpoint: 'https://127.0.0.1/private' }, { ...subscribe(), keys: { ...subscribe().keys, p256dh: 'not-a-key' } }, { ...subscribe(), keys: { ...subscribe().keys, auth: 'not-an-auth-secret' } }]) {
      await assert.rejects(push.subscribe(invalid), /Invalid browser notification subscription/);
    }
    for (let index = 0; index < 10; index++) await push.subscribe(subscribe(`device-${index}`));
    await assert.rejects(push.subscribe(subscribe('one-too-many')), /Remove an old alert device/);
    await push.subscribe(subscribe('device-0'), 'Renamed phone');
    assert.equal((await push.status()).devices.length, 10, 'renaming an existing device still works at the device cap');
    await assert.rejects(push.test(undefined as unknown as string), /registered alert device/, 'test must explicitly choose a device');
  }
  {
    const store = new MemoryStore();
    const deliveries: Array<{ endpoint: string; payload: Record<string, unknown> }> = [];
    let now = NOW;
    const send: PushSender = async (sub, payload, options) => {
      deliveries.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
      assert.equal(options.TTL, 60, 'an old arrival notification expires quickly');
      assert.equal(options.timeout, 10000);
      assert.equal(options.urgency, 'high');
      assert.equal(options.vapidDetails?.subject, 'https://ascendavoid.com/privacy-policy.html');
      assert.equal(options.vapidDetails?.publicKey, vapid.publicKey);
      assert.equal(options.vapidDetails?.privateKey, vapid.privateKey);
    };
    const push = new OwnerPush(store, { ...vapid, send, now: () => now });
    const one = await push.subscribe(subscribe('one'), 'Desktop');
    const two = await push.subscribe(subscribe('two'), 'Phone');
    now += 5000;
    assert.deepEqual(await push.notifyJoin(player(), 2), { delivered: 2, removed: 0, failed: 0 });
    for (const delivery of deliveries) {
      assert.equal(delivery.payload.type, 'human-joined');
      assert.equal(delivery.payload.roomId, 'arena1');
      assert.equal(delivery.payload.playerName, 'Nova');
      assert.equal(delivery.payload.online, 2);
      assert.equal(delivery.payload.url, 'https://ascendavoid.com/?room=arena1');
      assert.equal(delivery.payload.tag, 'ascend-player-arena1', 'same-arena events coalesce on the receiving device');
      assert(String(delivery.payload.body).includes('2 human players'));
    }
    assert.equal(store.data.subscriptions[one.id].lastSuccessAt, now);
    assert.equal(store.data.subscriptions[two.id].lastSuccessAt, now);
    deliveries.length = 0;
    assert.deepEqual(await push.test(two.id), { delivered: 1, removed: 0, failed: 0 });
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].endpoint, subscribe('two').endpoint);
    assert.equal(deliveries[0].payload.type, 'test');
    assert.equal(deliveries[0].payload.url, 'https://ascendavoid.com/owner/');
    const updatedKeys = keys();
    await push.subscribe({ ...subscribe('two'), keys: { p256dh: updatedKeys.publicKey, auth: subscribe('two').keys.auth } }, 'Phone');
    assert.equal(store.data.subscriptions[two.id].lastSuccessAt, undefined, 'a rotated encryption key must be verified by a new successful send');
  }
  {
    const store = new MemoryStore();
    let attempts = 0;
    let now = NOW;
    const push = new OwnerPush(store, { ...vapid, now: () => now, send: async sub => {
      attempts++;
      if (sub.endpoint.endsWith('/gone')) throw { statusCode: 410, body: 'private upstream details' };
      if (sub.endpoint.endsWith('/missing')) throw { statusCode: 404 };
      if (sub.endpoint.endsWith('/retry')) throw { statusCode: 503, body: 'private upstream details' };
    } });
    const gone = await push.subscribe(subscribe('gone'));
    const missing = await push.subscribe(subscribe('missing'));
    const retry = await push.subscribe(subscribe('retry'));
    const good = await push.subscribe(subscribe('good'));
    assert.deepEqual(await push.notifyJoin(player()), { delivered: 1, removed: 2, failed: 1 });
    assert.equal(store.data.subscriptions[gone.id], undefined);
    assert.equal(store.data.subscriptions[missing.id], undefined);
    assert(store.data.subscriptions[retry.id] && store.data.subscriptions[good.id], 'transient failure retains the subscription for later joins');
    now += 30001;
    await push.notifyJoin(player({ id: 'visit-two' }));
    assert.equal(attempts, 6, 'expired subscriptions are not repeatedly contacted');
  }
  {
    const store = new MemoryStore();
    let now = NOW, attempts = 0;
    const push = new OwnerPush(store, { ...vapid, now: () => now, send: async () => { attempts++; } });
    const device = await push.subscribe(subscribe());
    await push.notifyJoin(player({ owner: true }));
    await push.notifyJoin(player({ mode: 'practice' }));
    const results = await Promise.all([push.notifyJoin(player()), push.notifyJoin(player({ id: 'parallel-visit' }))]);
    assert.equal(results.reduce((sum, result) => sum + result.delivered, 0), 1, 'concurrent joins/reconnects only send one arena alert');
    now += 29999;
    assert.equal((await push.notifyJoin(player({ id: 'too-soon' }))).delivered, 0);
    now++;
    assert.equal((await push.notifyJoin(player({ id: 'later' }))).delivered, 1, 'next arrival can notify after thirty seconds');
    assert.equal((await push.notifyJoin(player({ roomId: 'another-arena' }))).delivered, 1, 'a different arena has an independent cooldown');
    assert.equal((await push.test(device.id)).delivered, 1, 'explicit authorized test is separate from arrival throttling');
    assert.equal(attempts, 4);
  }
  {
    const store = new MemoryStore();
    const replacement = keys();
    let registered = '';
    const push = new OwnerPush(store, { ...vapid, now: () => NOW, send: async () => {
      await store.update(data => { data.subscriptions[registered].keys.p256dh = replacement.publicKey; });
      throw { statusCode: 410 };
    } });
    registered = (await push.subscribe(subscribe('rotating'))).id;
    const result = await push.notifyJoin(player());
    assert(store.data.subscriptions[registered], 'an expired old send cannot delete a concurrently refreshed subscription');
    assert.equal(result.removed, 0);
  }
  {
    const store = new MemoryStore();
    let sends = 0;
    const push = new OwnerPush(store, { ...vapid, send: async () => { sends++; }, now: () => NOW });
    await push.subscribe(subscribe());
    store.fail = true;
    const status = await push.status();
    assert.equal(status.configured, false);
    assert.equal(status.reason, 'Private player storage is temporarily unavailable.');
    assert.equal(JSON.stringify(status).includes('private endpoint'), false);
    assert.deepEqual(await push.notifyJoin(player()), { delivered: 0, removed: 0, failed: 1 });
    assert.equal(sends, 0, 'unavailable private storage cannot fall back to sending arbitrary/stale registrations');
  }
  {
    const push = new OwnerPush(new MemoryStore(), { ...vapid, send: async () => new Promise(() => {}), timeoutMs: 25, now: () => NOW });
    const device = await push.subscribe(subscribe());
    const [result] = await Promise.all([push.test(device.id), new Promise(resolve => setTimeout(resolve, 45))]);
    assert.deepEqual(result, { delivered: 0, removed: 0, failed: 1 }, 'stalled push delivery settles on its bounded deadline');
    assert.equal((await push.status()).devices.length, 1, 'network timeout never unregisters a valid owner device');
  }
  console.log('Owner push: explicit private enrollment, device cap, SSRF/key validation, owner/tutorial exclusion, same-room payloads, targeted tests, expiry/rotation recovery and bounded failure handling pass.');
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
