import assert from 'node:assert/strict';
import { HudBackingFade, clearTextSpot, textSpots, hudFocus, hudObstruction, hudTextAlpha, paintOrder } from '../src/render/hudReadability.ts';
import { GemStreak, livePickups, pickupLabels } from '../src/render/pickupReadability.ts';
import { collectorOf, slurpPose, SLURP_MS } from '../src/render/gemCollect.ts';

const rect = { x: 10, y: 52, width: 132, height: 80 };
assert.equal(hudObstruction(rect, [{ x: 900, y: 900, radius: 200 }], 1), 0);
assert.equal(hudObstruction(rect, [{ x: 80, y: 90, radius: 25 }], 1), 1);
// Matching physical pixels and CSS units gives identical mobile/desktop overlap geometry.
const original = hudFocus(160, 170, 400, -Math.PI / 2, .6, true, 1);
const doubled = hudFocus(320, 340, 400, -Math.PI / 2, 1.2, true, 2);
assert.equal(hudObstruction(rect, original, 1), hudObstruction({ x: 20, y: 104, width: 264, height: 160 }, doubled, 2));
assert.equal(hudFocus(160, 170, 400, 0, .6, false, 1).length, 1, 'inactive airflow cannot obstruct the HUD');
assert.equal(original.length, 3, 'face and immediate active airflow use a bounded number of checks');
const edge = hudObstruction(rect, [{ x: 10 + 132 + 24, y: 90, radius: 25 }], 1);
assert(edge > 0 && edge < 1, 'edge coverage is continuous rather than binary');
const fade = new HudBackingFade();
for (let t = 0; t <= 800; t += 16) fade.update(1, t);
assert(fade.alpha >= .22 && fade.alpha < .23, 'glass becomes transparent while text is drawn separately at full alpha');
const low = fade.alpha;
assert(Math.abs(fade.update(0, 850) - low) < .005, 'brief threshold jitter cannot restore the panel');
for (let t = 1050; t <= 3000; t += 16) fade.update(0, t);
assert(fade.alpha > .998, 'clear space smoothly restores the original HUD');

// Text stays opaque over a giant's face, but fades with the glass when you're small enough to hide behind it
assert.equal(hudTextAlpha(.22, 400, 1), 1); assert.equal(hudTextAlpha(1, 40, 1), 1);
assert(hudTextAlpha(.22, 40, 1) < .35, 'a small creature shows through the whole panel');
assert.equal(hudTextAlpha(.22, 80, 2), hudTextAlpha(.22, 40, 1), 'same on any pixel density');
// Hint text keeps off the thumbstick and inside the screen
const stick = { x: 20, y: 680, width: 150, height: 150 };
assert.deepEqual(clearTextSpot([{ x: 200, y: 600 }, { x: 200, y: 500 }], 200, 20, 412, 8, [stick]), { x: 200, y: 600 });
assert.deepEqual(clearTextSpot([{ x: 200, y: 750 }, { x: 200, y: 500 }], 200, 20, 412, 8, [stick]), { x: 200, y: 500 });
assert.deepEqual(clearTextSpot([{ x: 10, y: 300 }], 200, 20, 412, 8, [stick]), { x: 108, y: 300 }, 'never cut off by the edge');
const inhale = { x: 280, y: 690, width: 120, height: 120 }, board = { x: 10, y: 52, width: 136, height: 100 };
const place = (sy: number, room = true) => clearTextSpot(textSpots(200, room ? sy + 70 : null, sy - 50, 20, 840, [stick, inhale, board]), 200, 20, 412, 8, [stick, inhale, board]).y;
assert.equal(place(400), 470, 'normally right under you');
assert(place(40) - 10 >= 152, 'near the top edge it drops below the leaderboard');
assert(place(800, false) + 10 <= 680, 'near the bottom edge it rises above the thumb controls');

