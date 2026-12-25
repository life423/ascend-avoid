# Ascend Avoid for Android

The Android app hosts the live arena in an edge-to-edge Android WebView. Its
activity owns fullscreen from launch. The game, including the title screen and
tutorials, still loads from the configured HTTPS origin and requires a connection.
Player 1.0.5 (code 6) opens ascendavoid.com. The separate Test package
1.0.1 (code 2) opens staging. Both use the native retry screen and contain
no owner messaging code.

| Purpose | Build and check from the repository root | Output under `artifacts/android/` |
| --- | --- | --- |
| Google Play player | `npm run android:build` then `npm run android:verify` | `player/Ascend-Avoid-Player.aab` and APK |
| Owner phone | `npm run android:owner:build` then `npm run android:owner:verify` | `owner/Ascend-Avoid-Owner.apk` only |
| Staging | `npm run android:test:build` then `npm run android:test:verify` | `test/Ascend-Avoid-Test.apk` and staging AAB |

The player and owner apps share an application ID. Installing one can replace
the other. Keep the owner installation on its current device and use a
separate device or emulator to check the Play version.

Updates retain the package, signing and icons. On the first update from a
Chrome-backed build the embedded browser starts with its own saved name, settings
and tutorial progress. The previous data stays in Chrome.

See [Android build and release](../docs/ANDROID_RELEASE.md) for setup, signed APK/AAB
builds, website verification, signing-key handling and remaining Play Console work.

The default Gradle target is `production`. Only `-PascendTarget=owner` includes
the [private owner bridge](../docs/ANDROID_OWNER_ALERTS.md), notification
permissions and Firebase. `-PascendTarget=test` selects the separate staging app.

The selected V12 bundles are saved under `branding/ascend-android-main-v12/` and
`branding/ascend-android-test-v12/`; earlier V10 sources remain archived there too.
Each target selects its own unchanged supplied adaptive foreground/background,
regular/round launcher XML and legacy density exports. The former flattened-art
inset wrapper is removed. Production resources are in `app/src/production/res/`;
Test resources are in `app/src/testApp/res/`. That artwork update preserved app
IDs, signing and the then-current origins.
Both V12 APKs were verified, installed and launched on the Pixel over Wi-Fi.
Supplied mask previews were inspected; actual V12 launcher/theme review remains.
Use `npm run android:phone` for the owner phone and `npm run android:test:phone`
for Test. Add `-- -SkipBuild` to verify and install an existing output.
