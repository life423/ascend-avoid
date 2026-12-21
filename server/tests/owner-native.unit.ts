import assert from 'node:assert/strict';
import { createECDH, generateKeyPairSync, verify } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { OwnerAuth, isOwnerRequest } from '../owner/auth';
import { FcmSender, FcmDeliveryError, type AndroidFirebaseOptions, type NativeMessage, type NativeSender } from '../owner/fcm';
import { NativeOwnerPush, NativeCredentialError } from '../owner/native';
import { OwnerPush } from '../owner/push';
import { PlayerMonitor } from '../owner/monitor';
import { createOwnerRouter } from '../owner/routes';
import { FileMonitorStore, emptyMonitorData, validateMonitorData } from '../owner/store';
import type { MonitorData, MonitorStore, PlayerSession } from '../owner/types';

const NOW = Date.now();
const ANDROID: AndroidFirebaseOptions = { projectId: 'ascend-owner-test', applicationId: '1:123456789012:android:abcdef0123456789',
  apiKey: 'AIza' + 'x'.repeat(35), gcmSenderId: '123456789012', packageName: 'io.drewclark.ascendavoid' };
const TOKEN = 'private-native-token_' + 'x'.repeat(100);
const player = (values: Partial<PlayerSession> = {}): PlayerSession => ({ id: 'visit', serverId: 'server', roomId: 'arena1', sessionId: 'player1',
  name: 'Nova', mode: 'arena', owner: false, startedAt: NOW, lastSeenAt: NOW, ...values });
const message: NativeMessage = { type: 'human-joined', roomId: 'arena1', playerName: 'Nova', online: 2, title: 'A player joined', body: 'Nova joined.' };

class MemoryStore implements MonitorStore {
  data = emptyMonitorData();
  fail = false;
  private queue: Promise<unknown> = Promise.resolve();
  async read(): Promise<MonitorData> { if (this.fail) throw new Error('private-storage-token'); return structuredClone(this.data); }
  update(change: (data: MonitorData) => void): Promise<MonitorData> {
    const work = this.queue.then(async () => {
      const data = await this.read(); change(data); this.data = validateMonitorData(data); return structuredClone(this.data);
    });
    this.queue = work.catch(() => {}); return work;
  }
}
class Sender implements NativeSender {
  configured = true;
  options = ANDROID;
  calls: Array<{ token: string; message: NativeMessage }> = [];
  failure: Error | null = null;
  async send(token: string, payload: NativeMessage): Promise<void> {
    this.calls.push({ token, message: payload });
    if (this.failure) throw this.failure;
  }
}
function webKeys() {
  const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
  // getPrivateKey drops leading zero bytes (about 1 key in 256), but a VAPID private key is always 32 bytes.
  const privateKey = Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32);
  return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: privateKey.toString('base64url') };
}

