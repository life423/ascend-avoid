import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AzureBlobMonitorStore, FileMonitorStore, MAX_MONITOR_BYTES, createMonitorStore, emptyMonitorData, validOwnerBlobUrl, validateMonitorData } from '../owner/store';
import type { MonitorData, PlayerSession } from '../owner/types';
import { moderationFor } from '../owner/nameModeration';

const BLOB = 'https://ascendtest.blob.core.windows.net/private-data/owner-monitor.json';
const IDENTITY = 'http://127.0.0.1:42356/msi/token';
const NOW = 1800000000000;
const player = (id: string): PlayerSession => ({ id, serverId: 'server', roomId: 'room', sessionId: id, name: 'Drew', mode: 'arena', owner: false, startedAt: NOW, lastSeenAt: NOW });

class FakeAzure {
  data: MonitorData | null = null;
  version = 1;
  tokens = 0;
  gets = 0;
  puts = 0;
  alwaysConflict = false;
  conflictOnce: ((data: MonitorData) => void) | null = null;
  readBody: string | null = null;
  missingEtag = false;
  readonly seenPutHeaders: Headers[] = [];
  async fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(String(input));
    assert.equal(init?.redirect, 'error', 'credential-bearing requests never follow redirects');
    assert.equal(init?.cache, 'no-store');
    assert(init?.signal, 'all remote requests have a real abort signal');
    const headers = new Headers(init?.headers);
    if (url.origin === new URL(IDENTITY).origin) {
      this.tokens++;
      assert.equal(url.searchParams.get('resource'), 'https://storage.azure.com/');
      assert.equal(url.searchParams.get('api-version'), '2019-08-01');
      assert.equal(headers.get('X-IDENTITY-HEADER'), 'test-identity-header');
      return Response.json({ access_token: 'test-token', expires_on: String(Math.floor(NOW / 1000) + 3600) });
    }
    assert.equal(url.href, BLOB);
    assert.equal(headers.get('authorization'), 'Bearer test-token');
    assert.equal(headers.get('x-ms-version'), '2021-12-02');
    assert(headers.get('x-ms-date'));
    if (init?.method === 'PUT') {
      this.puts++;
      this.seenPutHeaders.push(headers);
      assert.equal(headers.get('x-ms-blob-type'), 'BlockBlob');
      assert.equal(headers.get('content-type'), 'application/json');
      if (this.conflictOnce) {
        this.data ??= emptyMonitorData();
        this.conflictOnce(this.data);
        this.conflictOnce = null;
        this.version++;
        return new Response(null, { status: 412 });
      }
      if (this.alwaysConflict || (this.data ? headers.get('if-match') !== `"${this.version}"` : headers.get('if-none-match') !== '*')) {
        return new Response(null, { status: 412 });
      }
      this.data = validateMonitorData(JSON.parse(String(init.body)));
      this.version++;
      return new Response(null, { status: 201 });
    }
    this.gets++;
    if (this.data === null && this.readBody === null) return new Response(null, { status: 404 });
    return new Response(this.readBody ?? JSON.stringify(this.data), { status: 200,
      headers: this.missingEtag ? {} : { etag: `"${this.version}"` } });
  }
  store(now: () => number = () => NOW): AzureBlobMonitorStore {
    return new AzureBlobMonitorStore(BLOB, { identityEndpoint: IDENTITY, identityHeader: 'test-identity-header', fetch: this.fetch.bind(this) as typeof fetch, now });
  }
}

