// The server keeps playing through a stray fault, but exits on a burst so a clean replica can start.
import assert from 'node:assert/strict';
import { describeFault, faultCounter } from '../utils/faults';

const counter = faultCounter({ COUNT: 3, WINDOW_MS: 1000 });
assert.equal(counter.note(0), false);
assert.equal(counter.note(400), false);
assert.equal(counter.note(1500), false, 'old faults age out of the window');
assert.equal(counter.note(1600), false);
assert.equal(counter.note(1700), true, 'a burst inside the window means the process is broken');
assert.match(describeFault(new Error('boom')), /boom/);
assert.equal(describeFault('plain'), 'plain');
console.log('Fault handling passed.');