async function checkFcm(): Promise<void> {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const service = { type: 'service_account', project_id: ANDROID.projectId, client_email: `owner-alerts@${ANDROID.projectId}.iam.gserviceaccount.com`,
    private_key_id: 'f'.repeat(40), token_uri: 'https://oauth2.googleapis.com/token', private_key: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
  const configuration = { androidConfig: JSON.stringify(ANDROID), serviceAccount: JSON.stringify(service) };
  let tokens = 0, sends = 0, status = 200, expired = false;
  const transport: typeof fetch = async (input, init) => {
    const url = String(input);
    assert.equal(init?.redirect, 'error'); assert.equal(init?.cache, 'no-store'); assert(init?.signal);
    if (url === 'https://oauth2.googleapis.com/token') {
      tokens++;
      const body = new URLSearchParams(String(init.body));
      assert.equal(body.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      const jwt = (body.get('assertion') || '').split('.'); assert.equal(jwt.length, 3);
      assert(verify('RSA-SHA256', Buffer.from(jwt[0] + '.' + jwt[1]), rsa.publicKey, Buffer.from(jwt[2], 'base64url')), 'OAuth JWT is genuinely signed by the configured RSA key');
      const claims = JSON.parse(Buffer.from(jwt[1], 'base64url').toString());
      assert.equal(claims.iss, service.client_email); assert.equal(claims.aud, url);
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/firebase.messaging'); assert.equal(claims.exp - claims.iat, 3600);
      return Response.json({ access_token: 'private-oauth-token', expires_in: 3600 });
    }
    assert.equal(url, `https://fcm.googleapis.com/v1/projects/${ANDROID.projectId}/messages:send`);
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer private-oauth-token');
    sends++;
    const { message: sent } = JSON.parse(String(init?.body));
    assert.equal(sent.token, TOKEN); assert.equal(sent.topic, undefined); assert.equal(sent.notification, undefined);
    assert.deepEqual(sent.android, { priority: 'HIGH', ttl: '60s', restricted_package_name: ANDROID.packageName });
    assert.deepEqual(sent.data, { ...message, online: '2' });
    if (status !== 200) return Response.json({ error: { details: expired ? [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] : [] } }, { status });
    return Response.json({ name: `projects/${ANDROID.projectId}/messages/accepted` });
  };
  const sender = new FcmSender({ ...configuration, fetch: transport, now: () => NOW });
  assert.equal(sender.configured, true); assert.deepEqual(sender.options, ANDROID);
  await Promise.all([sender.send(TOKEN, message), sender.send(TOKEN, message)]);
  assert.equal(tokens, 1, 'concurrent sends share the cached OAuth token request'); assert.equal(sends, 2);
  status = 404; expired = true;
  await assert.rejects(sender.send(TOKEN, message), error => error instanceof FcmDeliveryError && error.expired);
  expired = false; status = 503;
  await assert.rejects(sender.send(TOKEN, message), error => error instanceof FcmDeliveryError && !error.expired);
  status = 401;
  await assert.rejects(sender.send(TOKEN, message), FcmDeliveryError);
  status = 200; await sender.send(TOKEN, message); assert.equal(tokens, 2, 'authorization failure invalidates OAuth cache for the next retry');
  for (const override of [
    { androidConfig: '{}' }, { serviceAccount: JSON.stringify({ ...service, project_id: 'other-project' }) },
    { serviceAccount: JSON.stringify({ ...service, token_uri: 'https://example.com/steal' }) },
    { androidConfig: JSON.stringify({ ...ANDROID, packageName: 'some.other.app' }) },
    { androidConfig: JSON.stringify({ ...ANDROID, applicationId: '1:999999999999:android:abcdef0123456789' }) },
    { serviceAccount: JSON.stringify({ ...service, private_key: 'not-a-private-key' }) },
  ]) {
    const disabled = new FcmSender({ ...configuration, ...override, fetch: async () => { throw new Error('must never send'); } });
    assert.equal(disabled.configured, false); assert.equal(disabled.options, null);
    await assert.rejects(disabled.send(TOKEN, message), FcmDeliveryError);
  }
  const oversized = new FcmSender({ ...configuration, fetch: async () => new Response('x'.repeat(65537)) });
  await assert.rejects(oversized.send(TOKEN, message), error => error instanceof FcmDeliveryError && !String(error).includes(service.private_key));
  let aborted = false;
  const deadline = new FcmSender({ ...configuration, timeoutMs: 5, fetch: async (_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => { aborted = true; reject(new Error('private transport details')); }, { once: true });
  }) });
  const keepAlive = setTimeout(() => {}, 500);
  try { await assert.rejects(deadline.send(TOKEN, message), FcmDeliveryError); assert(aborted); }
  finally { clearTimeout(keepAlive); }
}

