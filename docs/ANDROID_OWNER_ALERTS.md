# Owner-only Android alerts

The December 1 request is to receive private player alerts in the installed
Android game as well as the browser. The production 1.0.3 / version-code 4 build
is installed on the owner's phone. Play Console showed code 3 / 1.0.2 as the
existing release on December 1; no broader Play release has been published.
The package, upload signing material, icons, fullscreen WebView and game rules
stay unchanged. Staging remains a separate package/origin and cannot enroll
for these production native alerts.

## Enrollment and ordinary players

There is no public menu link or startup notification prompt. Ordinary launches
do not initialize Firebase, obtain a messaging token or contact native owner
endpoints. The merged manifest removes `FirebaseInitProvider` and disables
messaging auto-init, Analytics collection and default Firebase data collection.
The only added SDKs are AndroidX WebKit and Firebase Messaging; no Analytics SDK
or Google services Gradle plugin/configuration file is added.

The owner opens `https://ascendavoid.com/owner/` inside the game app and signs in
with their private key. Only their explicit **Enable alerts** action can fetch
the authenticated native configuration, request Android notification permission,
manually initialize Firebase and register this device. Denying permission does
not initialize Firebase. Server configuration or authentication failures stop
before permission and initialization. The server stores only explicitly enrolled
devices; no public topic or broadcast registration is used.