const events = [{ amount: 1, at: 500 }, { amount: 2, at: 550 }, { amount: -4, at: 600 }, { amount: 500, at: 1001 }, { amount: 900, at: -200 }];
const labels = pickupLabels(events, 1000, 800, 1, false, false);
assert.deepEqual(labels.map(l => l.amount), [3, -4], 'ignore future events and older streaks; preserve actual positive and negative totals');
assert.equal(labels.length, 2, 'rapid theft and collection never create an overlapping text stack');
assert(labels[1].offsetY - labels[0].offsetY >= labels[0].fontSize + 4, 'gain and loss lanes remain separated');
for (const zoom of [.12, .25, .6, 1, 2]) {
    const pixel = 1 / zoom;
    const giant = pickupLabels([{ amount: 1, at: 1000 }], 1000, 800, pixel, true, true)[0];
    assert(giant.fontSize * zoom >= 12, 'the minimum text size stays readable as a giant zooms out');
    assert(giant.offsetY >= 64 + 8 * pixel, 'reserve the existing crown and gem label before adding pickup text');
}
const still = pickupLabels([{ amount: 1, at: 900 }], 1000, 800, 3, true, true)[0];
const stillLater = pickupLabels([{ amount: 1, at: 900 }], 1200, 800, 3, true, true)[0];
assert.equal(still.offsetY, stillLater.offsetY, 'reduced motion keeps labels still');
assert(stillLater.alpha < still.alpha, 'the reduced-motion counter still retires quietly');
assert.deepEqual(pickupLabels(events, 2000, 800, 1, false, false), [], 'expired effects leave no stale UI');
// Pickup streaks: a steady run keeps one counter climbing past the fade time instead of restarting
const run = Array.from({ length: 30 }, (_, i) => ({ amount: 1, at: i * 100 }));
const climbing = pickupLabels(run, 2950, 800, 1, false, false)[0];
assert.equal(climbing.amount, 30, 'a streak of pickups adds up while gems keep arriving');
assert(climbing.fontSize > pickupLabels([{ amount: 1, at: 2900 }], 2950, 800, 1, false, false)[0].fontSize, 'a longer streak reads a little bigger');
assert(climbing.fontSize <= Math.max(18, 12) * 1.3 + 1e-9, 'streak growth is capped');
assert.equal(pickupLabels([...run, { amount: 1, at: 4000 }], 4000, 800, 1, false, false)[0].amount, 1, 'a gap longer than the streak window starts a fresh count');
const popped = pickupLabels([{ amount: 1, at: 1000 }], 1000, 800, 1, false, false)[0];
const settled = pickupLabels([{ amount: 1, at: 1000 }], 1200, 800, 1, false, false)[0];
assert(popped.scale > 1.2 && settled.scale === 1, 'each new gem makes the counter pop, then it settles');
assert.equal(pickupLabels([{ amount: 1, at: 1000 }], 1000, 800, 1, false, true)[0].scale, 1, 'reduced motion: no pop');
assert.equal(livePickups(run, 2950, 800).length, 30, 'events stay while their streak is on screen');
assert.equal(livePickups(run, 4000, 800).length, 0, 'and are dropped once it has faded');
assert.equal(livePickups([{ amount: 1, at: 5000 }], 4000, 800).length, 1, 'staggered future events are kept until they land');
// A streak longer than the history cap still counts every gem
let long = [{ amount: 50, at: 0 }];
for (let i = 1; i <= 300; i++) { long.push({ amount: 1, at: i * 100 }); long = livePickups(long, i * 100, 800); }
assert.equal(pickupLabels(long, 30000, 800, 1, false, false)[0].amount, 350, 'compacting history keeps the streak total exact');
const streak = new GemStreak();
assert.equal(streak.add(4, 0), null); assert.equal(streak.add(5, 300), null); assert.equal(streak.add(1, 500), 10, 'crossing 10 in one streak earns the chime');
assert.equal(streak.add(1, 600), null, 'once per milestone');
assert.equal(streak.add(30, 2000), 25, 'a pause restarts the count; a single big grab can still earn it');
// Slurp: only gems that vanish against a body animate, into the nearest one
const bodies = [{ id: 'a', x: 0, y: 0, radius: 30 }, { id: 'b', x: 200, y: 0, radius: 60 }];
assert.equal(collectorOf({ x: 40, y: 0, radius: 8 }, bodies), 'a');
assert.equal(collectorOf({ x: 125, y: 0, radius: 8 }, bodies), 'b', 'the nearer rim wins');
assert.equal(collectorOf({ x: 0, y: 500, radius: 8 }, bodies), null, 'gems that vanish far from anyone (expired, reset) are not slurped');
const slurp = { x: 40, y: 0, radius: 8, color: '#fff', target: 'a', at: 0 };
const startPose = slurpPose(slurp, { x: 0, y: 0 }, 0), endPose = slurpPose(slurp, { x: 0, y: 0 }, SLURP_MS * .95);
assert(startPose && endPose && endPose.x < 5 && endPose.radius < slurp.radius, 'the gem is pulled into the centre and shrinks');
assert.equal(slurpPose(slurp, { x: 0, y: 0 }, SLURP_MS), null, 'and is gone once it arrives');
assert.deepEqual(paintOrder(new Map([['me', { width: 20 }], ['small', { width: 15 }], ['giant', { width: 200 }]]), 'me').map(([id]) => id), ['giant', 'small', 'me'], 'giants go underneath, you on top')
console.log('Gem pickup juice: streak counter, pop, milestones and slurp targeting passed.');
console.log('HUD readability: projected face/airflow, pixel-ratio parity, continuous overlap/grace, score retention, pickup totals/expiry, giant text/crown spacing and reduced motion passed.');
