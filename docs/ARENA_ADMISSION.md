# Arena admission and capacity

December 15, 2026 · Local branch study, before rollout

## Entry change

The welcome screen now draws a local chase with the game's floor, gems and creatures. It
opens no matchmaking request or gameplay socket. A visitor still downloads the web client.
Play validates the nickname, connects with the public name and waits for the first player
snapshot. Tutorial goes straight to its private lesson. A failed join leaves a retryable
dialog. An arena link requests that room at Play time and falls back to a public arena
with a temporary notice if unavailable.

The public server rejects the retired spectator handshake. A tab still running the old
welcome client at an eventual rollout may need a refresh. A fresh page uses the new client.
Avoid a rollout during a busy match. Server replacement can interrupt in-memory rooms.

## Public arena placement

The December 15 distribution branch sets a hard **30-human limit per public
arena**, including direct links. This supersedes the 32-seat proposal. The limit
applies independently to each arena. A new human takes the place of a bot until
20 humans are playing. There are 19 bots for a lone human, none at 20 or more
humans, and none after the last person leaves.

- Colyseus counts connected people and pending reservations. Its native seat check
  enforces the limit and releases abandoned reservations. Private lessons, preview
  screens and bots do not enter the public room count.
- Standard Play favors the unlocked public room with the fewest occupied seats.
  The earliest created room wins ties. In rooms with 29, 17 and 4 people the next
  ten ordinary arrivals all go to the room with four, assuming nobody leaves.
- A valid link still reaches its requested arena. A full or closed link falls
  back once with a temporary notice. There are no extra seats reserved for links.
  Nobody already playing changes rooms, loses progress or gets reset by a join.
- The [registration helper](../server/rooms/publicArena.ts) orders normal Play
  reservations within one server process. Each decision sees the previous
  reservation, even while a new arena is still initializing. Socket handshakes,
  private lessons and game updates proceed independently. The server uses the
  existing Colyseus entry points and native reservation retries.
- Keep the first human's start immediate. While a public arena has fewer than
  25 humans or reservations, route ordinary arrivals without an intentional delay.
  If pending requests exceed all remaining seats, a new room is already necessary.
  Open it early so newcomers can play together.
- When all open arenas have 25–29 seats taken, allow **350 ms** for a group of
  three to arrive. Three start a fresh arena together. If the group falls short,
  use open seats. A pair can start a room when just one seat is left.
- When all arenas are full, one arrival waits up to **1.8 seconds** for a second
  person or a vacancy. A pair can start immediately. Otherwise the solo player
  starts with bots when time runs out. No minimum number of humans is required.
  These are local tuning choices for grouping. They exclude network, initialization
  and handshake time. The clock starts at the server's receipt of each Play request.
- Requests awaiting a decision consume no seat. A new arrival, disconnect or
  departure wakes the decision early. A closed socket leaves the waiting count.
  The server rechecks occupancy and Colyseus owns the final seat reservation.
  The existing Joining… state covers this short wait. People arriving at different
  times have no group guarantee. There is no migration or public reconnect reservation.

With 300 ms of simulated room initialization, the default matchmaker with sorting
alone split one local 24-client burst into rooms of 11, 11, 1 and 1. The new path
kept all 24 together. The [reservation test](../server/tests/arena-distribution.unit.ts)
covers slow initialization, bursts, full rooms and disposal after expiry.
The [network suite](../scripts/multiplayer-smoke.mjs) checks ties, human counts
behind equal bot-filled rosters, bot replacement, direct links and departures.
The [28-tab regression](../tests/e2e/arena-admission.spec.mjs) confirms zero idle
requests or sockets, then fills 30 seats and checks full-link fallback.

## Local queue verification

Real loopback clients filled an arena to 25. Three arrivals at 0, 90 and 190 ms
landed together in a new room. With 29, 17 and 4 humans, ten more all joined the
quietest arena. With a full arena, two arrivals 650 ms apart entered the same room
in 709 ms from the first request. A lone overflow arrival took 1,851 ms including
the handshake. A separate test freed a seat during the wait and the newcomer
joined that arena.

### Bursts with a 30-human cap

The local load test used the same 0.5 vCPU and 1 GiB server quota, waves of five
clients, 12-second samples and real WebSocket updates. The first policy opened
a room only when currently pending arrivals needed it. The second includes early
grouping and the short queue. Counts depend on arrival timing. CPU, simulation
steps and p95 gaps here are for the second policy.

