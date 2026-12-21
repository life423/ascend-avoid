import assert from 'node:assert/strict';
import { CATCH_RATIO, inhaleReach, predatorAlpha, pullerOf, threatChip } from '../src/render/threatRules';
import { knockoutText, wrapText } from '../src/ui/knockoutCause';
import type { SyncedGameState, SyncedPlayer } from '../src/types/synced';

// The ring follows the server's own capture rule, both ways, for bots and players alike.
const me = 40, big = me * CATCH_RATIO, almost = big - .5;
assert.equal(predatorAlpha(me, almost, 0), 0, 'a creature that cannot catch you gets no ring, however close');
assert.equal(predatorAlpha(me, big, 0), 1, 'exactly catch-sized and touching: full ring');
assert.equal(predatorAlpha(me, big, inhaleReach(big)), 1, 'inside its airflow reach: full ring');
const just = predatorAlpha(me, big, inhaleReach(big) + 1), far = predatorAlpha(me, big, inhaleReach(big) * 2 + 400);
assert(just > .99 && just < 1, 'the ring fades continuously, never pops');
assert.equal(far, 0, 'distant creatures carry no ring, so the screen stays calm');
assert.equal(predatorAlpha(big, me, 0), 0, 'smaller creatures are never marked as danger');

const body = (p: Partial<SyncedPlayer>): SyncedPlayer => ({ state: 'alive', width: me, height: me, capturedBy: '', flying: false, inhaling: false, latchTarget: '', name: 'Bot', ...p }) as SyncedPlayer;
const arena = (players: Record<string, SyncedPlayer>) => ({ players: new Map(Object.entries(players)) }) as unknown as SyncedGameState;
const name = (_id: string, p: SyncedPlayer) => String(p.name);
const local = body({});
assert.equal(threatChip(arena({ me: local, b: body({ width: 90, inhaling: true, latchTarget: 'x' }) }), local, 'me', name), null, 'an airflow aimed elsewhere is not a pull on you');
assert.equal(threatChip(arena({ me: local, b: body({ width: 45, inhaling: true, latchTarget: 'me' }) }), local, 'me', name), null, 'a near-sized inhaler steals gems but cannot catch you: no pull chip');
assert.deepEqual(threatChip(arena({ me: local, b: body({ width: 90, inhaling: true, latchTarget: 'me' }) }), local, 'me', name), { kind: 'pulled', text: 'Pulled in! Swim sideways' });
const held = body({ capturedBy: 'b' });
assert.deepEqual(threatChip(arena({ me: held, b: body({ width: 90, name: 'Luna' }) }), held, 'me', name), { kind: 'caught', text: 'Caught by Luna' });
assert.equal(threatChip(arena({ me: body({ flying: true }), b: body({ width: 90, inhaling: true, latchTarget: 'me' }) }), body({ flying: true }), 'me', name), null);
assert.equal(pullerOf(arena({ me: local, b: body({ width: 90, inhaling: true, latchTarget: 'me', state: 'knockedOut' }) }), local, 'me'), null);

// The knockout card blames the captor who fired you, not the creature you were fired into.
const at = 1;
const fired = knockoutText({ how: 'cannonImpact', by: 'Luna', at, surface: 'player', struck: 'Wave' }, true);
assert.equal(fired.title, 'Caught and fired by Luna');
assert.equal(fired.detail, 'You crashed into Wave');
assert.match(fired.tip ?? '', /swallow/);
assert.equal(knockoutText({ how: 'cannonImpact', by: 'Luna', at, surface: 'wall' }, true).detail, 'You hit the arena wall');
assert.match(knockoutText({ how: 'cannon', by: 'Rex', at }, true).tip ?? '', /arrow/);
assert.deepEqual(knockoutText({ how: 'cannon', by: 'Rex', at }, false), { title: 'Hit!' }, 'an uncredited knockout claims no cause');
assert.equal(knockoutText({ how: 'burnup', by: 'Someone', at }, true).title, 'Burned up in flight');
assert.equal(knockoutText({ how: 'pinwheel', by: 'Rex', at, title: 'Hit by Rex’s Pinwheel' }, true).title, 'Hit by Rex’s Pinwheel');

// Tips wrap on a narrow phone instead of being squashed.
const measure = (t: string) => t.length * 8;
const lines = wrapText(fired.tip!, 300, measure);
assert(lines.length > 1 && lines.every(l => measure(l) <= 300), 'every wrapped line fits');
assert.equal(lines.join(' '), fired.tip);
assert.deepEqual(wrapText('short', 300, measure), ['short']);
console.log('Threat cues: capture-rule rings, fade, pull/caught chips, knockout blame and tip wrapping passed.');
