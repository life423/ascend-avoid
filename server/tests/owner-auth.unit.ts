import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { OwnerAuth } from '../owner/auth';

const key = 'test-only-owner-key-with-32-or-more-characters';
let now = Date.now();
const auth = new OwnerAuth(key, () => now);
function request(body: unknown = {}, cookie = '', remoteAddress = '127.0.0.1'): Request {
  return { body, headers: { cookie }, socket: { remoteAddress } } as unknown as Request;
}
function response() {
  const headers = new Map<string, string>();
  let code = 200;
  let body: unknown;
  const value = {
    setHeader(name: string, text: string) { headers.set(name.toLowerCase(), text); },
    status(status: number) { code = status; return value; },
    json(data: unknown) { body = data; return value; },
  };
  return { value: value as unknown as Response, headers, get code() { return code; }, get body() { return body; } };
}

assert.equal(new OwnerAuth('').configured, false);
assert.equal(new OwnerAuth('short').configured, false);
assert.equal(auth.isOwner(request()), false);
const denied = response(); auth.login(request({ key: 'wrong' }), denied.value);
assert.equal(denied.code, 401); assert.equal(denied.headers.has('set-cookie'), false);
const accepted = response(); auth.login(request({ key }), accepted.value);
assert.equal(accepted.code, 200);
const cookie = accepted.headers.get('set-cookie') || '';
assert(cookie.includes('HttpOnly')); assert(cookie.includes('SameSite=Strict')); assert(cookie.includes('Path=/'));
assert.equal(cookie.includes(key), false);
assert.equal(auth.isOwner(request({}, cookie)), true);
const changed = cookie.replace(/ascend_owner=./, 'ascend_owner=0');
assert.equal(auth.isOwner(request({}, changed)), false, 'changing a signed timestamp cannot forge an owner session');
assert.equal(new OwnerAuth(key + '-rotated').isOwner(request({}, cookie)), false);
assert.equal(auth.isOwner(request({}, cookie.split(';')[0] + '.extra')), false);
now += 8 * 24 * 60 * 60 * 1000;
assert.equal(auth.isOwner(request({}, cookie)), false, 'expired sessions cannot authorize a subscription');
const limited = new OwnerAuth(key, () => now);
for (let attempt = 0; attempt < 9; attempt++) {
  const res = response(); limited.login(request({ key: 'wrong' }), res.value);
  assert.equal(res.code, attempt === 8 ? 429 : 401);
}
const behindSameProxy = response(); limited.login(request({ key }), behindSameProxy.value);
assert.equal(behindSameProxy.code, 200, 'failed attempts behind shared ingress cannot lock out the real owner');
const bounded = new OwnerAuth(key, () => now);
for (let index = 0; index < 1100; index++) {
  bounded.login(request({ key: 'wrong' }, '', 'test-source-' + index), response().value);
}
assert.equal((bounded as unknown as { attempts: Map<string, unknown> }).attempts.size, 1024, 'failure buckets stay bounded');
const logout = response(); auth.logout(logout.value);
assert(logout.headers.get('set-cookie')?.includes('Max-Age=0'));
console.log('Owner authentication: fail-closed setup, private signed cookie, tamper/rotation/expiry, throttling and logout pass.');
