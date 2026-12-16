# Developer guide

[Overview and controls](../README.md) · [Verification](#verification) · [Configuration](#configuration) · [Android](#android)

## Find your way around

| If you want to… | Start here |
| --- | --- |
| Follow a match from input to collision | [GameRoom](../server/rooms/GameRoom.ts) accepts input. [GameState](../server/schema/GameState.ts) advances the world through the [simulation systems](../server/systems/). |
| Trace a capture and launch | [Inhale](../server/systems/inhale.ts) handles capture. [Flights](../server/systems/flights.ts) uses [cannon physics](../server/game/cannon.ts) to check for impacts along the flight path. |
| Change movement or balance | [Movement](../server/game/movement.ts), [constants](../server/constants/gameConstants.ts), [growth accounting](GROWTH_ACCOUNTING.md) and [game design](GAME_DESIGN.md) |
| Follow a frame | [Game](../src/core/Game.ts) runs the [current mode](../src/modes/). [Movement prediction](../src/modes/MovementPrediction.ts) and the [camera](../src/modes/ArenaCamera.ts) feed the [arena renderer](../src/render/arena.ts). The HUD and touch controls draw last. |
| Work on the client | [Input](../src/core/OnlineControls.ts), [networking](../src/managers/MultiplayerManager.ts), [Canvas rendering](../src/render/) and [menus](../src/ui/) |
| Add a tutorial | [Lesson definitions](../server/practice/definitions.ts), [scenario controller](../server/practice/PracticeController.ts) and [practice UI](../src/practice/PracticeUI.ts) |
| Check nickname handling | [Server validation](../server/game/nickname.ts), [local safety settings](../src/core/NameSafety.ts) and [two-player tests](../tests/e2e/name-safety.spec.mjs) |

When changing synchronized fields, edit the [server schema](../server/schema/), run `npm run gen:types` and commit the generated [client types](../src/types/synced.ts). Retired wire fields retain their positions for compatibility until a protocol migration.

[Vite](../vite.config.js) resolves the Colyseus transport and storage adapters in [src/network](../src/network/). Static import searches can miss those references. The single-player fallback also uses shared input and sprite code. It handles online initialization errors. A dropped connection during a match triggers a reconnect attempt.

## Local development

From the repository root, install both sets of dependencies using the [quick start](../README.md#run-locally). The Vite client runs on port 5173 and connects to the game server on port 3000. To launch the two processes without clearing existing ports, use `npm run dev:server` and `npm run dev:client` in separate terminals.

For a compiled preview, run the following after installing dependencies.

```sh
npm run build
npm run start:prod
```

Open [localhost:3000](http://localhost:3000/). The compiled server serves the browser client and multiplayer connections on one origin. Rebuild after editing source. To change the port, run `PORT=3001 npm run start:prod` on macOS or Linux. In PowerShell set `$env:PORT = '3001'` before starting the server.

## Verification

```sh
npm run type-check
npm run lint
node scripts/gen-synced-types.mjs --check
npm test
npm run test:owner
npm run build
```

- `npm test` runs unit suites, practice progress checks and multiplayer scenarios over real connections. The owner tests cover the private dashboard, persistence and alerts.
- `npm run build` compiles the browser client and server. The production server package excludes tests, declarations and source maps. Run `npm run verify:production` to check the existing build and resolve its imports.
- [Pull request CI](../.github/workflows/ci.yml) includes gameplay checks, Firefox desktop and [Firefox on an Android emulator](../.github/workflows/firefox-android.yml). Playwright's Firefox phone profiles use desktop Gecko with touch emulation.

### Browser tests

**Set `E2E_URL` before running Playwright.** The default target is the live website. Use a local build for tests that create players or modify a room.

Run `npx playwright install chromium firefox webkit` once. After `npm run build`, the commands below start a test server on port 3002. Leave that port free so Playwright can start its own server.

On macOS and Linux

```sh
E2E_START_SERVER=1 E2E_TEST_HOOKS=1 E2E_URL=http://127.0.0.1:3002 npm run test:browsers
```

On Windows with PowerShell

```powershell
$env:E2E_START_SERVER = '1'
$env:E2E_TEST_HOOKS = '1'
$env:E2E_URL = 'http://127.0.0.1:3002'
npm run test:browsers
```

In the same environment, use `npm run test:browsers -- tests/e2e/aim-warning.spec.mjs --project="Android phone (Chrome)"` for the off-screen shot scenarios. The full suite includes opt-in cases that require their own fixtures. Production disables test hooks.

To check private practice and Android website metadata against a running local production build, use a fresh shell with the release flags.

```sh
PRACTICE_E2E=1 ANDROID_E2E=1 E2E_URL=http://localhost:3000 npx playwright test tests/e2e/practice.spec.mjs tests/e2e/five-lessons.spec.mjs tests/e2e/android-package.spec.mjs
```

### Balance studies

Run `npm run sim:bots`, `npm run sim:crowd` or `node scripts/capture-balance.cjs 100` to explore gameplay outcomes. Compare the [design goals](GAME_LOOP.md) with the [playtest data](playtests/) and [simulation reports](../reports/). Studies record specific builds and experiments. Check current code and tests before using an older result as a tuning target.

## Configuration

| Variable | Default or behavior |
| --- | --- |
| `PORT` | 3000 for HTTP and WebSocket traffic |
| `NODE_ENV` | Production disables test hooks and the Colyseus monitor |
| `APP_ENV` | `staging` selects the Test app's website association |
| `CORS_ORIGINS` | Comma-separated override for the production, legacy and local development origins |
| `LOG_LEVEL` | `info` by default. Also accepts `error`, `warn` and `debug` |
| `PING_INTERVAL`, `PING_MAX_RETRIES` | WebSocket heartbeat interval in milliseconds and retry count, defaulting to 5000 and 3 |
| `MONITOR_PATH` | `/colyseus` outside production |

Keep credentials out of the client bundle and source control.

## Containers and deployment

```sh
docker build -t ascend-avoid:local .
docker run --rm -p 3000:3000 ascend-avoid:local
```

The [Dockerfile](../Dockerfile) runs the compiled client, runtime server and production dependencies as a non-root user. Check [the local health endpoint](http://localhost:3000/health) after startup.

The [staging workflow](../.github/workflows/staging.yml) selects a commit for the isolated staging app. A push to `main` normally triggers [production deployment](../.github/workflows/deploy.yml) to Azure Container Apps with a commit-tagged image. See [domain migration](DOMAIN_MIGRATION.md) for HTTPS, address compatibility and rollback.

## Android

The Java [launcher](../android/app/src/main/java/io/drewclark/ascendavoid/GameActivity.java) manages fullscreen display and navigation. The production and staging apps use [different package IDs and origins](../android/targets.json) so they can coexist. An internet connection is required for both.

The build helpers target Windows with PowerShell 7. Review the [SDK and signing instructions](ANDROID_RELEASE.md) before setup. Run the commands below only after reviewing and accepting the Android SDK licenses.

```powershell
npm run android:setup -- -AcceptLicenses
npm run android:build
npm run android:verify
npm run android:test:build
npm run android:test:verify
```

The [Android build guide](../android/README.md) lists the separate player, owner and staging outputs. Wi-Fi pairing and installation use `android:devices`, `android:pair`, `android:phone` and `android:test:phone` through npm. The regular phone command installs the owner APK. See [Android testing](ANDROID_TESTING_WORKFLOW.md) for device checks. `npm run android:backup` creates a verified encrypted backup. Keep signing material, passphrases, generated artifacts and machine configuration out of Git.

### Artwork

Run `npm run icons:sync` to copy the [web artwork](../branding/web/ascend-avoid-favicon-pack/) to [public](../public/) and regenerate maskable icons from the favicon SVG. [Android launcher artwork](../android/branding/) is separate. The README uses captioned gameplay captured in private browser matches with touch controls.

### Project history

The [work log](TODO.md), [earlier requests](TODO_HISTORY.md), [initial gameplay plan](FUN_PASS_PLAN.md) and [original ideas](TOP_10_IDEAS.md) preserve the context behind design decisions. Some proposals and measurements predate the current rules.