| Humans | First placement | With queue | Bots | Cores | Steps/s | p95 gap (ms) |
| ---: | --- | --- | ---: | ---: | ---: | ---: |
| 1 | 1 | 1 | 19 | 0.14 | 30.1 | 51 |
| 30 | 30 | 25 + 5 | 15 | 0.33 | 28.3 | 56 |
| 31 | 30 + 1 | 25 + 6 | 14 | 0.25 | 29.6 | 52 |
| 60 | 30 + 30 | 26 + 26 + 8 | 12 | 0.39 | 28.3 | 61 |
| 61 | 30 + 27 + 4 | 26 + 26 + 9 | 11 | 0.34 | 28.9 | 54 |
| 90 | 30 + 30 + 30 | 27 + 26 + 26 + 11 | 9 | 0.42 | 27.5 | 88 |
| 91 | 30 + 30 + 30 + 1 | 27 + 26 + 26 + 12 | 8 | 0.47 | 22.3 | 112 |
| 96 | 30 + 30 + 29 + 7 | 27 + 26 + 26 + 17 | 3 | 0.44 | 27.1 | 94 |
| 100 | 30 + 30 + 29 + 11 | 27 + 26 + 26 + 21 | 0 | 0.43 | 26.3 | 97 |

All nine queue runs completed with zero dropped clients or missing ping replies.
The 91-person repeat produced the same room counts, 26.7 steps/s and a 93 ms p95
gap. In the original policy a repeat at 91 gave 30 + 30 + 29 + 2. With either
policy a sufficiently isolated arrival can be the only human for a while.

A more populated new arena comes at a cost. At 30, the queued sample ran two
arenas and 15 bots instead of one all-human arena. The 90–100 samples missed
the 30 steps/s target. Treat the timing as a local comparison. Some runs shared
a host with other tests and simulated arrivals are much more regular than real
players. Keep an eye on human counts, time to join and CPU before changing spend.

```sh
SERVER_VCPU=0.5 SAMPLE_SECONDS=12 node scripts/arena-load.mjs 30:1 30:30 30:31 30:60 30:61 30:90 30:91 30:96 30:100
```

## Earlier load tests with the previous admission policy

These measurements are the baseline. See the [CPU and network comparison](ARENA_PERFORMANCE.md)
for the optimized build, deterministic replay and extra tests at the third arena boundary.

A local Linux server used the production GameRoom logic and a verified cgroup quota of
0.5 vCPU and 1 GiB, matching the configured Azure Container Apps production allocation.
Only the test subclass changed the per-room limit. Node 20 clients ran in separate
processes outside the server quota. They joined in waves of five for the completed runs, decoded real state
patches, steered and aimed about 20 times per second, cycled gameplay actions and pinged
once per second. Measurement began two seconds after ramp-up. All times below are
milliseconds. The simulation targets 30 steps per second. A patch is a state update
sent to a client, distinct from a simulation step.

| Clients | Room limit | Humans by room | Bots | Steps/s per room | p95 patch gap | WS MB/s total |
| ---: | ---: | --- | ---: | ---: | ---: | ---: |
| 1 | 48 | 1 | 19 | 30.2 | 51 | 0.018 |
| 24 | 24 | 24 | 0 | 30.2 | 52 | 0.83 |
| 32 | 32 | 32 | 0 | 30.1 | 52 | 1.42 |
| 33 | 32 | 32, 1 | 19 | 29.6 | 55 | 1.48 |
| 48 | 48 | 48 | 0 | 29.7 | 54 | 3.23 |
| 49 | 32 | 32, 17 | 3 | 28.4 | 86 | 1.89 |
| 49 | 48 | 48, 1 | 19 | 27.1 | 92 | 2.78 |
| 64 | 24 | 24, 24, 16 | 4 | 25.4 | 100 | 2.03 |
| 64 | 32 | 32, 32 | 0 | 27.3 | 91 | 2.62 |
| 64 | 48 | 48, 16 | 4 | 28.4 | 80 | 3.28 |
| 80 | 32 | 32, 32, 16 | 4 | 24.7 | 103 | 2.83 |
| 96 | 24 | 4 × 24 | 0 | 19.3 | 109 | 2.46 |
| 96 | 32 | 3 × 32 | 0 | 21.5–24.9 | 100–114 | 3.22–3.66 |
| 96 | 48 | 48, 48 | 0 | 24.9 | 102 | 5.12 |
| 100 | 32 | 32, 32, 32, 4 | 16 | 14.8–15.0 | 185–188 | 2.31–2.35 |
| 100 | 48 | 48, 48, 4 | 16 | 18.7 | 125 | 3.99 |
| 250 | 32 | 7 × 32, 26 | 0 | 7.4 | 304 | 3.88 |

