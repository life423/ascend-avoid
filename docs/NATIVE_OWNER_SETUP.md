# Native Android owner alerts

The owner requested player-arrival alerts in their installed Ascend Avoid app.
These alerts belong only to devices explicitly enrolled by the authenticated
owner. Ordinary players receive no permission request, token registration or
notification. Browser alerts remain registered until an actual native alert has
been received on the owner's phone; a successful send response is insufficient.

## Preparation checkpoint

The dedicated Firebase project is `ascend-avoid-owner-alerts`, on the no-cost
Spark plan, with Android package `io.drewclark.ascendavoid` registered and HTTP
v1 messaging enabled. On December 1, after explicit owner approval, the dedicated
`ascend-avoid-alert-sender` service account received the project custom role
`ascendAvoidNotificationSender`, containing only `cloudmessaging.messages.create`.
Its uploaded RSA-2048 public certificate matches the private local sender file;
the actual Google OAuth exchange returned 200 without exposing a token.

The reviewed Azure merge succeeded as revision
`ascend-avoid--monitor-20261202003431-e81474`. Both native secret references were
verified; existing access/VAPID keys, image and history destination were preserved.
The production server then shipped through PR #116/main `1542488` and successful
deployment `46781212343`; ready revision `ascend-avoid--0000153` runs the exact
merge image. The live private status reports native alerts configured. Native
enrollment then completed on the owner's updated app. A targeted native test was
accepted, and package-scoped Android metadata verifies an active unsuppressed
app notification. The user reported "nothing appeared" and is checking the shade;
Chrome remains enrolled during that final visibility check.