async function main(): Promise<void> {
  assert.equal(createMonitorStore({ NODE_ENV: 'production' }), null, 'production cannot silently use ephemeral memory/files');
  assert.equal(createMonitorStore({ NODE_ENV: 'production', OWNER_DATA_FILE: 'private.json' }), null);
  assert.equal(createMonitorStore({ NODE_ENV: 'test' }), null, 'local persistence is also explicit');
  assert(validOwnerBlobUrl(BLOB));
  for (const url of [BLOB + '?sig=private', BLOB + '#fragment', BLOB.replace('https:', 'http:'), BLOB.replace('.windows.net', '.windows.net.example.com'), BLOB.replace('ascendtest.', 'user:password@ascendtest.'), BLOB.replace('owner-monitor.json', 'somewhere.json')]) {
    assert.equal(validOwnerBlobUrl(url), false, 'private blob URL permits neither secret queries nor alternative destinations');
    assert.equal(createMonitorStore({ NODE_ENV: 'production', OWNER_BLOB_URL: url, IDENTITY_ENDPOINT: IDENTITY, IDENTITY_HEADER: 'test' }), null);
  }
  assert.equal(createMonitorStore({ NODE_ENV: 'production', OWNER_BLOB_URL: BLOB }), null, 'missing managed identity fails closed');
  assert.equal(createMonitorStore({ OWNER_BLOB_URL: BLOB, IDENTITY_ENDPOINT: 'https://elsewhere.example/token', IDENTITY_HEADER: 'test' }), null, 'identity header never leaves the local identity service');

  const directory = await mkdtemp(path.join(os.tmpdir(), 'ascend-owner-store-'));
  try {
    const filename = path.join(directory, 'history.json');
    const local = createMonitorStore({ NODE_ENV: 'test', OWNER_DATA_FILE: filename });
    assert(local instanceof FileMonitorStore);
    assert.deepEqual(Object.keys((await local.read()).sessions), []);
    await Promise.all(Array.from({ length: 40 }, (_, index) => local.update(data => { data.sessions[`p${index}`] = player(`p${index}`); })));
    const restarted = new FileMonitorStore(filename);
    assert.equal(Object.keys((await restarted.read()).sessions).length, 40, 'serialized updates survive a newly constructed process/store');
    if (process.platform !== 'win32') assert.equal((await stat(filename)).mode & 0o777, 0o600, 'history file is owner-only');
    const snapshot = await restarted.read();
    delete snapshot.sessions.p0;
    assert((await restarted.read()).sessions.p0, 'readers cannot mutate the private cache');
    const moderation = moderationFor(restarted);
    assert(moderation);
    const report = { sessionId: 'player', roomId: 'arena', name: 'Orbit', reason: 'Contact details or links' } as const;
    assert.equal(await moderation.report(report), 'sent');
    const [record] = await moderation.list();
    assert.equal(await moderation.review(record.id, 'restrict'), true);
    const restored = moderationFor(new FileMonitorStore(filename));
    assert(restored);
    const stop = await restored.watch(() => {});
    assert(restored.restricted('ORBIT'), 'restrictions load before new players enter');
    assert(!restored.restricted('Orbit Moon'), 'only the reviewed name is restricted');
    stop();
    await restarted.update(data => {
      for (const row of data.nameReports ?? []) row.createdAt = Date.now() - 31 * 86400000;
    });
    const expired = moderationFor(new FileMonitorStore(filename));
    assert(expired);
    assert.deepEqual(await expired.list(), []);
    assert(!expired.restricted('Orbit'));
    assert.throws(() => validateMonitorData({ ...snapshot, nameReports: [{ ...record, reason: 'open text' }] }));
    await restarted.update(data => { data.sessions.p0.endedAt = NOW + 5000; data.sessions.p0.endReason = 'left'; });
    assert.equal((await new FileMonitorStore(filename).read()).sessions.p0.endedAt, NOW + 5000);

    await writeFile(filename, '{broken');
    await assert.rejects(new FileMonitorStore(filename).update(data => { data.sessions.new = player('new'); }), /Invalid private player history/);
    assert.equal(await readFile(filename, 'utf8'), '{broken', 'corruption is reported rather than overwriting history');
    await writeFile(filename, 'x'.repeat(MAX_MONITOR_BYTES + 1));
    await assert.rejects(new FileMonitorStore(filename).read(), /Invalid private player history/);
  } finally {
    const target = path.resolve(directory);
    assert.equal(path.dirname(target), path.resolve(os.tmpdir()));
    assert(path.basename(target).startsWith('ascend-owner-store-'));
    await rm(target, { recursive: true, force: true });
  }

  {
    const azure = new FakeAzure();
    const store = azure.store();
    await store.read();
    await store.update(data => { data.sessions.local = player('local'); });
    assert.equal(azure.seenPutHeaders[0].get('if-none-match'), '*', 'initial creation uses conditional creation');
    assert.equal(azure.tokens, 1, 'managed-identity token is reused until near expiry');
    assert.equal(azure.gets, 2, 'update always re-reads even when read cache is fresh');
    const result = await azure.store().read();
    assert(result.sessions.local, 'remote persisted history survives a new store');
  }
  {
    const azure = new FakeAzure();
    azure.data = emptyMonitorData();
    let now = NOW;
    const store = azure.store(() => now);
    await store.read();
    azure.data.sessions.remote = player('remote');
    azure.version++;
    assert.equal((await store.read()).sessions.remote, undefined, 'read cache is bounded, not an unbounded remote query on every poll');
    now += 5001;
    assert((await store.read()).sessions.remote, 'read cache refreshes within five seconds');
    azure.data.sessions.newer = player('newer');
    azure.version++;
    await store.update(data => { data.sessions.mine = player('mine'); });
    assert(azure.data.sessions.remote && azure.data.sessions.newer && azure.data.sessions.mine, 'write cannot replace unseen updates with cached data');
    now += 3600000;
    await assert.rejects(store.read(), /identity is unavailable/, 'expired identity response is rejected');
    assert.equal(azure.tokens, 2);
  }
  {
    const azure = new FakeAzure();
    azure.data = emptyMonitorData();
    azure.conflictOnce = data => { data.sessions.theirs = player('theirs'); };
    await azure.store().update(data => { data.sessions.mine = player('mine'); });
    assert(azure.data.sessions.theirs && azure.data.sessions.mine, 'ETag conflict replays the mutation on fresh history');
    assert.equal(azure.puts, 2);
    assert.notEqual(azure.seenPutHeaders[0].get('if-match'), azure.seenPutHeaders[1].get('if-match'));
  }
  {
    const azure = new FakeAzure();
    const one = azure.store(), two = azure.store();
    await Promise.all([one.update(data => { data.sessions.one = player('one'); }), two.update(data => { data.sessions.two = player('two'); })]);
    assert(azure.data?.sessions.one && azure.data.sessions.two, 'two independent processes do not lose each other’s writes');
  }
  {
    const azure = new FakeAzure();
    azure.alwaysConflict = true;
    await assert.rejects(azure.store().update(data => { data.sessions.mine = player('mine'); }), /history is busy/);
    assert.equal(azure.puts, 5, 'conflict retry is bounded');
    assert.equal(azure.data, null, 'failed update is not cached as success');
  }
  {
    const azure = new FakeAzure();
    azure.readBody = '{broken';
    await assert.rejects(azure.store().update(data => { data.sessions.mine = player('mine'); }), /Invalid private player history/);
    assert.equal(azure.puts, 0, 'corrupt remote data is not overwritten');
    azure.readBody = JSON.stringify(emptyMonitorData());
    azure.missingEtag = true;
    await assert.rejects(azure.store().read(), /invalid version/);
    azure.missingEtag = false;
    azure.readBody = ' '.repeat(MAX_MONITOR_BYTES + 1);
    await assert.rejects(azure.store().read(), /Invalid private player history/);
  }
  {
    const unsafe = JSON.parse('{"version":1,"sessions":{"__proto__":{}},"subscriptions":{}}');
    assert.throws(() => validateMonitorData(unsafe), /Invalid private player history/);
    const wrongVersion = { ...emptyMonitorData(), version: 2 };
    assert.throws(() => validateMonitorData(wrongVersion), /Invalid private player history/);
    const invalidSession = emptyMonitorData();
    invalidSession.sessions.x = { ...player('x'), startedAt: NaN };
    assert.throws(() => validateMonitorData(invalidSession), /Invalid private player history/);
    assert.equal(validateMonitorData({ ...emptyMonitorData(), historyTruncated: true }).historyTruncated, true, 'retention/size truncation remains visible after persistence');
    assert.throws(() => validateMonitorData({ ...emptyMonitorData(), historyTruncated: 'yes' }), /Invalid private player history/);
  }
  {
    const hungFetch = ((_input: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('This private transport detail must not escape.')), { once: true });
    })) as typeof fetch;
    const store = new AzureBlobMonitorStore(BLOB, { identityEndpoint: IDENTITY, identityHeader: 'test', fetch: hungFetch, now: () => NOW, requestTimeoutMs: 25 });
    await Promise.all([assert.rejects(store.read(), error => error instanceof Error && error.message === 'Private player storage is temporarily unavailable.'), new Promise(resolve => setTimeout(resolve, 45))]);
  }
  console.log('Owner store: fail-closed configuration, private atomic local continuity, bounded schema, token/cache deadlines, conditional Azure creation and concurrent ETag recovery pass.');
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
