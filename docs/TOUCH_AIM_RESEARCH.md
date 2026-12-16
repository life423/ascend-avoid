# Aiming captured rivals on a phone

December 16, 2026 · Baseline at `c717c2ff` and local client fix.

**Decision after these trials.** The user chose left-stick aiming for both
movement and shots. Right-side drags no longer aim during ordinary play.
Earlier notes about split aim describe the builds under study.

A player had trouble aiming. Drew found that pushing the stick nearly to its
edge helped. I reproduced a case where the creature visibly turns toward a
rival and the shot still flies in the previous direction.

## Before the fix

I used a local server and three clients with bots disabled. The shooter
captured a second player. A stationary, unprotected third player with four
gems and a width of 28.5 stood 5° to the right of straight up. I varied the
range and the final joystick angle independently. These are scripted cases
on Chromium (412 × 839) and WebKit (390 × 664) touch profiles. Both agreed.

| Final displayed turn | Actual turn at launch | Rival at 250 units | Rival at 520 units |
| --- | --- | --- | --- |
| 5° toward the rival | 0° | Hit | Miss |
| 6° toward the rival | 6° | Hit | Hit |

At 520 units, a 5° error puts the line of flight about 45 units from the
target center. The combined radius is 39.25 units. At 250 units the same
error puts the line about 22 units away, still close enough to hit.
These trials show a reproducible failure. They cannot estimate how often
real players encounter it.

### Reproduce the miss

1. Use the private room and capture setup in [controls-help](../tests/e2e/controls-help.spec.mjs).
   Set the shooter to 16 gems facing up. Hold inhale without dragging
   the right thumb. Capture a four-gem peer and release inhale.
2. Hold the left stick 68 pixels straight up for 740 ms. Rotate the stick
   5° clockwise at the same radius for 275 ms, lift, then wait 540 ms.
   Position the third player relative to the shooter's settled center.
3. Wait 200 ms and tap Fire. Record the local facing, last sent direction,
   server facing, first in-flight velocity and target gem count. Reset the
   room for 6° and repeat at both distances. Keep the rival at 5° throughout.

### Why it happens

- [OnlineControls](../src/core/OnlineControls.ts) uses a circular dead zone.
  With a 68 px stick, steering starts past 17 px and maxes out near 58 px.
  Loaded left-stick aim has another threshold. At 25 px I could move while
  retaining the old aim. At 26 px the direction updated. Full extension
  gives more thumb travel for fine adjustments, without increasing turn speed.
- [MultiplayerMode](../src/modes/MultiplayerMode.ts) predicts the turn locally
  but only sends an aim update when the distance between direction vectors
  exceeds 0.1. For two unit vectors this is about 5.73° from the last sent
  direction. Small changes can accumulate until they cross that threshold.
  [The server](../server/systems/inhale.ts) launches along its own facing.
- A right-thumb drag over 12 px while loaded stores a separate direction.
  A 13 px upward drag followed by release and a full left push kept the aim
  up. This supports strafing. An accidental drag can also leave a player
  wondering why the left stick no longer turns their shot.

## Ten references

I chose controls with documented behavior relevant to fine corrections,
resting thumbs, independent steering or input precision. These are reference
designs and software implementations. I did no physical controller testing
or popularity ranking. The license notes describe the linked projects.
No third-party code was imported.