FCM itself has no usage charge under the current [Firebase pricing](https://firebase.google.com/pricing).
Keep Spark; this implementation does not require a billing account, Cloud
Functions, Analytics, a database, topics or a Firebase Admin SDK. Existing Azure
hosting, private storage and transaction costs remain separate. The Azure setup
script never creates or changes Google projects, service accounts, keys, IAM
roles or billing plans.

## Dedicated sender and minimum access

Use a dedicated service account in `ascend-avoid-owner-alerts`. Grant a
project-scoped custom role containing only `cloudmessaging.messages.create`.
That permission sends HTTP v1 messages and [supports custom roles](https://docs.cloud.google.com/iam/docs/custom-roles-permissions-support).
The predefined `roles/firebasecloudmessaging.admin` includes topic management
and additional access, so it exceeds this sender's needs. Do not give this
account Editor, Owner, Firebase Admin, a service-agent role or access to another
project. See Google's [FCM roles](https://docs.cloud.google.com/iam/docs/roles-permissions/firebasecloudmessaging)
and [message authorization](https://firebase.google.com/docs/cloud-messaging/send/v1-api).

Enable the Firebase Cloud Messaging HTTP v1 API for this project. After approved
credential creation, save the dedicated account's JSON private key outside the
repository, for example `~/.ascend-avoid/fcm-service-account.json`. Keep it in
private storage and restrict filesystem permissions to the owner. Windows mode
bits alone do not establish an ACL. Do not paste it into chat, commands, logs,
screenshots, Git, app resources or a client bundle. The server signs short-lived
OAuth JWTs with it; the phone receives only public Firebase app options.

## Private input files

Retain the existing `~/.ascend-avoid/owner-config.json` access key and VAPID pair.
Native enrollment must not replace those keys or invalidate the working browser
device during migration.

Create `~/.ascend-avoid/fcm-android-config.json` as a flat JSON object with these
fields, using the registered Android app's actual Firebase configuration:

| Field | Firebase source |
| --- | --- |
| `projectId` | Project ID: `ascend-avoid-owner-alerts` |
| `applicationId` | Android Firebase App ID, such as `1:PROJECT_NUMBER:android:APP_ID` |
| `apiKey` | The Android app's client API key |
| `gcmSenderId` | Project number, as a JSON string |
| `packageName` | `io.drewclark.ascendavoid` |

This is not the nested `google-services.json` download. App ID, sender number,
package and project must agree. If client API restrictions are configured, ensure
the installed package and its actual signing certificate are permitted. Never
put the service-account private key in this file.

The two new private inputs are optional together. Supplying neither preserves
the existing website setup and any existing FCM settings. Supplying just one on
Apply is refused. The script validates both JSON objects, the exact package,
matching project/email, app/sender agreement, fixed Google token endpoint and a
usable RSA private key of at least 2048 bits before Azure login or requests.
It canonicalizes only the app/sender fields used by the server and minifies JSON.
Original download files remain untouched.

## Review without touching configuration

From the repository root, using PowerShell 7.2 or later:

```powershell
pwsh -NoProfile -File ./scripts/owner-monitor-azure.ps1 `
  -AndroidConfigPath "$env:USERPROFILE/.ascend-avoid/fcm-android-config.json" `
  -FcmServiceAccountPath "$env:USERPROFILE/.ascend-avoid/fcm-service-account.json" `
  -WhatIf
```

The default and `-Apply -WhatIf` paths return before reading any configuration,
running Azure CLI, compiling the private-key validator or making network
requests. They work with nonexistent input paths. An offline plan does not
validate project permissions, keys, Azure state or delivery.

## Apply reviewed settings only after authorization

Reuse the exact existing subscription, dedicated storage account and private
owner-config file from [the Azure monitor setup](OWNER_MONITOR_AZURE.md). Pause
concurrent deployments. Do not enable tracing, transcripts or HTTP inspection.
After authorization to apply the reviewed settings:

```powershell
pwsh -NoProfile -File ./scripts/owner-monitor-azure.ps1 `
  -Apply -SubscriptionId 'YOUR-EXISTING-SUBSCRIPTION-GUID' `
  -StorageAccountName 'yourexistingmonitoraccount' `
  -AndroidConfigPath "$env:USERPROFILE/.ascend-avoid/fcm-android-config.json" `
  -FcmServiceAccountPath "$env:USERPROFILE/.ascend-avoid/fcm-service-account.json"
```

| Environment reference | Azure app secret |
| --- | --- |
| `OWNER_FCM_ANDROID_CONFIG_JSON` | `owner-monitor-fcm-android-config` |
| `OWNER_FCM_SERVICE_ACCOUNT_JSON` | `owner-monitor-fcm-service-account` |

The script uses its existing in-process ARM client. JSON bodies and credentials
do not enter process arguments, temporary payload files or output. It privately
merges the full existing secret/container arrays, leaves unrelated configuration
untouched, and keeps the same deployed image. Player history and both device
registries remain in the same private blob. Any divergent existing FCM secret,
secret reference or incorrectly cased environment name is refused. Credential
rotation needs a separate explicit procedure; rerunning setup does not rotate
working keys. A partial failure leaves resources and history intact for review.

## Owner enrollment and physical verification

Release a server and installed app that both implement the native protocol.
Correct the existing Play data declaration using [the release mapping](PLAY_DATA_SAFETY.md)
before publishing; its old "no data collected" answer predates retained sessions
and optional native owner identifiers.
Open the canonical owner page inside that app, sign in, and explicitly choose
native alerts. Only then may the native bridge fetch authenticated app options,
request Android notification permission and obtain an FCM token. Missing server
configuration must stop before permission or token requests.

Registration returns a stable device ID and a one-time device secret directly to
the native HTTP client. Only its SHA-256 hash is stored on the server. The secret
can rotate that device's FCM token, revoke itself and refresh a separate
game-only owner cookie. It cannot read private history, get admin configuration,
register another device or send test alerts. The ordinary signed admin cookie
remains necessary for those operations. Native and browser devices share the
ten-device limit and appear with safe platform/label metadata.

Send a targeted test to the installed app. Confirm the phone displays it with
the app in the background and that tapping an actual player-arrival alert opens
the correct public room. Confirm foreground delivery, notification permission
denial, token refresh, owner-join suppression and explicit revocation. Data-only
messages have high Android priority and a 60-second TTL; the app renders its own
notification. Android/browser delivery is not guaranteed by provider acceptance
or CI fixtures.

Only after native receipt is physically verified should the owner revoke the
old Chrome device. Keep browser code and existing registrations until that point.
Ordinary game installations remain uninvolved. Record verification results and
any pending device limits in the feature's release evidence.
