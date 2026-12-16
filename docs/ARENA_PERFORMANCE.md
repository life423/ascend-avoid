# Arena CPU and network comparison

December 15, 2026 · Local tests against the welcome-screen revision `d55ec2b`

**Keep the current allocation.** One full 48-player arena held near 30 simulation
steps per second using 0.25 CPU cores and 2.02 MB/s of outbound WebSocket traffic,
down from 0.34 cores and 3.23 MB/s in the original 16-second sample. A second
12-second comparison measured 0.34 → 0.26 cores and 2.90 → 2.01 MB/s.
The single-human case still runs 19 bots. That case used 0.15 → 0.13 cores.
A welcome screen still uses no arena seat or gameplay socket.

The first expensive transition near two full rooms occurred at **97** players under
the previous 48-seat policy. Player 97 starts a third arena with 19 bots. The arena
simulation still misses its target under that load. See the separate
[30-seat matchmaking study](ARENA_ADMISSION.md#public-arena-placement) for the new limits. These runs say nothing about how crowded a 48-player arena feels.

## What changed

- Rebuild one reusable grid of gem IDs per arena before the movement pass. Visit
  only cells intersecting the swept pickup box plus the gem radius. Resolve IDs
  against the live collection in player order and run the original pickup check.
  Single-player states still use the full scan. Any new spill during this pass
  has a pickup delay. Revisit indexing if adding instantly collectible drops here.
- Skip impossible contacts before expensive distance checks, share the current
  black-hole rims for the movement pass and avoid projecting interior gems onto
  rounded walls. Settled gem spacing uses numeric cell keys.
- Encode only player x, y, facing and ordinary velocity components as 32-bit
  floats. The server simulates with the original full-precision numbers. The
  reflected client can see tiny differences in motion samples. In the
  [codec test](../server/tests/arena-efficiency.unit.ts) the absolute error was
  under 0.00025 in each field's units. Width, height, timers, scores, flight
  velocity, simulation and patch rates are unchanged. No threats are filtered out.

## Replay check

Four seeded local simulations used fixed clocks and inputs, with 1,200 ticks
each. Every pre-encoding synchronized state, emitted event sequence, field count,
next gem ID and random generator position matched. The replay included 63
captures, 60 launches, 23 impacts, 25 gust hits and eight deployments.
The server encoded **28.1% fewer state delta bytes** for identical play.
The comparison excludes the initial handshake and full snapshot. It covers
these scenarios only and cannot establish universal gameplay equivalence.

| Scripted players | Before (bytes) | After (bytes) | Matching SHA-256 prefix |
| ---: | ---: | ---: | --- |
| 1 | 966,683 | 703,656 | `8ab5fafdc32c` |
| 12 | 1,341,655 | 1,010,206 | `3f3692fe02e2` |
| 32 | 2,109,503 | 1,493,327 | `631324d0c938` |
| 48 | 3,068,771 | 2,175,419 | `eed81f1fe0e2` |
| **Total** | **7,486,612** | **5,382,608** | |

Run [arena-replay.mjs](../scripts/arena-replay.mjs) in a fresh process against
each built server with the same Node version and dependencies. Compare the full
digests and event totals. Byte counts should differ.

```sh
node scripts/arena-replay.mjs /path/to/baseline/server/dist
node scripts/arena-replay.mjs server/dist
```

## Local load tests

[Original harness and commands](ARENA_ADMISSION.md#reproduction). Node 20 clients
ran outside the server quota on loopback. They joined in waves, decoded updates
and sent movement and aim about 20 times per second. Each measured group followed
a two-second settling period. The tables show **before → after** for matching
seat limits, player counts and sample times. Only the test room overrides the
48-seat limit. CPU is average cores consumed by the server. Steps are per room.
The p95 gap is the 95th percentile of time between consecutive client state
updates. WS traffic is aggregate outbound decimal kB/s.

These are short samples with random game activity. Some independent runs shared
the host with separate quotas. They exclude mobile network delays, TLS, cloud
infrastructure and durable owner storage. They cannot predict Azure bills or
guarantee a safe player limit. At overload the faster server may send more
updates per second, so total traffic can rise despite smaller updates.

### Existing allocation simulated locally, 0.5 vCPU and 1 GiB

| Clients | Seats | Bots | Sample (s) | CPU cores | Steps/s | p95 gap (ms) | WS kB/s |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 48 | 19 | 16 | 0.15 → 0.13 | 30.16 → 30.11 | 51.1 → 50.8 | 17.6 → 13.2 |
| 24 | 24 | 0 | 16 | 0.21 → 0.14 | 30.15 → 30.09 | 51.7 → 51.5 | 831.2 → 526.4 |
| 32 | 32 | 0 | 16 | 0.23 → 0.17 | 30.09 → 30.17 | 52.3 → 51.8 | 1423.0 → 967.3 |
| 33 | 32 | 19 | 12 | 0.39 → 0.26 | 29.57 → 29.98 | 54.7 → 51.9 | 1477.2 → 1010.3 |
| 48 | 48 | 0 | 16 | 0.34 → 0.25 | 29.73 → 29.78 | 54.5 → 53.2 | 3227.1 → 2022.3 |
| 49 | 32 | 3 | 12 | 0.41 → 0.29 | 28.39 → 30.05 | 86.3 → 52.2 | 1886.1 → 1324.8 |
| 49 | 48 | 19 | 12 | 0.45 → 0.34 | 27.09 → 29.89 | 92.3 → 52.4 | 2781.3 → 1929.7 |
| 64 | 24 | 4 | 12 | 0.48 → 0.35 | 25.44 → 29.66 | 99.9 → 52.2 | 2033.0 → 1422.3 |
| 64 | 32 | 0 | 12 | 0.44 → 0.30 | 27.34 → 29.79 | 91.4 → 52.4 | 2623.4 → 1897.8 |
| 64 | 48 | 4 | 12 | 0.44 → 0.33 | 28.43 → 29.16 | 80.0 → 52.4 | 3283.9 → 2215.9 |
| 80 | 32 | 4 | 12 | 0.49 → 0.39 | 24.70 → 28.58 | 102.8 → 53.2 | 2830.4 → 2166.2 |
| 96 | 24 | 0 | 16 | 0.50 → 0.43 | 19.32 → 28.20 | 108.5 → 78.2 | 2462.8 → 2083.9 |
| 96 | 32 | 0 | 12 | 0.50 → 0.40 | 21.54 → 28.44 | 114.1 → 76.7 | 3216.8 → 2762.2 |
| 96 | 32 | 0 | 16 | 0.50 → 0.40 | 24.87 → 28.45 | 99.6 → 75.4 | 3658.4 → 2663.2 |
| 96 | 48 | 0 | 16 | 0.49 → 0.39 | 24.88 → 29.09 | 102.1 → 53.6 | 5117.6 → 3861.7 |
| 100 | 32 | 16 | 12 | 0.50 → 0.48 | 14.80 → 23.05 | 187.6 → 109.3 | 2348.3 → 2293.4 |
| 100 | 32 | 16 | 16 | 0.50 → 0.49 | 15.00 → 24.14 | 184.8 → 103.2 | 2306.9 → 2412.4 |
| 100 | 48 | 16 | 16 | 0.50 → 0.49 | 18.73 → 23.03 | 124.6 → 107.0 | 3993.0 → 3349.8 |
| 250 | 32 | 0 | 12 | 0.50 → 0.50 | 7.37 → 8.52 | 304.2 → 260.4 | 3882.3 → 3307.9 |

All completed cases had zero dropped clients and zero missing ping replies.
At 250 clients the simulation ran at just 8.5 steps/s. The original 500-client
test could not complete. The optimized run with 16-client waves also failed
during admission with a socket hang-up after 448 confirmed joins. That count
is the last confirmed group, not sustained capacity.

### Extra comparison near the third arena, same half-core quota

| Clients | Seats | Bots | Sample (s) | CPU cores | Steps/s | p95 gap (ms) | WS kB/s |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 96 | 48 | 0 | 16 | 0.50 → 0.40 | 23.24 → 27.31 | 114.6 → 88.4 | 4882.7 → 3597.8 |
| 97 | 48 | 19 | 16 | 0.50 → 0.47 | 17.35 → 25.79 | 170.6 → 100.2 | 3743.2 → 3575.3 |
| 100 | 48 | 16 | 16 | 0.50 → 0.45 | 17.00 → 25.66 | 178.7 → 101.2 | 3630.9 → 3415.8 |
| 110 | 48 | 6 | 16 | 0.50 → 0.47 | 18.67 → 24.84 | 119.9 → 103.1 | 4125.5 → 3702.5 |

Repeat using `SERVER_VCPU=0.5 SAMPLE_SECONDS=16 node scripts/arena-load.mjs 48:96 48:97 48:100 48:110`.
The 96-player repeat missed the proposed 28 steps/s warning threshold. Allow
headroom and track real timings before changing any room or hosting limits.

### Local comparison only, 1 vCPU and 2 GiB

| Clients | Seats | Bots | Sample (s) | CPU cores | Steps/s | p95 gap (ms) | WS kB/s |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 32 | 16 | 15 | 0.80 → 0.61 | 29.62 → 29.67 | 57.5 → 55.6 | 4328.6 → 2941.7 |
| 100 | 48 | 16 | 15 | 0.74 → 0.60 | 29.67 → 29.98 | 58.8 → 56.7 | 6113.0 → 4022.4 |
| 100 | 32 | 16 | 12 | 0.79 → 0.62 | 28.88 → 29.89 | 64.3 → 55.5 | 4499.0 → 2995.6 |

The 12-second repeat uses `SERVER_VCPU=1 SAMPLE_SECONDS=12 node scripts/arena-load.mjs 32:100`.
No Azure configuration or releases changed.