The first 16-second runs used the original server with direct player joins. The 12-second
runs covered the changed server at 33, 49, 64, 80, 96, 100 and 250 clients with the same direct
joins. Ranges show repeats. One new room with 16 bots at 100 clients was particularly
expensive. At saturation, fewer steps and patches can artificially lower transmitted
bytes. There were zero missing ping replies and zero dropped clients in these rows.
The samples exclude Internet latency, TLS, hosting overhead, durable owner storage,
real user behavior, long matches and mobile rendering. The host CPU, local background
work and randomized game states can change the results.

**Overload boundary.** Both 500-client attempts failed during ramp-up. The
five-at-a-time run reached the original 180-second harness deadline. A repeat with
waves of 16 ended on a matchmaking socket hang-up. Neither produced a valid
steady-state throughput sample. No exact maximum can be inferred. The harness now
uses waves of 16 above 250 clients and a four-minute stop.

A separate 15-second comparison with **1 vCPU and 2 GiB** sustained 29.6 steps/s for 100
clients in rooms capped at 32 and 29.7 with a cap of 48. The 32 case sent 4.33 MB/s
versus 6.11 MB/s at 48, about 29% less. The 32 case used 0.80 cores versus 0.74.
A 12-second repeat at 32 measured 28.9 steps/s and 4.50 MB/s. These are short local
samples. Verify in staging before committing to an upgrade.

## Cost and rollout plan

Keep the single production replica and current spend while measuring. Check CPU,
working set, outbound bytes, restarts and player counts together. Start investigating
when sustained CPU exceeds 75% of the configured allocation or a comparable load test
falls below 28 steps/s or exceeds a 100 ms p95 patch gap. These are proposed warning
thresholds. Short bursts should not cause an automatic upgrade.

Measure per-client state traffic before buying capacity. Profile redundant updates and
test a smaller payload without reducing the visibility of incoming threats. Rehearse
with the owner store and geographically separated phones on staging before launch
traffic campaigns. Recheck [compute billing](https://learn.microsoft.com/en-us/azure/container-apps/billing)
and [outbound transfer](https://azure.microsoft.com/en-us/pricing/details/bandwidth/).
If optimization alone is insufficient, test a single larger replica first. No
infrastructure settings changed during this study.

The server currently uses per-process Colyseus rooms and matchmaking. Raising the replica
count alone risks splitting the room directory and routing a socket to a different
process than its reservation. Plan shared discovery, reservation and socket routing,
owner-state coordination and graceful draining before enabling multiple replicas.

## Reproduction

After installing both sets of dependencies and running `npm run build`, run
`node scripts/multiplayer-smoke.mjs`. For the 28-tab regression use an unused local
port 3002, set `CI=1`, `E2E_START_SERVER=1`, `ARENA_LOAD=1` and
`E2E_URL=http://127.0.0.1:3002`, then run
`npx playwright test tests/e2e/arena-admission.spec.mjs --project="Android phone (Chrome)" --workers=1`.

The [load harness](../scripts/arena-load.mjs) accepts only local test cases in
`roomLimit:clientCount` format. With no quota it runs on the local machine unrestricted.
On Linux with a user systemd session and delegated CPU and memory controllers, run

```sh
SERVER_VCPU=0.5 SAMPLE_SECONDS=16 node scripts/arena-load.mjs 48:1 24:24 32:32 48:48 24:96 32:96 48:96 32:100 48:100
SERVER_VCPU=0.5 SAMPLE_SECONDS=12 node scripts/arena-load.mjs 32:33 32:49 48:49 24:64 32:64 48:64 32:80 32:96 32:100 32:250
SERVER_VCPU=0.5 SAMPLE_SECONDS=12 node scripts/arena-load.mjs 32:500
SERVER_VCPU=1 SAMPLE_SECONDS=15 node scripts/arena-load.mjs 32:100 48:100
```

Only the game server is limited. The harness checks its actual limits and fails if
they are missing. The client and server connect only on loopback. No cloud endpoint,
production credentials or paid Azure deployment is needed.