| Physical controls and input systems | Lesson for Ascend Avoid |
| --- | --- |
| [Xbox / XInput](https://learn.microsoft.com/en-us/windows/win32/xinput/getting-started-with-xinput) · [DirectXTK](https://github.com/microsoft/DirectXTK/blob/main/Src/GamePad.cpp) (MIT) | Treat stick direction and distance separately. Test directional accuracy at light pressure. |
| [DualSense Edge](https://www.playstation.com/en-us/support/hardware/set-up-edge-controller/) (product guide) | Evaluate the center dead zone separately from the response curve. |
| [Steam Input](https://partner.steamgames.com/doc/features/steam_controller/input_source_modes) (product guide) | Check for stacked thresholds across the input system and the game. Keep a stable neutral position. |
| [PhobGCC](https://github.com/PhobGCC/PhobGCC-SW) (GPL-3.0) | Use repeated small movements to distinguish physical input variation from software filtering. |
| [QMK analog input](https://docs.qmk.fm/features/joystick) · [firmware](https://github.com/qmk/qmk_firmware) (GPL-2.0, mixed components) | Measure how much precision survives the trip from sampled input to final output. |

| Touch controls | Lesson for Ascend Avoid |
| --- | --- |
| [Godot Virtual Joystick](https://github.com/MarcoFazioRandom/Virtual-Joystick-Godot) (MIT) | Compare fixed, touch-anchored and following bases. Keep the origin steady during a precision drag. |
| [NippleJS](https://github.com/yoannmoinet/nipplejs) (MIT) | Separate the threshold for discrete direction events from continuous aiming. |
| [libGDX Touchpad](https://github.com/libgdx/libgdx/blob/master/gdx/src/com/badlogic/gdx/scenes/scene2d/ui/Touchpad.java) (Apache-2.0) | Check how rendered knob travel relates to normalized output near screen edges. |
| [Unity On-Screen Stick](https://docs.unity3d.com/Packages/com.unity.inputsystem@1.11/manual/OnScreen.html) · [Input System](https://github.com/Unity-Technologies/InputSystem) (Unity Companion License) | Isolate gestures so one thumb switching actions cannot interrupt another. |
| [Flame](https://docs.flame-engine.org/latest/flame/inputs/other_inputs.html) · [joystick](https://github.com/flame-engine/flame/blob/main/packages/flame/lib/src/components/input/joystick_component.dart) (MIT) | Measure angle and intensity independently when testing short drags. |

## Local fix and repeat trials

While carrying a captive, the client now sends the first aim immediately.
It coalesces changes within a simulation step (about 33 ms). During a slow
turn it can send a roughly 2° correction after 100 ms, and it sends a final
correction when the direction holds for one step. The same rule applies
during recovery. Inhale, steering, keyboard turning, projectile physics and
server simulation are unchanged. The server still fires along its current
facing, so a player who shoots mid-turn need not hit the intended target.

The same eight stationary target trials now produced eight hits, up from
six. Both profiles fired at 5° and 6° respectively at both distances.
All eight also hit with 100 ms added to outbound shooter messages after
capture. The shooter had time to settle before firing in both runs. The
[browser regression](../tests/e2e/controls-help.spec.mjs) checks a 5° turn
followed by a further 0.5°, the idle message count and actual flight angle.

### Network checks

Loaded aim uses the existing x/y message. The server already normalizes
the vector, so the client can encode each component as a signed 16-bit
integer. The maximum rounding error is below 0.0013°. The previous 5° miss
now costs one 16-byte aim message. The 6° message shrank from 28 to 16 bytes.

I sampled the built client's encoded steering and aim payloads over three
seconds of identical input plus 250 ms at rest. These figures exclude
transport headers, other messages and server updates. Finer tracking does
cost extra on a slow sweep. The old client skipped those corrections.

| Input | 60 Hz before → after (bytes) | 120 Hz before → after (bytes) |
| --- | ---: | ---: |
| Unchanged direction | 0 → 0 | 0 → 0 |
| Slow turn, 15°/s | 660 → 784 | 660 → 816 |
| Steady turn, 90°/s | 3,716 → 3,236 | 3,848 → 3,368 |
| Fast turn, 360°/s | 10,118 → 6,622 | 14,966 → 11,498 |
| Right-thumb drag, 90°/s | 1,216 → 736 | 1,216 → 736 |

The [server replay](../scripts/arena-replay.mjs) separately ran 1,200 ticks
at each of 1, 12, 32 and 48 players with identical inputs. All state and
event digests matched, with 5,382,608 encoded delta bytes both times.
This preserves the [earlier server optimizations](ARENA_PERFORMANCE.md).
Two 12-second loopback load samples with 30 clients split 25/5 across two
arenas produced no dropped clients or missing pings. Both ran below the
30 Hz target (22.14 and 22.23 ticks/s). The load script generates its own
input and does not measure the phone client or production capacity.

## Lighter left-stick trial

Local only, December 16. Both builds include the network fix and the
24 px FIRE tap tolerance. Independent right-thumb aim keeps priority for the current
captive. In this trial the left stick can turn a loaded shot at 29.4% of
its travel, down from just over 37%. Movement still starts past 25%.
The rule uses the same normalized travel and speed curve on every screen.

The [regression test](../tests/e2e/loaded-fire.spec.mjs) checks walking at
28%, aiming at 30%, and actual flight. Both Chromium and WebKit also held
the previous heading at 29.3% and turned at 29.5% in seven layouts each.
The cutoff was about 20 px at a 68 px radius and 11.8 px at a 40 px radius.

In the same three-client setup, let the shooter settle before firing at
a stationary target 520 units away. Both profiles gave the same results.

| Input on the standard stick | Earlier | Trial |
| --- | --- | --- |
| 20 px at 5° or 6°, 22 or 25 px at 5°, target at 5° | 0/8 hits | 8/8 hits |
| 26 and 68 px at 5°, target at 5° | 4/4 | 4/4 |
| Already aligned, 20 px forward and 1 px sideways | 2/2 | 2/2 |
| Already aligned, 20 px forward and 2 px sideways | 2/2 | 0/2 |

The last case moved aim by 5.71°. At 26 px, a 2 px offset gave the same
4.4° flight angle in both builds, close enough to the hit boundary that
the outcomes differed. At 68 px the offset produced 1.68° and hit in both.
These are selected edge cases, not an estimate of player hit rates.

For continuous wobble, I replayed three seconds of synthetic radial and
sideways oscillations through the client at 60 and 120 Hz. With time in
seconds, the lateral offset mixed 4 and 9 Hz sine waves at weights 0.65
and 0.35. Radial offset mixed a 3 Hz sine and a 7 Hz cosine equally.
I measured local facing after the first half second. At 20 px travel with 1 px
noise amplitude, holding steady gave peak errors of 2.79° and 2.81°.
With 2 px amplitude those rose to 4.86° and 5.31°. A stationary thumb at
center stayed neutral. The same absolute drift matters more on small
sticks. At 29.5% of travel a fixed 1 px offset changed heading by 2.85°
on a 68 px stick and 4.84° on a 40 px stick.

Across 264 input traces per browser profile, steering message counts
matched the prior build. Aim traffic rose for newly recognized fine input.
The 20 px holding trace with 2 px wobble sent 477 and 572 aim payload
bytes over three seconds at 60 and 120 Hz, respectively, up from zero.
At 40, 58 and 68 px travel, aim payload bytes and facing errors matched.
No network or simulation constants changed.

## Compact-stick wobble trial

December 16, local only. The comparison uses the same 29.4% threshold
in both builds. Constant smoothing reduced wobble but delayed clean sweeps
in the initial turning simulation. The selected version waits for two
reversals within 180 ms on a compact stick while carrying a captive.
It blends unit directions, with less smoothing as radius or reach grows.
Full-size sticks, pushes at 55% of travel or beyond and turns over 12°
respond directly. The effect clears on new touches and captive changes.
Walking and the asteroid target still use the original input.

I ran 1,260 paired scripted input traces in the compiled game across
Chromium and WebKit at simulated 60 and 120 Hz. Sizes were 568 × 240,
568 × 320, 844 × 390, 280 × 568 and a 360 × 640 full-stick control.
I repeated the three-second wobble pattern above. The table averages
per-trace RMS facing error for each task over the four compact layouts,
both browser profiles, both rates, 1 and 2 px synthetic noise, and
29.5%, 33%, 40% and 50% travel. Tracking followed a ±10° sine wave
at 0.5 Hz. These are local heading measurements, not player hit rates.

| Task | Unfiltered | Repeated reversals filtered |
| --- | ---: | ---: |
| Hold a fixed direction | 2.34° | 1.56° |
| Track a changing direction | 2.65° | 2.22° |

Eight of 128 hold traces and 22 of 128 tracking traces had higher
error, by at most 0.19° and 0.30° respectively. Average aim payload
bytes per three-second hold fell from 446 to 306, though 12 holds used
more bytes. Steering message counts matched across all 1,260 traces.

All 480 clean step comparisons (0.5°, 5°, 15°, 45°, 90° and 160° at
four stick positions) started turning, sent the final aim and reached
the requested heading on the same frames as before. Immediately after
forced wobble, a held small correction took up to 16.7 ms at 60/120 Hz,
22.2 ms at 90 Hz and 33.3 ms at 30 Hz to reach the exact input direction.
These timings exclude network and body turn time. Large turns and new
touches responded on the first sample. Twelve local multiplayer cases
verified the flight angle after a 45° turn, more wobble and a held 0.5°
correction. See the [compact-stick regression](../tests/e2e/loaded-fire.spec.mjs).

An isolated shift can be intentional and still passes through. Rapid
deliberate back-and-forth corrections can feel softened. Physical thumb
feel and the frequency of these cases in ordinary play remain unmeasured.

## Pixel Chrome check

December 16, local build, physical Pixel 11 Pro XL running Chrome. Inputs
were scripted. Fullscreen portrait (448 × 997) used the full 68-unit stick
and skipped damping. Fullscreen landscape (997 × 448) used a 63.47-unit
stick. In both, a 28% push preserved aim, a 31% push turned it, and a
settled 45.5° correction launched within 0.01° of the displayed heading.

Landscape damping depended on touch cadence. During repeated scripted
reversals, input gaps with an 8.5 ms median activated damping in 97/172
sampled frames. Gaps with medians of 16.7 and 50 ms gave zero active
frames in those runs. Input delivery over Wi-Fi varies. A separate
controlled replay at 120 Hz confirmed that changing the input every two
frames worked, but every three frames cleared the reversal history between
changes. The original 12 ms settle check also cleared reversal history.

## Pixel timing fix

Local only, December 16. Holding a direction still settles the input at
12 ms. The compact stick keeps recent reversals until an 80 ms hold.
Returning to center, releasing the stick and changing captives still reset
the filter. A brief dip below the aiming threshold followed by movement
at a different angle preserves reversal history within the 180 ms window.
The [input regression](../tests/e2e/loaded-fire.spec.mjs) covers repeated
frames, irregular gaps, that dip, a fine adjustment and a deliberate pause.

The Pixel 11 Pro XL ran the local build in Chrome with scripted touches.
The table compares the raw stick angle and the requested heading in the
same landscape run, using RMS angular error during repeated wobble.

| Median gap between delivered moves | Raw | Filtered |
| --- | ---: | ---: |
| 49.8 ms | 4.33° | 3.97° |
| 42.1 ms | 4.29° | 3.98° |
| 16.7 ms | 4.20° | 3.86° |
| 8.8 ms | 4.21° | 3.42° |

Portrait used the full-size stick and passed input through unchanged.
In all five runs the input handler accepted a 45° turn and subsequent
0.5° correction on the first sample. Each settled shot launched within
0.01° of the final heading. Timing here excludes network and body turn
time. Human perception remains untested.

Across 480 clean simulated steps, the first response, final send and
settling frame matched the previous build. Across 1,512 mixed-cadence
replays, steering message counts matched. Clean tracking was unchanged.
With noise overlaid on a moving target, requested aim was steadier, but
mean RMS body tracking error rose by about 0.04° on the Pixel landscape
profile and 0.15° at 568 × 320. Check deliberate rapid reversals in play.

## Remaining playtest

Ask new players to hit stationary and moving rivals using short and long
drags. Compare
time to line up, angle error, misses, unwanted movement and messages per
second. Keep hit size, damage and auto-aim unchanged during these trials.
