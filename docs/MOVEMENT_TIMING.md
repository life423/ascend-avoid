# Shared movement timing · local trial, December 28

Andrew reports lag when steering and skipping bots on both phone and laptop web play.
The earlier Chrome sample showed uneven position increments during regular animation
callbacks. Installed Android screenshots and scheduling data cannot establish visual
smoothness. Sprite caching remains an untested hypothesis.

The browser uses the animation timestamp for walking. Local prediction compares
each server position with interpolated history at patch receipt minus the existing
RTT + 50 ms estimate. Limit the age adjustment to 100 ms during an outage.
Correction strength scales with elapsed time. Remote bodies use two 20 ms filters
in series in place of closing 35% of the gap each frame. This trades some tracking
delay for steadier motion. Check turns, contact, aiming and flight in live play.

Run `node --require tsx/cjs --test --test-concurrency=1 tests/movement-timing.test.cts`.
For straight movement, compare standard deviation of frame distances divided by
their mean after warmup. Simulate 30 Hz ticks, 20 Hz patches and 60 ms RTT.
At 60/120 Hz respectively, local variation fell from 10.1/20.6% to 5.2/5.2%
and remote variation from 39.8/77.6% to 23.4/26.3%. These synthetic results
do not measure input latency, server load, frame presentation or live network jitter.
The trial is unshipped and still needs browser and phone verification.
