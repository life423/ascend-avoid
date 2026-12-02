# Owner-only Android alerts

The December 1 request is to receive private player alerts in the installed
Android game as well as the browser. The production 1.0.3 / version-code 4 build
is a candidate; the highest unused Play version code must be confirmed before
upload. The package, upload signing material, icons, fullscreen WebView and game
rules stay unchanged. Staging remains a separate package/origin and cannot enroll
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

Local December 1 checks: the signed production APK/AAB and release lint pass;
all three native policy tests pass; the fresh-install instrumentation APK
compiles. The merged release manifest contains no Firebase init provider and all
three automatic initialization/collection flags are false. Newly introduced lint
warnings were corrected; existing WebView/launcher artwork warnings remain.
Actual emulator/runtime checks are still in progress at this checkpoint.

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

No app is installed or published by these checks. Physical Android validation is
still required: ordinary fresh launch with no notification/FCM traffic; owner
permission denial and grant; native test and real-player notifications while the
app is foreground/background/closed; notification tap into the correct arena;
owner Play excluded after admin-cookie expiry; token rotation, revocation,
offline recovery, rotation, resume and fullscreen behavior. A successful build
or emulator transport fixture does not establish real phone delivery.

Distribute the candidate through the existing Play app and an appropriate
testing track after review. Preserve package/signing and use a higher unused
version code. An upload-key-signed local APK is not necessarily compatible with
an existing Play installation signed by Google's app-signing key. Browser alerts
continue independently; a hosted website release cannot add this native receiver
to already installed older APKs.