async function checkRegistry(): Promise<void> {
  const store = new MemoryStore(), sender = new Sender();
  let now = NOW;
  const native = new NativeOwnerPush(store, { sender, now: () => now });
  const unavailableSender = new Sender(); unavailableSender.configured = false;
  const disabled = new NativeOwnerPush(store, { sender: unavailableSender });
  assert.deepEqual(disabled.config(), { configured: false, options: null });
  await assert.rejects(disabled.register(TOKEN), /not configured/);
  assert.deepEqual(await disabled.notifyJoin(player()), { delivered: 0, removed: 0, failed: 0 });
  assert.equal(unavailableSender.calls.length, 0, 'unset Firebase configuration cannot issue native notifications');
  const enrolled = await native.register(TOKEN, ' My\nPixel ');
  assert.match(enrolled.id, /^[a-f0-9]{64}$/); assert.match(enrolled.deviceSecret, /^[A-Za-z0-9_-]{43}$/); assert.equal(enrolled.label, 'MyPixel');
  assert.equal(JSON.stringify(store.data).includes(enrolled.deviceSecret), false, 'device secret is never persisted in plaintext');
  await native.authenticate(enrolled);
  await assert.rejects(native.authenticate({ ...enrolled, deviceSecret: 'A'.repeat(43) }), NativeCredentialError);
  const redacted = JSON.stringify(await native.status());
  for (const secret of [TOKEN, enrolled.deviceSecret, store.data.nativeSubscriptions?.[enrolled.id].deviceSecretHash]) assert(secret && !redacted.includes(secret));
  assert.equal((await native.status()).devices[0].platform, 'android');
  await native.notifyJoin(player({ owner: true })); await native.notifyJoin(player({ mode: 'practice' }));
  await native.notifyJoin(player({ roomId: 'https://evil.example' })); assert.equal(sender.calls.length, 0);
  await Promise.all([native.notifyJoin(player(), 3), native.notifyJoin(player(), 3)]);
  assert.equal(sender.calls.length, 1); assert.equal(sender.calls[0].message.online, 3); assert.equal(sender.calls[0].message.roomId, 'arena1');
  now += 30000; await native.notifyJoin(player()); assert.equal(sender.calls.length, 2);
  await native.refresh(enrolled, TOKEN + '_rotated');
  await native.test(enrolled.id); assert.equal(sender.calls.at(-1)?.token, TOKEN + '_rotated');
  const renewed = await native.register(TOKEN + '_rotated'); assert.equal(renewed.id, enrolled.id); assert.notEqual(renewed.deviceSecret, enrolled.deviceSecret);
  await assert.rejects(native.authenticate(enrolled), NativeCredentialError); await native.authenticate(renewed);
  sender.failure = new FcmDeliveryError(false);
  assert.equal((await native.test(renewed.id)).failed, 1); assert(store.data.nativeSubscriptions?.[renewed.id]);
  sender.failure = new FcmDeliveryError(true);
  assert.equal((await native.test(renewed.id)).removed, 1); assert.equal(store.data.nativeSubscriptions?.[renewed.id], undefined);
  await assert.rejects(native.authenticate(renewed), NativeCredentialError);
  sender.failure = null;
  const again = await native.register(TOKEN); await native.revoke(again); await assert.rejects(native.authenticate(again), NativeCredentialError);
  for (let i = 0; i < 9; i++) await native.register(TOKEN + i);
  const vapid = webKeys(), browser = webKeys();
  const web = new OwnerPush(store, { ...vapid, send: async () => {} });
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: { p256dh: browser.publicKey, auth: Buffer.alloc(16).toString('base64url') } };
  await web.subscribe(subscription);
  await assert.rejects(native.register(TOKEN + 'over-limit'), /Remove an old/);
  await assert.rejects(web.subscribe({ ...subscription, endpoint: subscription.endpoint + '-other' }), /Remove an old/);
  assert.equal(Object.keys(store.data.subscriptions).length + Object.keys(store.data.nativeSubscriptions || {}).length, 10);
  assert.deepEqual(validateMonitorData(store.data), store.data, 'version-one web+native registry round-trips without losing history');
  const bad = structuredClone(store.data); const first = Object.values(bad.nativeSubscriptions || {})[0]; first.deviceSecretHash = 'bad';
  assert.throws(() => validateMonitorData(bad));
  assert.deepEqual(validateMonitorData(emptyMonitorData()), emptyMonitorData(), 'legacy schema without native devices remains valid');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ascend-native-unit-'));
  try {
    store.data.sessions.visit = player();
    const filename = path.join(directory, 'monitor.json');
    await new FileMonitorStore(filename).update(data => { Object.assign(data, structuredClone(store.data)); });
    assert.deepEqual(await new FileMonitorStore(filename).read(), structuredClone(store.data), 'a fresh process restores both device transports and existing session history');
  } finally { await rm(directory, { recursive: true, force: true }); }

  const raceStore = new MemoryStore(); let finish: ((error: Error) => void) | undefined;
  const raceSender = new Sender(); raceSender.send = async () => new Promise((_resolve, reject) => { finish = reject; });
  const racing = new NativeOwnerPush(raceStore, { sender: raceSender }); const device = await racing.register(TOKEN);
  const pending = racing.test(device.id);
  while (!finish) await new Promise(resolve => setImmediate(resolve));
  await racing.refresh(device, TOKEN + '_new'); finish(new FcmDeliveryError(true));
  await pending; assert.equal(raceStore.data.nativeSubscriptions?.[device.id].token, TOKEN + '_new', 'expired response for old token cannot delete a concurrently refreshed device');
}

