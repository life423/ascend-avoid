# Owner monitor: reviewed Azure setup

This is a proposed setup, not evidence of a live deployment. New Azure storage
usage requires the owner's explicit approval before applying. Preparing or
committing this script does not approve billing. See [the feature contract and
verification record](PLAYER_MONITOR.md).

## Resources and access

The setup targets the existing `ascend-avoid` Container App in
`ascend-avoid-rg`, `eastus`, in an explicitly selected subscription. It creates
one dedicated `StorageV2` account with **Standard_LRS / Hot** and the private
`player-monitor` container. The game creates `owner-monitor.json` on its first
conditional write. The script never initializes or replaces this history blob.

HTTPS and TLS 1.2 are required. Anonymous blob access and Shared Key access are
disabled. The standard HTTPS storage endpoint remains reachable over the public
network; data requests require Microsoft Entra authentication. This is private
data access, not a VNet/private endpoint deployment. No SAS, account keys, new
network resources, monitoring service or borrowed application store is used.

The existing app receives a system-assigned identity and **Storage Blob Data
Contributor** (`ba92f5b4-2d11-453d-a403-e96b0029c9fe`) scoped exactly to:

```text
/subscriptions/SUBSCRIPTION/resourceGroups/ascend-avoid-rg/providers/Microsoft.Storage/storageAccounts/ACCOUNT/blobServices/default/containers/player-monitor
```