The installed app's private page uses the AndroidX
[`addWebMessageListener` bridge](https://developer.android.com/reference/androidx/webkit/WebViewCompat).
Its origin allowlist is the canonical target origin. Every message additionally
requires the main frame and exact `/owner/` URL path. Alias hosts, game pages,
iframes and external pages are refused. It does not use `addJavascriptInterface`.

`AscendOwnerNative.postMessage` accepts `{requestId,type,label?}` for `status`,
`enable`, `disable` or `settings`. Replies use the real reply proxy's `onmessage`
event, with `{requestId,ok,result,error?}`. Result contains safe device metadata,
permission and enabled/configured flags. Messaging tokens, device secrets,
HttpOnly cookies and Firebase options never enter JavaScript or logs.

Token refresh runs in an enrolled-owner-only persisted Android JobScheduler job.
It holds no credentials in job extras, requires a network, bounds each SDK/HTTP
attempt and retries transient failures with OS-managed exponential backoff.
It survives process death/reboot and is canceled when enrollment is revoked.
The worker rechecks the current encrypted enrollment before SDK/network work;
ordinary installations and removed registrations cannot queue this worker.

## Native state and delivery

The server's configuration endpoint returns public Firebase project/app options
only after owner authentication. The options and device enrollment secret are
encrypted with AES-GCM using a key held in AndroidKeyStore. Private preferences
are excluded from cloud backup and device transfer; restored, missing or invalid
state fails closed. No private sender credential or owner key is embedded in the
APK. Enabled owner state is the only condition under which `Application` manually
initializes the SDK on later starts.

Registration, token refresh, session refresh and revocation use the fixed HTTPS
`/owner/api/native/` endpoints. Redirects are refused. Token/secret credentials
stay native; the separate short-lived game-only HttpOnly cookie identifies this
owner during Play without granting owner dashboard access. An enabled app
refreshes it at startup/resume, including after dashboard login expires. Invalid
device credentials disable local enrollment. Transient network failures preserve
play and can require reopening the app to refresh owner identity.

High-priority data messages are handled by `OwnerAlertService`; it verifies
enabled protected state and current notification permission before displaying.
The service rejects automatic notification payloads so Firebase's background
renderer cannot bypass those checks. An owner-only Android notification channel
provides normal OS sound/mute controls. There is no foreground service or polling
service. OS permission, connectivity and delivery restrictions still apply.

A valid arrival opens the game's canonical `/?room=ROOM_ID`; room IDs permit only
letters, digits, underscore and hyphen, up to 64 characters. A test opens the
private owner page. Payloads cannot select arbitrary URLs. Immutable notification
intents and `onNewIntent` handle both a cold launch and an already open app.

Disable revokes the server device, blocks local display immediately, deletes the
FCM token, disables auto-init, clears the game identity cookie and destroys the
encrypted enrollment/wrapping key. If offline revocation fails, the owner page
reports that alerts stopped locally and asks for removal of the remaining server
registration when online. Removing a device from another owner session is also
supported; this app clears its local state when its next credential refresh is
rejected.

Firebase documents [native setup and manual registration control](https://firebase.google.com/docs/cloud-messaging/android/get-started),
and Android documents [notification permission](https://developer.android.com/develop/ui/compose/notifications/notification-permission).
The sender/provider setup is recorded separately in [NATIVE_OWNER_SETUP.md](NATIVE_OWNER_SETUP.md).

## Verification and distribution

Local December 1 checks: signed production and isolated staging APK/AAB builds,
release lint, signature/bundle/website/native-trust/theme verification pass;
all three native policy tests pass; the fresh-install instrumentation APK
compiles. The merged release manifest contains no Firebase init provider and all
three automatic initialization/collection flags are false. Newly introduced lint
warnings were corrected; existing WebView/launcher artwork warnings remain.
The fresh-install instrumentation APK compiles both the no-initialization/no-job
guard and an actual-WebView trusted-owner-page versus game-page bridge check.
Local runtime execution was unavailable: the local API 35 image and emulator
37.3.10 are available, but headless WHPX starts never reached console/ADB ports.
The emulator reported WHPX usable; software CPU fallback was refused by default,
and the explicit software attempt also failed to provide an ADB device. No app
was installed during these attempts and no Firebase enrollment was fabricated.

Hosted Android 16/API 36 runtime verification passed on the final PR head
`a79f0c6` in [run 46780307331](https://github.com/life423/ascend-avoid/actions/runs/46780307331).
Both production and staging build/lint/unit/manifest lanes passed. The production
connected-test XML records two executed tests, zero failures/errors and zero
skips: an ordinary installation has no Firebase instance or scheduled retry,
and the real canonical owner WebView can request safe status while the public
game page cannot. This is Android runtime evidence, not physical FCM receipt.

PR #116 merged as `154248868088719bd78d91eba0d6bb0aa3394565` and
[production deployment 46781212343](https://github.com/life423/ascend-avoid/actions/runs/46781212343)
succeeded. Azure ready revision `ascend-avoid--0000153` runs that exact image.
The live private snapshot reports native alerts configured and the deployed page
contains the explicit app-opening control. The owner's app subsequently enrolled
and granted Android notification permission. A targeted native test returned
`delivered: 1, removed: 0, failed: 0`. Package-filtered metadata on the physical
phone confirms the native service received messages and an active, unsuppressed
HIGH-importance notification from `io.drewclark.ascendavoid` was posted on the
private owner channel. The user reported "nothing appeared"; a notification-shade
check is pending. Repeated tests use the same notification ID and update the
existing entry; that does not by itself establish why a banner was not noticed.
The working Chrome device is retained until this final visibility check.

Native policy unit tests exercise trusted origin/frame/path restrictions, room
destination validation and bounded plain text. A compiled fresh-install
instrumentation test checks that the app has no initialized Firebase instance,
no enrollment and no Firebase init provider, with automatic initialization flags
disabled. It deliberately skips devices already carrying an owner enrollment
and never clears a real owner's state.

Build the signed production APK/AAB and lint with the existing Android build
script. Run `testReleaseUnitTest` and compile `assembleDebugAndroidTest` with the
same isolated Gradle home if the user's global Gradle cache is unwritable.
Signature/bundle/manifest verification uses the existing `android:verify` script.
The test target must retain its isolated origin and unavailable native-alert flag.

On December 1 the owner's existing physical phone connected over wireless ADB.
Its installed 1.0.2/code 3 APK had the exact same signing certificate as the
candidate. The production 1.0.3/code 4 update installed successfully with `-r`,
without uninstalling the app; package metadata confirmed the new version. This
establishes installation, not owner enrollment or visible notification receipt.
No Google Play release has been published for this candidate.

The private owner page offers an explicit **Open in Ascend Avoid** action in
Android Chrome, so the owner does not need an address bar inside the game app.
Its fixed package-targeted intent opens canonical HTTPS `/owner/` without
carrying any owner key, cookie or token. It is hidden inside the native app and
other WebViews; fallback help never launches automatically. This navigation
control is confined to the private page, outside the public game/menu.

Remaining physical Android checks include notification-shade confirmation,
fresh-install network isolation, permission denial/recovery, user-visible test
and real-player alerts while foreground/background/closed, and tapping an actual
arrival into the correct arena. Enrollment and permission grant have completed;
the targeted test was received and posted by Android as recorded above. Also check
owner Play excluded after admin-cookie expiry; token rotation, revocation,
offline recovery, rotation, resume and fullscreen behavior. A successful build
or emulator transport fixture does not establish real phone delivery.

Distribute the candidate through the existing Play app and an appropriate
testing track after review. Preserve package/signing and use a higher unused
version code. An upload-key-signed local APK is not necessarily compatible with
an existing Play installation signed by Google's app-signing key. Browser alerts
continue independently; a hosted website release cannot add this native receiver
to already installed older APKs.
