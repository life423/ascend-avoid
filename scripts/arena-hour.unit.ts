import assert from 'node:assert/strict';
import { ARENA_HOUR, arenaHourMessage, arenaHourStatus, centralInstant } from '../src/ui/arenaHour';

const at = (iso: string) => new Date(iso);
const week = { ...ARENA_HOUR, firstDay: '2026-12-19', lastDay: '2027-01-03' };

// 2 PM Central is 20:00 UTC in winter and 19:00 UTC in summer.
assert.equal(centralInstant('2026-12-19', 14).toISOString(), '2026-12-19T20:00:00.000Z');
assert.equal(centralInstant('2027-07-04', 14).toISOString(), '2027-07-04T19:00:00.000Z');
assert.equal(centralInstant('2027-03-14', 14).toISOString(), '2027-03-14T19:00:00.000Z'); // DST starts that morning

// Before, during and after one day's hour, and past the last day.
assert.equal(arenaHourStatus(at('2026-12-18T12:00:00Z'), week).kind, 'next');
assert.deepEqual(arenaHourStatus(at('2026-12-19T19:59:00Z'), week), {
    kind: 'next', start: at('2026-12-19T20:00:00Z'), end: at('2026-12-19T21:00:00Z'),
});
assert.equal(arenaHourStatus(at('2026-12-19T20:30:00Z'), week).kind, 'live');
assert.equal((arenaHourStatus(at('2026-12-19T21:00:00Z'), week) as { start: Date }).start.toISOString(), '2026-12-20T20:00:00.000Z');
assert.equal(arenaHourStatus(at('2027-01-03T20:59:00Z'), week).kind, 'live');
assert.equal(arenaHourStatus(at('2027-01-03T21:00:00Z'), week).kind, 'over');
assert.equal(arenaHourMessage(at('2027-01-04T12:00:00Z'), 'America/Chicago', week), null);

// Visitors see their own time, with Central alongside when it differs.
const msg = (iso: string, zone: string) => arenaHourMessage(at(iso), zone, week)!.headline;
assert.equal(msg('2026-12-19T15:00:00Z', 'America/Chicago'), 'Next Arena Hour: today at 2 PM Central.');
assert.equal(msg('2026-12-19T15:00:00Z', 'America/New_York'), 'Next Arena Hour: today at 3 PM (2 PM Central).');
assert.equal(msg('2026-12-19T15:00:00Z', 'America/Los_Angeles'), 'Next Arena Hour: today at 12 PM (2 PM Central).');
assert.equal(msg('2026-12-19T22:00:00Z', 'America/Chicago'), 'Next Arena Hour: tomorrow at 2 PM Central.');
assert.equal(msg('2026-12-19T15:00:00Z', 'Asia/Kolkata'), 'Next Arena Hour: tomorrow at 1:30 AM (2 PM Central).');
assert.equal(msg('2026-12-19T15:00:00Z', 'Europe/London'), 'Next Arena Hour: today at 8 PM (2 PM Central).');
assert.equal(msg('2026-12-17T15:00:00Z', 'America/Chicago'), 'Next Arena Hour: Saturday, Dec 19 at 2 PM Central.');
assert.equal(msg('2026-12-19T20:10:00Z', 'America/New_York'), 'Arena Hour is on now, until 4 PM.');

// Calm wording for kids: no countdowns, streaks or loss language.
const all = [
    arenaHourMessage(at('2026-12-19T15:00:00Z'), 'America/Chicago', week)!,
    arenaHourMessage(at('2026-12-19T20:10:00Z'), 'America/Chicago', week)!,
];
for (const { headline, detail } of all) {
    assert.doesNotMatch(headline + detail, /streak|miss|lose|hurry|only|left|minutes|seconds|don.t/i);
}
assert.equal(all[0].detail, 'A set time each day for people to play together, through Jan 3. At other times you’ll mostly meet bots.');
console.log('Arena Hour schedule verified across time zones, daylight saving and the final day.');