async function checkRoutes(): Promise<void> {
  const previous = { key: process.env.OWNER_ACCESS_KEY, environment: process.env.NODE_ENV };
  const key = 'native-owner-unit-key-with-more-than-32-characters';
  process.env.OWNER_ACCESS_KEY = key; process.env.NODE_ENV = 'production';
  const store = new MemoryStore(), sender = new Sender(); const native = new NativeOwnerPush(store, { sender });
  const monitor = new PlayerMonitor(store, { heartbeatMs: 0, log: () => {} });
  let webSends = 0; const vapid = webKeys(), browser = webKeys();
  const web = new OwnerPush(store, { ...vapid, send: async () => { webSends++; } });
  const webDevice = await web.subscribe({ endpoint: 'https://fcm.googleapis.com/fcm/send/owner-http', keys: { p256dh: browser.publicKey, auth: Buffer.alloc(16).toString('base64url') } });
  const app = express(); app.use(express.json()); app.use('/owner', createOwnerRouter('/unused', { store, monitor, auth: new OwnerAuth(key), push: web, native }));
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/owner/api`;
  const call = (path: string, method = 'GET', body?: unknown, cookie = '', origin = 'https://ascendavoid.com') => fetch(base + path, {
    method, headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    assert.equal((await call('/native/config')).status, 401);
    const login = await call('/login', 'POST', { key }); assert.equal(login.status, 200); const admin = login.headers.get('set-cookie')?.split(';')[0] || '';
    assert.deepEqual(await (await call('/native/config', 'GET', undefined, admin)).json(), { configured: true, options: ANDROID });
    assert.equal((await call('/native/register', 'POST', { token: TOKEN })).status, 401);
    assert.equal((await call('/native/register', 'POST', { token: TOKEN }, admin, 'https://evil.example')).status, 403);
    const register = await call('/native/register', 'POST', { token: TOKEN, label: 'Owner Android app' }, admin); assert.equal(register.status, 200);
    const device = await register.json() as { id: string; deviceSecret: string };
    assert.equal((await call('/native/session', 'POST', {}, admin)).status, 401, 'admin cookie does not substitute for native self-service credentials');
    const session = await call('/native/session', 'POST', device); assert.equal(session.status, 200);
    const game = session.headers.get('set-cookie') || ''; assert(game.includes('HttpOnly')); assert(game.includes('Secure')); assert(game.includes('SameSite=Strict'));
    assert(isOwnerRequest({ headers: { cookie: game } } as never), 'signed native cookie recognizes owner game joins');
    assert.equal((await call('/snapshot', 'GET', undefined, game)).status, 401, 'game-only cookie cannot read private stats');
    assert.equal((await call('/native/config', 'GET', undefined, game.replace('ascend_owner_game=', 'ascend_owner='))).status, 401, 'renaming the domain-separated game cookie cannot create an admin session');
    assert.equal(new OwnerAuth(key).isOwner({ headers: { cookie: game } } as never), false, 'native game marker cannot authenticate admin APIs');
    assert.equal((await call('/snapshot', 'GET', undefined, game)).status, 401);
    assert.equal((await call('/native/config', 'GET', undefined, game)).status, 401);
    assert.equal((await call('/native/register', 'POST', { token: TOKEN + '_other' }, game)).status, 401);
    const renamed = game.replace('ascend_owner_game=', 'ascend_owner=');
    assert.equal(new OwnerAuth(key).isOwner({ headers: { cookie: renamed } } as never), false, 'cookie name swapping cannot turn a game signature into an admin signature');
    const snapshot = await (await call('/snapshot', 'GET', undefined, admin)).json();
    assert.equal(snapshot.push.native.configured, true); assert.equal(snapshot.push.devices.length, 2);
    assert.deepEqual(new Set(snapshot.push.devices.map((entry: { platform: string }) => entry.platform)), new Set(['web', 'android']));
    for (const secret of [TOKEN, device.deviceSecret, store.data.nativeSubscriptions?.[device.id].deviceSecretHash]) assert(secret && !JSON.stringify(snapshot).includes(secret));
    assert.equal((await call('/push/test', 'POST', { id: device.id }, admin)).status, 200); assert.equal(sender.calls.length, 1); assert.equal(webSends, 0);
    assert.equal((await call('/push/test', 'POST', { id: webDevice.id }, admin)).status, 200); assert.equal(sender.calls.length, 1); assert.equal(webSends, 1);
    const refresh = await call('/native/refresh', 'POST', { ...device, token: TOKEN + '_refresh' }); assert.equal(refresh.status, 200);
    assert.equal((await call('/native/session', 'POST', { ...device, deviceSecret: 'A'.repeat(43) })).status, 401);
    assert.equal((await call('/native/session', 'POST', device, '', 'https://evil.example')).status, 403);
    const tampered = game.replace(/ascend_owner_game=./, 'ascend_owner_game=0');
    assert.equal(isOwnerRequest({ headers: { cookie: tampered } } as never), false);
    const expiredAuth = new OwnerAuth(key, () => Date.now() - 2 * 24 * 60 * 60 * 1000);
    let expiredCookie = '';
    expiredAuth.nativeSession({ setHeader: (_name: string, value: string) => { expiredCookie = value; } } as never);
    assert.equal(isOwnerRequest({ headers: { cookie: expiredCookie } } as never), false, 'native game sessions expire independently of admin sessions');
    assert.equal((await call('/native/revoke', 'POST', device)).status, 200);
    assert.equal((await call('/native/session', 'POST', device)).status, 401);
    const another = await (await call('/native/register', 'POST', { token: TOKEN }, admin)).json() as { id: string; deviceSecret: string };
    assert.equal((await call('/push/' + another.id, 'DELETE', undefined, game)).status, 401);
    assert.equal((await call('/push/' + another.id, 'DELETE', undefined, admin)).status, 200);
    assert.equal((await call('/native/session', 'POST', another)).status, 401);
    store.fail = true;
    const unavailable = await call('/native/session', 'POST', device); assert.equal(unavailable.status, 503); assert.equal((await unavailable.text()).includes('private-storage-token'), false);
  } finally {
    await monitor.dispose();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (previous.key === undefined) delete process.env.OWNER_ACCESS_KEY; else process.env.OWNER_ACCESS_KEY = previous.key;
    if (previous.environment === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.environment;
  }
}

async function main(): Promise<void> {
  await checkFcm(); await checkRegistry(); await checkRoutes();
  console.log('Native owner alerts: signed fixed-endpoint FCM, private credentials, mixed registry, targeted dispatch, rotation, expiry and HTTP auth separation pass.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
