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

**Unchanged** — 48 public seats, bot fill to 20, current first-available matchmaking,
game physics and tutorial isolation. Connected players keep their arena when anyone joins
or leaves. This change adds no reconnect reservation or migration.

The [browser regression](../tests/e2e/arena-admission.spec.mjs) starts 20 players and 28
Chromium welcome tabs. It verifies zero matchmaking requests and zero WebSockets for the
tabs. Player 21 still joins the original arena. 27 tabs press Play together, filling the room
to 48. The final player enters a second arena. The [network suite](../scripts/multiplayer-smoke.mjs)
also exercises bot replacement and return, a refused legacy spectator connection, an open
seat after departure and a direct join without displacing other players.

## Proposed next matchmaking experiment

This is a plan. Do not change the public cap or deploy a new placement policy based on
the short load tests alone.

1. Compare 32 as the normal admission target with today's 48. Keep a small explicit
   allowance for direct room links up to a separately tested hard ceiling. Start by testing
   32 with no extra seats, then 32 plus four reserved for links. The latter is unmeasured.
2. Count playing clients and short pending Play reservations on the server. Exclude bots,
   tutorials and welcome screens. Recheck the seat atomically and retry a full or closed
   room using normal matchmaking. Honor a valid explicit link first.
3. For ordinary arrivals, favor the least populated **already open** arena below target.
   Break ties by creation time. Open one new room only when every eligible arena has reached
   target. Serialize concurrent room creation within the process. Never move, reset, or
   split established players. Leave the existing bot fill rule alone.
4. Example with target 32 and 29, 17 and 4 people in three rooms — the next ten arrivals
   go to the room with four. A lone player can still briefly open a new room at 33 or 65.
   An immediate match, no migration and no queue make that unavoidable when arrivals are
   sparse. For bursts, try keeping a group together by routing a simultaneous group of
   four to a new room when only one seat remains. Compare 31 + 4 with 32 + 3. Count
   only arrivals already pending, without adding a deliberate wait for a second player.
5. Exercise simultaneous joins, departures, links, reconnects, empty-room disposal and
   surges around 32, 64 and 96. Check occupancy, active human opponents, room lifetime,
   newcomer survival, early encounters and portrait warning visibility. Strong server
   timing alone cannot establish whether 48 feels crowded.
6. Compare server cost per player-hour, patch gaps and input delay with those gameplay
   observations. Test with humans before selecting a permanent cap.

## Local stress results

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