The script does not grant this role across the storage account, resource group
or subscription. It preserves any existing user-assigned identities. The
operator needs management permissions to read/update this app, list its secrets,
create/read the storage account and container, and read/write role assignments at
the container scope. It does not assign data access to the operator. Account-wide
Shared Key access is unnecessary. Microsoft's [role definition and supported
scopes](https://learn.microsoft.com/en-us/azure/role-based-access-control/built-in-roles/storage#storage-blob-data-contributor)
describe this grant.

Presence belongs to one running process. Setup requires **Single** revision mode
and **maxReplicas = 1**, and refuses to change scaling automatically. Rolling
revisions may briefly overlap while traffic switches; old sessions interrupted
by a restart have approximate last-heartbeat end times. This implementation is
not distributed presence. Review ownership before allowing simultaneous replicas.

## Preview before approval

Use PowerShell 7.2 or later. From the repository root:

```powershell
pwsh -NoProfile -File ./scripts/owner-monitor-azure.ps1 -WhatIf
```

Or supply the proposed identifiers to make the plan concrete:

```powershell
pwsh -NoProfile -File ./scripts/owner-monitor-azure.ps1 `
  -SubscriptionId '00000000-0000-0000-0000-000000000000' `
  -StorageAccountName 'aamonitorreplace123' -WhatIf
```

Replace the example subscription and use a globally unique, lowercase 3–24
character storage name. Both example identifiers must be replaced for a real
deployment. Both default preview and `-Apply -WhatIf` return
**before** private configuration reads, Azure CLI login/token retrieval or network
requests. An offline plan cannot validate name availability, current settings,
permissions or actual charges.

## After explicit approval

1. Generate the private credentials once:

   ```powershell
   node ./scripts/owner-monitor-config.mjs
   ```

   It retains existing keys at `~/.ascend-avoid/owner-config.json` and prints only
   the path. Keep it outside Git, screenshots, logs and build artifacts. Restrict
   its local filesystem permissions to the owner; Windows file modes alone do not
   establish a private ACL. Keep a secure backup. Replacing the VAPID pair would
   invalidate already enrolled devices.

2. Sign in with Azure CLI separately and confirm the intended subscription. Do
   not run this script with PowerShell tracing, transcripts, HTTP inspection or
   process memory capture enabled. The script holds credentials in memory and
   suppresses request/response bodies. It cannot control external diagnostic
   capture. It does not promise secure erasure of managed strings.

3. Pause concurrent deployments, then run the reviewed command **only after the
   new usage has been approved**:

   ```powershell
   pwsh -NoProfile -File ./scripts/owner-monitor-azure.ps1 `
     -Apply -SubscriptionId 'YOUR-SUBSCRIPTION-GUID' `
     -StorageAccountName 'yourapproveduniquename'
   ```

   Use `-ConfigPath` only for another private generator file. If the app has
   multiple containers, supply its existing game container with `-ContainerName`.
   A read-only preflight checks the app, existing configuration and proposed
   account before the first mutation. `-Confirm` can add a final interactive
   `ShouldProcess` confirmation after preflight.

The script retrieves only an ARM token through Azure CLI. All secret-bearing
ARM bodies use an in-process HTTP client; values are absent from process
arguments, temporary payload files and script output. The Azure `listSecrets`
operation reads existing secret values privately so the replacement secret
array can preserve unrelated plain secrets and Key Vault references. Review
[Microsoft's secret handling guidance](https://learn.microsoft.com/en-us/azure/container-apps/manage-secrets)
before granting that operator permission.

These values are merged into the selected game container:

| Environment name | Source |
| --- | --- |
| `OWNER_ACCESS_KEY` | `owner-monitor-access-key` app secret |
| `OWNER_PUSH_PUBLIC_KEY` | `owner-monitor-vapid-public-key` app secret |
| `OWNER_PUSH_PRIVATE_KEY` | `owner-monitor-vapid-private-key` app secret |
| `OWNER_PUBLIC_ORIGIN` | `https://ascendavoid.com` |
| `OWNER_PUSH_SUBJECT` | `https://ascendavoid.com/privacy-policy.html` |
| `OWNER_BLOB_URL` | Approved account's private `player-monitor/owner-monitor.json` URL |

No `VITE_` setting is used. Existing secrets and container definitions are
preserved; the [JSON Merge Patch API](https://learn.microsoft.com/en-us/rest/api/resource-manager/containerapps/container-apps/update?view=rest-resource-manager-containerapps-2025-07-01)
leaves other app configuration, ingress, scaling, init containers and volumes
untouched. Adding environment settings creates a new uniquely named revision
with the **same image**. This script does not build, publish or change the app
image. An existing divergent `OWNER_` setting, local production data file or
different owner secret causes a refusal instead of implicit migration/rotation.
If Azure supplies an ETag it is used; do not rely on this as a lock against
concurrent deployments when the API supplies none.

Rerunning the same account, configuration and container is intended to be
idempotent: account ownership tags are checked, existing narrow grants are reused,
matching settings are skipped and keys/history are retained. An untagged existing
account is refused. A partial failure leaves resources intact and does not
automatically roll back or delete data. Inspect its status, then rerun the same
parameters. Role propagation may delay data access after successful management
requests. Do not widen the role or enable Shared Key to work around that delay.

## Usage estimate, not a billing guarantee

The current server writes a last-known heartbeat every 30 seconds while any
tracked client is connected. An empty, unchanged server skips those heartbeats
and sweeps retention hourly. Joins, leaves, name changes and device registry or
delivery changes also write. Each successful conditional update performs a blob
read and write; conflicts/retries add operations. Dashboard polling adds reads,
partly served by a five-second process cache.

For one continuously running process over **30 days**:

| Pattern | Heartbeat/sweep update cycles | Approximate blob operations from those cycles |
| --- | ---: | ---: |
| Always occupied | 86,400 | 86,400 reads + 86,400 writes |
| Always empty and unchanged | 720 | 720 reads + 720 writes |
| Occupied 8 hours/day | 28,800 + about 480 idle sweeps | About 29,280 reads + 29,280 writes |

These are cadence calculations, excluding startup, player/device events, retries
and dashboard traffic. They are not a forecast of visitor numbers or complete
transaction billing. Session detail is bounded to 9,000 records / 3 MiB within
30 days; the total JSON document has a 4 MiB safety limit. Rewrites replace one
blob, so they do not themselves retain thousands of historical blob versions.
Separate account policies such as versioning or soft deletion can change retained
capacity and charges; this script does not enable those features.

The [Azure retail price API](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices)
check on December 1, 2026 for East US, General Block Blob v2, Hot LRS returned
USD $0.05 per 10,000 write operations, $0.004 per 10,000 read operations and
$0.0208 per GB-month at the first tier. At those rates the always-occupied
heartbeat calculation is approximately **$0.47/month in those read/write
transactions alone**. Recheck the [Azure pricing calculator](https://azure.microsoft.com/en-us/pricing/calculator/)
for the actual subscription, region and usage. Events, billing transaction sizes,
capacity, networking, retention policies, tax and other existing Azure services
can affect the bill; no total-cost or free-tier guarantee is made.

## Release verification still required

After approved provisioning and release, verify owner login, a persisted actual
Play/leave session across an app restart, bot/preview/practice/owner exclusions,
and visible storage failure recovery. Confirm an ordinary game client never sees
a notification prompt. Only the authenticated owner should explicitly enroll a
device at `https://ascendavoid.com/owner/`. Send its private test alert, then check
a real player's arrival and tap the alert to join that room on a real device.
Browser/OS delivery and background behavior need actual device evidence. Azure
configuration success, a simulated transport or a green CI job does not establish
that live alerts work.

This document and the script were reviewed with local syntax/preview checks;
no Azure resources, identity grants, secrets, app settings or devices were changed
while preparing them. Record approved application and real-device results in
the feature verification record when those checks occur.
