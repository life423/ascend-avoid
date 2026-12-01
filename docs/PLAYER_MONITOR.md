# Private player monitor

The December 1 request is to count real player arrivals and departures and notify
the owner so they can join. The user explicitly restricts alerts to their own
authorized devices; ordinary players and installed Android apps must not receive
these alerts or notification permission prompts.

## Counting and joining

- A client is counted only after actual Play creates its player in the room.
  Opening the entry screen's spectator preview does not count as playing.
- Server-generated bots are excluded. Private practice is counted separately and
  never sends public-arena alerts or exposes a private lesson join link.
- Knockout and respawn are game events, not arrivals or departures. Reconnecting
  or refreshing can start another session. Counts describe non-bot client
  sessions, not independently verified unique people; no browser fingerprint or
  permanent visitor ID is added.
- Names, room/session identifiers, timestamps and session durations are retained
  within a 30-day window in the private store, capped at the latest 9,000 records
  or 3 MiB of session detail. If capacity truncates history, the dashboard labels
  totals as retained records rather than complete 30-day totals. The running
  server owns current online state.
  Sessions interrupted by a restart are labeled using their last recorded
  heartbeat; this is an approximate end, not a fabricated exact departure.
- An authenticated owner connection is labeled as the owner and excluded from
  other-player totals and notifications. Public clients cannot claim owner status
  through join options or a nickname.
- `https://ascendavoid.com/?room=ROOM_ID` opens the requested public arena's normal
  entry screen. A full, closed or inappropriate room falls back once to normal
  public matchmaking with contextual entry feedback. It does not grant access to
  a private tutorial or confer any gameplay advantage.

## Private access and notifications

The private page is `/owner/`; it has no public game-menu link. It requires a
server-configured owner access key, uses an expiring HttpOnly/Secure/SameSite
cookie in production and never embeds the key in JavaScript, a URL or browser
storage. Data and device-management endpoints require authentication; mutations
also require the expected origin. Access is disabled when credentials or a
durable store are not configured. The development-only Colyseus monitor remains
disabled in production.

Only an explicit **Enable alerts on this device** action on the authenticated
owner page requests notification permission and registers that device. Its
service worker is scoped to `/owner/`, not the public game. The server sends
encrypted Web Push only to the private authorized-device registry. Push endpoints
and cryptographic keys must not enter ordinary diagnostic logs or public API
responses. Devices can be removed from the owner page. Logging out does not remove
an approved device; remove it separately when it should stop receiving alerts.

Arrival alerts are limited to public, non-owner joins and throttled to avoid
bursts. Clicking an arrival alert opens the corresponding public arena. Test
alerts target only the chosen authorized device. Browser/OS permission, browser
background operation and the push provider still determine delivery; do not
claim a physical phone test from a stubbed transport or emulated browser.

## Persistence and setup

The existing production Container App has no durable disk. Local JSON/SQLite on
its container filesystem would disappear on deployment. Production therefore
uses a dedicated private Azure block blob and the Container App's managed
identity, with access limited to its monitor container. This requires configuring
the storage resource and identity separately; the implementation must not
silently borrow the portfolio or educational applications' data stores.

`node scripts/owner-monitor-config.mjs` generates the owner access key and VAPID
pair once in `~/.ascend-avoid/owner-config.json`. It prints the path, not the
secrets, and refuses to overwrite existing credentials. Keep that file private
and outside Git, screenshots, public posts and build artifacts.

Configuration names are documented in `.env.example`. Never use `VITE_` for these
values. Azure stores `OWNER_ACCESS_KEY` and `OWNER_PUSH_PRIVATE_KEY` as secrets.
`OWNER_PUSH_PUBLIC_KEY` may be public; it does not authorize registrations.
The default contact URI is the game's privacy page. Keep the pair stable so
previously authorized devices keep working across deployments.

For local review only, set `OWNER_DATA_FILE` to a private ignored `.tmp/` path.
The file adapter is rejected in production. Production `OWNER_BLOB_URL` uses HTTPS
and managed identity without an embedded SAS token. Conditional blob updates
prevent concurrent processes from overwriting each other's changes. Storage
outages must not block gameplay and must be visible in the owner dashboard.
Active connections persist a last-known heartbeat every 30 seconds. Empty arenas
avoid those writes and sweep expired records hourly. Session changes and device
enrollment/delivery updates also write the store.

The live app currently uses one replica and Single revision mode. Online counts
belong to that running process; this is not a distributed presence system.
Rolling-deployment transitions are approximate and explicitly interrupted.
Revisit presence ownership before enabling multiple simultaneous replicas.

Microsoft documents [Container Apps managed identity](https://learn.microsoft.com/en-us/azure/container-apps/managed-identity)
and [conditional Blob writes](https://learn.microsoft.com/en-us/rest/api/storageservices/put-blob).
Blob storage is usage-based; final provisioning and live-device enrollment are
separate release steps. Local test results and production/device verification
must be recorded before claiming the feature live.
The [reviewed Azure setup](OWNER_MONITOR_AZURE.md) includes an offline preview,
resource scope and usage estimate; it requires an explicit apply action after
the owner approves the new usage.

## Local verification — December 1, 2026

- Four owner suites pass: authentication, storage continuity/concurrency, push
  enrollment/delivery filtering/failures and actual room lifecycle hooks. Failures
  injected by tests are expected and do not block play. Idle-write cadence and
  shared-ingress login availability have explicit regressions.
- Twelve browser cases pass across desktop Chromium, desktop Firefox, and
  Android phone/tablet-sized Chromium browsers. They use actual Play, room joining, name edits
  and disconnects; they verify signed owner identity, no public notification
  prompt/worker, bots excluded, recorded departure and stale-room fallback.
- Phone, tablet and desktop layouts were rendered and inspected. A separate UI
  fixture checks notification denial, revocation, safe player-name rendering,
  44px actions, login/logout, keyboard access and horizontal overflow. Fixture
  push responses are not evidence of delivery to a real phone.
- The existing gameplay regression suite and all 19 multiplayer scenarios pass.
  Type checks, production packaging and synced schema checks pass. Full lint has
  no errors and retains existing warnings; public owner JavaScript has separate
  syntax checks because it is outside the TypeScript lint configuration.
- Local validation above preceded production provisioning. It does not establish
  real Azure persistence, real Web Push or physical-device delivery.

## Approved production configuration — December 1, 2026

The owner explicitly approved the new storage charge and merge/deployment after
CI passes. Setup created `ascendavoidwatchdc3874fb` in `ascend-avoid-rg`, East US,
using private Hot/LRS storage, disabled anonymous/shared-key access and TLS 1.2.
The app's system identity has the container-scoped grant, and its six owner
settings reference three private app secrets plus the canonical origin/contact
and blob URL. Credentials remain outside Git in the owner's private profile.

The actual setup found multiple Azure CLI installations; selecting the first
resolved executable fixed preflight without exposing credentials. The app's
settings verification succeeded. The released feature image, live persistence,
device enrollment and delivery still require the rollout checks below.

The final UI pass also checks five narrow/enlarged-text fixture profiles without
horizontal overflow, visible keyboard focus and eight sampled text contrast
pairs above 10.5:1. The 200-row fixture refresh measured 13.4ms locally; this is
not production performance or a physical device measurement.

Internal UI review: hierarchy, consistency, responsiveness and feedback 9/10;
accessibility and performance 8/10. Follow up with assistive-technology testing
and measured page performance on an enrolled device. These are review heuristics,
not measured usability scores or a claim of perfection.
