import assert from 'node:assert/strict';
import { arenaInviteUrl } from '../src/network/arenaLink';

const id = 'Arena_42-r';
const expected = 'https://ascendavoid.com/?room=' + id;
for (const host of ['ascendavoid.com', 'www.ascendavoid.com', 'ascend.drewclark.io']) {
    assert.equal(arenaInviteUrl(id, new URL('https://' + host + '/?private=value#other')), expected);
}
const app = new URL('capacitor://localhost/');
assert.equal(arenaInviteUrl(id, app), expected);
assert.equal(arenaInviteUrl(id, app, 'wss://ascendavoid.com'), expected);
assert.equal(arenaInviteUrl(id, app, 'wss://staging.example:4443/game'), 'https://staging.example:4443/?room=' + id);
for (const invalid of ['invalid', 'ws://localhost', 'wss://user:secret@example.com']) {
    assert.equal(arenaInviteUrl(id, app, invalid), undefined);
}
assert.equal(arenaInviteUrl(id, new URL('file:///game')), undefined);
assert.equal(arenaInviteUrl(id, new URL('http://localhost:3002/#secret')), 'http://localhost:3002/?room=' + id);
assert.equal(arenaInviteUrl('invalid&extra', app), undefined);
console.log('Room links verified for production, aliases, packaged apps and staging.');
