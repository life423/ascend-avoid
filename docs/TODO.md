# Ascend Avoid — current work and next-session handoff

Updated December 16, 2026. Domain configuration and release record is below. The prior
November 9 gameplay checkpoint identified release `eea3b81` (PR #93), including
the relic comet, true-scale minimap body outlines, and the
90-second black-hole lifetime with safe relocation retries. The complete earlier
request inventory is preserved in [TODO_HISTORY.md](TODO_HISTORY.md).
Historical sections below record earlier checkpoints.

## December 16 · Android release separation

- [x] Preserve [the submitted 1.0.4 player source](ANDROID_RELEASE.md#android-player-104--code-5)
  and keep the private owner APK separate from player and staging outputs.
- [ ] Verify a Play-delivered installation and upgrade after approval. Leave the
  owner's installation intact. Check public availability in the US and Canada.

## December 16 · phone aiming follow-up

- [x] Investigate aiming a captured player at a rival on a phone. A player
  reported difficulty lining up shots. Drew finds he has to push the left
  stick almost to the edge to get the direction he wants. Reproduce this
  with short and long throws, stationary and moving targets, and varying
  creature sizes. Check the dead zone, direction changes, retained right-thumb
  aim, turn lag and which direction the server uses at release.
- [x] Compare [ten joystick designs and input systems](TOUCH_AIM_RESEARCH.md)
  and reproduce the difference between local facing and actual flight.
- [x] Send the final loaded aim without streaming every frame. Replayed the
  eight phone-profile shots locally and compared control traffic and server
  state bytes. [Results and limits](TOUCH_AIM_RESEARCH.md#local-fix-and-repeat-trials).
- [x] FIRE tap handling for a captive. Release within 180 ms and stay within
  24 canvas pixels of the starting touch to fire. Crossing that radius even
  briefly cancels that tap. A fresh tap fires in the stick direction.
  The right thumb only performs actions. Keep the short gold direction guide.
  [Gesture checks](../tests/e2e/loaded-fire.spec.mjs) verify input and flight.
- [x] [Local trial of lighter left-stick aim](TOUCH_AIM_RESEARCH.md#lighter-left-stick-trial).
  While carrying a captive, aim begins at 29.4% of stick travel. Keep this
  proportional on all layouts. The 25% walking dead zone stays unchanged.
- [x] [Compact-stick wobble trial](TOUCH_AIM_RESEARCH.md#compact-stick-wobble-trial)
  tested locally. Preserve first movement, single reversals and the final
  held direction. Keep filtering out of ordinary movement and asteroid aim.
- [x] Fix the [input timing gap](TOUCH_AIM_RESEARCH.md#pixel-timing-fix) locally.
  Tested uneven touch delivery on the Pixel in Chrome and checked turn timing.
- [x] Make the left stick the only normal touch aim input. Teach a light push
  and release. Give the player an optional moving shot after the stationary
  hit. Keep the same capture, turn, shot and hit rules.
- [ ] Review empty-mouth puff taps separately. They still drop past 12 px.
- [ ] Observe new players aiming on portrait phones. Check whether they lift
  the stick after lining up, understand the retry ring and lead a rival in
  a match. Automated successes alone cannot establish beginner difficulty.

## December 14 launch preparation

- Google published the US English description and Data safety declaration
  in submission 5. Production access was still under review at last check.
  See the [launch audit](PLAY_LAUNCH_AUDIT.md).
- The responsive menu keeps settings, instructions and activity grouped.
  [Public nickname checks](GAME_DESIGN.md) preserve free typing at entry
  and rename. Mobile keyboards can suggest a capital first letter. Keep
  the casing the player chooses, including `life`.
- [Players & safety](GAME_DESIGN.md#players--safety) adds
  reporting, owner review, blocking, a private nickname option and a
  device-local parent PIN. Confirm the moderation queue works with the
  deployed private store and establish a regular review routine before launch.
- Before launch, treat changeable public nicknames as a potential
  [social feature](https://support.google.com/googleplay/android-developer/answer/9893335?hl=en)
  and [public user content](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en).
  Keep the approved 9+ audience. Revisit Play's interaction, rating and
  Data safety answers for the new report flow. Evaluate whether a public
  nickname needs adult action by default for younger players. The optional
  device PIN alone cannot verify age or consent. Keep free typing available.
- Review retention of names in the private history, logs and arrival alerts.
  The filter only protects future accepted inputs once deployed.

## December 1 private player monitor and owner-only alerts

The user requests human arrival/departure tracking and notifications so they can
join. They explicitly restrict alerts to their own authorized devices, not all
players or installed apps. The released Web Push monitor separates actual Play from spectator
previews and bots, private tutorials from joinable public arenas, and the owner
from other players. It adds a separate private owner page, retained session
history and an authenticated Web Push device registry. See
[PLAYER_MONITOR.md](PLAYER_MONITOR.md) for design, privacy and setup.

- [x] Actual browser HTTP/WebSocket Play, owner joining, rename and departure:
  twelve cases pass across desktop Chromium, Firefox and phone/tablet-sized Chromium.
  Bots, previews and public notification prompts are excluded. Tutorial lifecycle,
  restart/history recovery and duration are covered by the owner unit suites.
- [x] Owner authentication and same-origin mutations pass browser/unit checks;
  private registry, endpoint/key validation, expired device removal, storage
  failures and throttled delivery pass unit tests. The owner physically confirmed
  receipt of the Chrome phone alert; native Android receipt remains pending below.
- [x] Rendered phone, tablet and desktop owner layouts were inspected; fixture
  checks cover keyboard/error/permission states, safe names, revocation and
  overflow. Actual direct public-room joining and stale-room fallback pass.
- [x] Existing gameplay suite, all 19 multiplayer scenarios, type checks, synced
  schema and production packaging pass. Public game smoke passes on Firefox and
  phone-sized Chromium; 16 applicable entry/menu cases pass (six device-specific
  cases skip). Full lint reports no errors and existing warnings.
- [x] With the owner's explicit charge approval, configure dedicated private
  Azure storage, container-scoped managed identity and private owner/push keys.
  Setup and settings verification succeeded; the owner's Chrome phone device is
  enrolled, and the owner physically confirmed receiving its alert.
  See [OWNER_MONITOR_AZURE.md](OWNER_MONITOR_AZURE.md).
- [x] PR #115 merged as main `85702e3` and deployed through run `46769549476`
  to live revision `0000152`. Actual live owner/guest joining, rename, departure
  and a durable Azure Blob reread passed. Chrome phone receipt was physically
  confirmed by the owner; this does not establish native Android receipt.
- [ ] Keep the proposed promotional post unpublished until the user's approval;
  community eligibility and the ban appeal remain separate from this feature.

### Native Android owner-alert follow-up

The monitor checklist above records the released Web Push checkpoint. The
current native candidate adds only owner-approved app enrollment; ordinary
players and app installations still get no notification prompt or enrollment.
See [ANDROID_OWNER_ALERTS.md](ANDROID_OWNER_ALERTS.md) and
[NATIVE_OWNER_SETUP.md](NATIVE_OWNER_SETUP.md) for the current setup/release state.

- [x] The private page uses the confirmed AndroidX request/reply bridge for app
  status, explicit enable, disable and Android notification settings. Backend
  native configuration is independent of Web Push configuration; native tokens,
  enrollment secrets and Firebase options stay outside page JavaScript/storage.
- [x] Isolated native-bridge fixtures cover status, enable, test targeting,
  revocation, blocked permission and Settings/Check again, unsupported and
  unconfigured states, failures/retries, malformed/unmatched replies and logout
  during a pending check. They verify no native-path Web Push API calls and no
  changes to existing Chrome enrollment. These are fixtures, not Android receipt.
- [x] Native controls were rendered and inspected at phone, tablet and desktop
  sizes, including keyboard focus, 44px button targets and 320px reflow with
  root text enlarged to 200%. Browser owner-page regressions pass at those three
  screen sizes. Actual Android font scaling and TalkBack remain device checks.
- [x] Independent current-backend CLI rerun of `tests/e2e/owner-monitor.spec.mjs`:
  all 12 cases pass without retries across desktop Chromium, desktop Firefox,
  phone-sized Chromium and tablet-sized Chromium (37.8 seconds). This uses the
  project-built backend and isolated disposable owner data. It covers privacy,
  actual Play, owner room joining, rename/departure and expired-room fallback;
  it is separate from the mocked native bridge and physical delivery checks.
- [x] Dedicated native sender configuration and the signed phone update passed.
  The production server/private page released in PR #116/main `1542488` through
  deployment `46781212343`, ready revision `ascend-avoid--0000153`. Live native
  configuration and the app-opening control are present.
- [x] Final-head native CI `46780307331` passes both build lanes and two executed
  Android 16/API 36 runtime tests with zero failures/errors/skips. An ordinary
  install has no Firebase instance/job; the owner WebView status bridge works
  while the public game-page request is rejected.
- [x] Enroll the actual Android app and allow notifications. A targeted native
  test was accepted and the physical phone reports an active unsuppressed HIGH
  notification from the app; the user reported "nothing appeared."
- [ ] Confirm the notification in the shade and verify an actual player-arrival
  alert, background/cold-open behavior and joining the correct arena on the phone.
  Keep the working browser registration until that native receipt is confirmed.
  HTTP success from the provider and browser fixtures are insufficient evidence.

December 1 setup progress: the owner approved the private Google sender. The
dedicated service account has only project-scoped FCM send permission; actual
OAuth validation and the native Azure secret merge succeeded while retaining
browser keys/history and the existing image. The owner's physical Android app
was updated to signed 1.0.3/code 4 after its installed certificate matched.
The private-page app-opening control and server are now deployed. Native
enrollment and permission succeeded. A targeted native test was accepted and
the physical phone reports an active unsuppressed HIGH app notification; the
user reported "nothing appeared" and the notification-shade check is pending.
Repeated tests update the same entry. Chrome stays enrolled for that check.

## November 25 off-screen bullet audit — counterplay remains unresolved

The user authorized merging and publishing the smaller, slower cannonballs,
the advance aim warning and the corrected captive knockout messages.
The [production workflow](https://github.com/life423/ascend-avoid/actions/workflows/deploy.yml)
records the released revision. The notes below describe the preceding local trials.

**Mobile camera comparison complete locally.** The physical Pixel and both emulated
orientations produced the same dodge outcomes at the current view, 10% wider and
20% wider. Keep the current framing. The local client now warns for predicted hits
from hidden shooters whose bullets just overlap the viewport at launch. The Pixel's 350-unit side shot also
had less total flight time than the scripted response delay. [Measurements and
phone screenshots](BOT_SHOOTING_AND_CAMERA.md#mobile-zoom-trial-on-the-pixel-10-pro-xl).

The [portrait bullet comparison](BOT_SHOOTING_AND_CAMERA.md#portrait-warning-and-smaller-slower-cannonballs)
tested the local warning and four tunings on the Pixel. Slowing launch by 15%
helped at 850 units. Narrowing the bullet as well helped at 750. All four
settings hit at 300 and 350. The current local candidate adopts the 50-unit
diameter and 15% speed cut for everyone, preserves launch power for damage and
adds the pre-fire cue. Short snap shots and human recognition remain open
playtest questions. [Warning and flight study](INCOMING_WARNING_COUNTERPLAY.md).

**Latest local follow-up:** public launch events now retain exact origins instead
of reconstructing them from first-step age/velocity. All 27 repeated near-edge
idle encounters warn before impact (116–598ms of paint-to-impact lead); idle
controls still hit, so this is detection evidence, not solved dodge fairness.
[After-fix data](playtests/incoming-origin-fix-2026-11-25.json) is separate from
the earlier 177 encounters. Ordinary visible shots and clear misses remain quiet.

The user also approved **bots may only plan cannon shots at visible targets**.
The old global-range fallback is removed; lost sight immediately cancels aim,
and reacquisition retains delays. The same check covers leader/hole targets and
loaded-shot repositioning. The existing camera supplies a bounded, size-based
square bot view. [The bot/camera audit](BOT_SHOOTING_AND_CAMERA.md) records exact
behavior and 5,400 controlled attempts: 3,547 shots, zero unseen releases; miss
rates vary with physical size, distance and movement. Full 63-suite unit command,
types, production build and scoped lint pass, with no lint errors.
The final 96 focused warning browser cases pass without retries across six
desktop/emulated-mobile profiles; all 19 multiplayer scenarios pass. Actual
phone, tablet and desktop warning frames were inspected. Hardware recognition,
performance and adequate short-shot dodge time remain unverified.

The earlier 576 isolated speed/range comparisons found that modest reductions
help distant sidesteps. The current candidate also tests advance notice when a
hidden shooter holds aim. The camera stays at its established zoom and firing
remains immediate. Local preview at `http://127.0.0.1:3362/`.

**Dodge timing now measured locally:** [the counterplay study](INCOMING_WARNING_COUNTERPLAY.md)
records 177 real browser encounters plus shared-physics comparisons. All nine
near-edge 250ms-wait attempts hit in each of desktop, phone portrait and phone
landscape. Distant small/medium bodies escaped, while the 196.5-unit defender did
not in the tested strong-shot cases. All nine zero-added-delay near-edge phone
attempts also hit. This is not a human success-rate or physical-phone study.

The timing study found a remaining first-receipt visibility defect: 32 of 63
near-edge core trials had no cue before impact despite verified off-screen
launches. Reconstructing launch origin from first-update age/velocity can classify
the shot as an ordinary visible launch. Public launch coordinates/history should
replace that inference, with predicted-contact gating retained. This defect is
documented, **not fixed by the timing study itself**; the later exact-origin fix
above supersedes that status. Do not mark counterplay complete from cue paint
alone. No commit, push, merge or deployment was made.

**Local follow-up implemented, not deployed:** the user accepted coral for now,
requested a warning ahead of the bullet near the threatened creature, and
explicitly rejected showing it for every shot. The cue now uses the existing
coral danger color and only follows predicted off-screen threats through arrival.
Ordinary visibly launched shots and clear misses stay quiet; spent flights clear
the cue. Fan bodies use their actual drag in the shared bot/human predictor.
No speed, damage, gust or windup tuning is included. The full build/types/unit
command passes; all 84 focused browser cases have passing results across the
final run and corrected-fixture checks, without retries. Actual phone/desktop
warning frames were inspected. See the audit for exact evidence and remaining
first-receipt fan, reaction-time and physical-device limits. Local preview is
`http://127.0.0.1:3281/`. No commit, merge, push or deployment is made.

The following findings describe the released baseline before this local fix.

The user reports surprise hits everywhere, especially on mobile, and questions
whether a warning alone is enough. [The current audit](MOBILE_PROJECTILE_AUDIT.md)
confirms that the live bundle matches current source and includes the warning.
All six older distant-shot regressions pass, but all twelve strict near-edge
encounters with 250ms added reaction still hit. A small phone defender was hit
about 171ms after its first cue even with zero added reaction; moving that body
clear takes about 196ms before any human reaction allowance. The current 1.2s
prediction horizon cannot supply time before a newly fired short-range shot.

The audit also reproduces a first-visible-frame halo without an edge arrow and
confirms damaging fan-launched bodies are excluded from the shared predictor.
The separate Test app's staging build is older, but the user also sees the
problem in current production. Evidence, limits and proposed isolated timing/
speed comparisons are saved in the audit. Visibility changes are now local only;
counterplay tuning and physical Pixel review remain open.

## November 24 iPhone and iPad now stay silent

The user stopped the mobile audio investigation after repeated CI failure alerts
and explicitly requested removing **music and sound effects** on iPhone and iPad.
The new shared audio policy prevents either AudioContext from being created on
these devices, ignores old enabled preferences and removes audio buttons from
the menu, tutorial and desktop-width toolbar. It covers mobile Apple identities
and iPadOS's Mac-style desktop identity. Desktop/Android audio is unchanged.

The native mobile music workflow is disabled in GitHub and removed from source;
the unmerged automation experiment (PR #109) is closed. Required gameplay,
desktop/Android Firefox and native desktop Safari checks remain. The replacement
browser regression exercises the silent platform policy using ordinary Play and
tutorial actions with old enabled preferences. This tests removal, not native
audio playback or physical Apple devices. Release verification belongs in the
new pull request and production workflow.

Local verification: production build and client/server types pass; scoped lint
has no errors (one existing `Sound.ts` assertion warning). All 36 focused
music/menu/policy cases pass without retries across Chromium, Firefox and Android
Chrome emulation. After removing the empty touch-only Settings row, all six
iPhone/iPad policy cases pass again across Chromium/Firefox. Phone, tablet and
desktop-width iPad menu/tutorial screenshots were inspected. Native Apple
hardware remains unavailable; these are browser device-identity policy checks.
The scoped UI review found no remaining removal-related usability/overflow defect;
broader physical-device accessibility/performance validation remains open.

## November 23 iPhone and iPad music follow-up — superseded

The user requested iPhone/iPad music testing and confirmed that no physical Apple
devices are available. Native Apple iPhone/iPad simulators now have a separate
workflow, with exact runtime/device identity recorded. It uses native Safari
touch input and audio-clock/output checks against the candidate and live site,
including repeated Settings-to-Safari app background/return cycles. It keeps the
normal autoplay policy and does not override player size. Results and any needed
fixes belong in the workflow artifacts and pull request. Simulator coverage does
not certify physical speakers, Silent Mode, lock-screen recovery or device-only
interruptions. Do not claim physical iPhone/iPad verification from these tests.
Mobile CI uses pinned XCUITest tools with native web taps and explicitly verifies
trusted activation. It dismisses only an identified Safari first-run guidance
popover; no permission alerts or autoplay settings are overridden. The test tools
are installed only in the runner's temporary directories.

Repeated native desktop Safari testing exposed a background-suspension defect:
the audio clock advanced 14.81 seconds during 16 seconds hidden because Safari
froze the delayed `suspend()` timer. This does not establish that notes remained
audible: their fade/stop was already scheduled in Web Audio. Hidden/page-away
handling now zeros the bus, disposes voices and invokes native suspension
immediately; visible user mute retains its fade. Candidate Safari checks gate
the PR; explicit post-deployment workflow runs verify the live release separately,
so a known older production defect does not obscure candidate validation.

## November 23 native Safari music — desktop verified

The user requested actual Safari playback verification after the music release.
The new native Safari workflow uses the preinstalled Safari/SafariDriver on an
ARM macOS runner, with ordinary WebDriver input against the built candidate and
the live site. It checks an actual native audio clock/output first, then the
music controls, preferences and tab lifecycle. It does not bypass autoplay or
override player size. The workflow artifacts and its pull request record exact
versions, target URLs, results and limits. Do not count Windows Playwright
WebKit's unavailable audio API as successful Safari playback, or treat desktop
Safari as physical iPhone/iPad validation.
PR #105 merged as `e231715efb0be678d43e8062a503d7fec123b169`; native Safari run
`45323056360` passed ten checkpoints on each target in Safari 27.2/macOS 26.7.2.
Actual audio output and advancing clocks, mute, saved choice, independent effects,
rapid toggles, three actual background/return cycles and tutorial controls passed.
No game-code fix was needed. Hosted Safari PNGs were background-only and are not
visual-QA evidence; native click/hit-test/state/audio checks remain valid.

## November 23 ambient music — released

The user approved an original, subtle ambient space soundtrack, **muted by
default**, with an easy menu toggle and a remembered preference. Settings now
distinguish **Music** from **Effects**, with no extra pinned arena control.
Music opt-in is separate from the existing effects preference; ordinary entry,
keyboard and touch gestures can resume previously enabled music even when effects
are muted. The existing tutorial action strip also includes Music so it remains
reachable while the normal game menu is hidden. The user authorized commit,
merge to main and production deployment on November 23. PR #104 was merged as
`a78e0e1c49f16672bacf96b9e5852a8b4cf9b57b`, and production workflow
`45319802301` succeeded. Fresh hosted Chrome desktop/phone-emulation checks all
passed (six cases), with healthy production status and a byte-for-byte match
between the served `main-DGaEGhHk.js` and the validated client build. The PR
records exact release evidence and remaining device-validation limits.

Verification on November 23:

- Production build/package verification and client/server type checks pass.
  Targeted TypeScript lint reports no errors and one existing non-null-assertion
  warning in `Sound.ts`; whitespace checks pass.
- All eight original desktop music/menu cases pass with no retries. The final
  expanded run has **66 passed, zero failed and 24 skipped** across ten
  desktop/phone/tablet/landscape profiles. Chromium and Firefox checks measure
  real destination-bound audio signals for opt-in, mute, independent effects,
  persisted choices, rapid toggles, storage failure and background pause/resume.
  Pause/resume uses a deterministic visibility event, not a physical device
  backgrounding test. No player size is overridden.
- The Windows Playwright WebKit runtime has no native Web Audio API, confirmed
  in a bare browser without app instrumentation. Its 24 audio-output cases are
  explicitly skipped; its menu and unavailable-audio controls/error-handling
  cases pass. At that Windows-only checkpoint actual Safari audio was unverified;
  the native desktop follow-up above adds separate evidence. Physical-device
  listening/backgrounding remains unverified. Skips do not count as audio passes.
- Rendered screenshots were inspected for desktop, portrait phone/tablet and
  landscape tutorial controls. Touch targets, keyboard focus/Space activation,
  saved state, tutorial/menu synchronization and menu overflow are checked.
  Artifacts and the final log are under `.tmp/music-validation/`.
- Checks exposed and fixed two real defects: the inactive drawer overlay could
  intercept tutorial input during its fade, and a pending AudioContext suspend
  could silence the effects unmute confirmation. Regression checks now pass.
  A separate final code review found no blocking regression.
- The existing Firefox desktop CI job now includes the focused music/menu
  regression suites. Preserve the required gameplay and both Firefox gates.
  Its Linux container supplies a clocked PulseAudio null output device: without
  a sound backend, native Firefox AudioContexts stayed suspended after input.
  Audio-output assertions remain unchanged; failures attach context/clock data.
  Production verification must independently check health, the served client
  revision and fresh-session music off/on/off behavior after the workflow; the
  workflow's final verification step only prints the deployment details.

Internal UI review (heuristics, not measured quality): usability, hierarchy,
consistency, responsive layout and feedback are 9/10 for this scoped control;
accessibility and performance are 8/10 because broader validation is incomplete.
Next validation priorities are screen-reader/text-enlargement checks on physical
devices and sustained mobile audio/battery profiling, including Safari. These
limits do not justify unrelated visual redesign or gameplay changes.

## November 22 Play tester update and distribution certificates

The user provided the correct existing Play Console account. The drewclark.io
Console app `io.drewclark.ascendavoid` is confirmed in closed testing;
the active Alpha release inspected November 22 is 1 / 1.0.0, and only code 1
appears in the app-bundle list, leaving the prepared code 2 unused. Earlier notes
that the app had never been uploaded are historical. Keep this package and its
existing signing setup. Console's upload certificate matches the local key.

Production website associations now include the three authoritative Play
app-signing fingerprints alongside the local direct-install fingerprint. Test's
association remains separate. Commit/deploy these public associations and verify
direct 200 JSON on apex, old and www hosts before rolling out the code-2 native
fullscreen candidate to Alpha. Record Console review/rollout state and verify
the actual Play-installed update; the direct-APK Pixel checks below do not prove
Play distribution trust. Published eligible-track updates follow users' Play
update settings. See [ANDROID_RELEASE.md](ANDROID_RELEASE.md).

## November 22 Android browser-toolbar correction

The user rejects the browser toolbar above the installed Android game. This
supersedes the November 21 domain-migration tradeoff. Production native version
1.0.1/code 2 launches the canonical apex directly and explicitly trusts old/www
origins, keeping package/key/artwork and the isolated Test app unchanged.
Live association checks pass for all three origins. Signed production/Test
APK/AAB builds, release lint and compiled trust/signature/icon/SDK checks pass.
Production 1.0.1 was installed in place on the Pixel 10 Pro XL. Actual launch,
portrait/landscape gameplay, touch movement/inhale, capture and launcher-return
screens show no browser toolbar. Rotation lock was restored. Sound and other
devices remain untested. Commit, merge to main and production deployment are
authorized; the pull request and workflow provide the final release result.
See [ANDROID_RELEASE.md](ANDROID_RELEASE.md).

## November 22 asteroid practice — tow across the map

The user now explicitly requires dragging the relic across the map in the private
lesson. This supersedes the November 21 launch-only request. Keep the prepared
giant, require real pickup and relay delivery before charging, then aim and launch.
Retain the earned strike checkpoint after a miss. Earlier launch-only completion
remains historical achievement and does not certify the new hauling skill.
This correction is included in the authorized bot-label release; current checks
and limitations are recorded in [ASTEROID_TUTORIAL.md](ASTEROID_TUTORIAL.md).
Full build/types/schema/unit/lint checks pass locally, along with the five-profile
lesson matrix, corrected hauling framing and full-sequence desktop/phone checks.

## November 22 bot-label symbol removal — release authorized

- Removed the robot icon beside bot names and its unused drawing helper. Bot
  names use the same centered labels as human names; leader identification stays.
- Client production build, client TypeScript, targeted renderer lint and diff
  whitespace checks pass. Local production-client checks on desktop Chromium,
  Pixel 7 emulation and iPad emulation recorded bot-name draws with zero robot
  paints, page errors or horizontal overflow. Screenshots and results are in
  `.tmp/bot-labels/`. This is not physical-device or hosted verification.
- The user authorized commit, merge to main and production deployment on
  November 22. The pull request and production workflow record final checks and
  rollout status. Preserve the plain bot-name preference in future UI.

## November 21 asteroid practice correction — release authorized

The user requires a real **Practice / Tutorials → Launch an asteroid** lesson,
starting already large with a ready asteroid. The sixth private lesson is now
implemented: Ready → Aim asteroid → target the rival on the ordinary map →
launch. Actual shared strike damage certifies completion; a miss restores the
prepared checkpoint. It is also last in the full tutorial sequence. Existing
achievements survive and the sixth lesson starts unfinished. The separate
Game Menu/Help replay button is removed. Live size-threshold coaching remains.
Read [ASTEROID_TUTORIAL.md](ASTEROID_TUTORIAL.md) for current checks and limits.
Production builds/types/schema and practice/progress units pass. Across the
expanded matrix and corrective rechecks, all 137 applicable browser scenarios
pass on five desktop/phone/tablet profiles (eight device-specific skips).

The earlier live guide shipped in PR #99, main `e646a51`, Azure deployment
`44947176963`. The correction follows the user's authorization to commit, merge
and deploy. The current PR and production workflow record final release verification. The user separately
requested a live automatic-unlock test through actual earned gameplay, without
size overrides. That test passed November 21: an independent production spectator
confirmed width 1158 and the visible automatic first cue, with zero manual guide
requests. Private lesson setup and guarded threshold fixtures remain separate.

## November 21 domain configuration and release record

- Prepare `ascendavoid.com` as the canonical web address; refresh menu/QR/privacy
  links and allow apex/www/old origins. Exact old/www document visits redirect
  permanently; health, assets, association files, matchmaking and sockets stay
  direct. No gameplay or Android launcher changes.
- The user accepted possible browser chrome in existing Android installations
  after redirecting. Origin-local names/preferences/tutorial progress remain
  separate. See [DOMAIN_MIGRATION.md](DOMAIN_MIGRATION.md) for scope and rollback.
- The four website/verification records were saved through Squarespace with one-hour
  TTLs; exact values are in DOMAIN_MIGRATION.md. Preserve existing Email Security
  and Domain Connect records. Older recursive DNS answers can remain cached.
- Apex and www managed certificates succeeded and use `SniEnabled` bindings;
  exact names and expiries are in DOMAIN_MIGRATION.md. Before application cutover,
  normal play passed 4/4 across both hosts on desktop Chromium/iPhone WebKit, and
  the apex private combat tutorial passed 2/2 with normal TLS verification.
- All-host Node TLS/health/HTML/assets/manifest/association checks passed. Old-host
  and apex spectators joined the same advancing room and left cleanly. These
  checks used the existing production game code without admin/test hooks.
- At this pre-cutover checkpoint, final-head CI, merge/deploy, hosted
  redirect/new-metadata checks and portfolio-link cutover were remaining gates.
  [PR #98](https://github.com/life423/ascend-avoid/pull/98) records the final live
  rollout and verification after this checkpoint. The initial prepared head's
  required CI passed; physical-device review remains separate from emulation.

## November 9 gameplay follow-up — release approved

- Rounded camera framing keeps nearby small players visible beside a giant
  at the wall. The arena mask still covers the outside of the rounded floor.
- First spawns in established arenas favor reachable gems and similarly sized
  rivals when the existing clearance and escape checks allow it. Across 12
  paired late-join replays, first-minute captures fell from nine to four.
  Three of twelve runs assembled a weapon within three minutes in each build.
- Bots use the public comet countdown to look for an escape route. Loaded bots
  briefly favor a visible leader when their current shot could earn an injury,
  using their existing aim delay and accuracy. Four paired bot matches showed
  more qualifying target selections, with mixed injury and lead-change results.
- A comet strike opens the existing seven-second injury window only at 10%
  nominal damage or more. A graze can still cost gems and shove. The direct hit
  remains 75%. Each carrier has 60 cumulative seconds to tow a given relic.
- Fan and black-hole placement reject combinations that split previously
  connected routes for the largest bodies.
- Matched rear-puff trials found about 31 extra units of separation after half
  a second in open space and 45 near a rounded corner when a hit connected.
  The rear burst, 75% breath cost and inhale pressure rules retain their tuning.

## November 5 release — approved

The user reviewed the local result, said it feels good, and authorized commit,
merge to main, GitHub push and live deployment. The
[production workflow](https://github.com/life423/ascend-avoid/actions/workflows/deploy.yml)
records the merged revision and rollout result for this batch.

- [x] Run a current-rule overall growth/combat playtest against `9344b16`:
  fresh/established population time series, controlled shot/escape/weapon sweeps,
  full-layout giant navigation and recorded desktop/mobile browser encounters.
  Findings and limits: [OVERALL_GROWTH_COMBAT_PLAYTEST.md](OVERALL_GROWTH_COMBAT_PLAYTEST.md).
  The initial research pass was read-only; the following implementation and
  release were subsequently authorized.
- [x] Implement the requested meaningful player/fan projectile injury gate locally.
  Provisional minimum normalized power: 8%, using physical bodies and existing
  stored shooter power independently of banked gems. Weak hits retain their
  exact damage and brief stun; meaningful hits retain fixed non-refreshing 7s
  injury. See [EARNED_PROJECTILE_INJURY.md](EARNED_PROJECTILE_INJURY.md).
- [x] Complete automated desktop/mobile encounter review of the projectile gate:
  build/types/schema/lint, 59 server suites, 18 multiplayer scenarios and 28
  browser cases across desktop Chrome, Android Chrome emulation, iPhone WebKit
  and Firefox phone viewport pass. No physical-phone result is implied. The
  original pressure driver now records zero theft/knockouts in 72 weak-hit
  encounters. Root also checked normal input and weak/peer impacts in the local UI.
- [x] User reviewed the local candidate and approved release of both gameplay fixes.
- [ ] Continue ordinary human matches with the new projectile gate; the local
  controlled encounter remains at <http://localhost:3001/projectile-injury.html>.
- [ ] Review combined fan/hole placement for giant routes. A reproduced legal
  max-body layout stays compartmentalized until a fan retires; holes-only
  connectivity does not guarantee complete-layout connectivity. Keep physical
  collision and ordinary speed unchanged until a specific fix is chosen.
- [x] Implement the authorized persistent physical-growth account locally.
  Live gem losses now debit current growth proportionally; only new receipts
  regrow it. Overflow wealth, no-op updates, landing and spawn retries cannot
  restore old growth. Capture conversion, 60-unit flight shells, exact transfers
  and once-only pending rewards remain intact. No other tuning values changed.
  See [GROWTH_ACCOUNTING.md](GROWTH_ACCOUNTING.md) and its measured comparisons.
- [x] Verify build/production package, client/server types, unchanged wire schema
  and lint; all 60 server suites, 18 multiplayer scenarios and 38 browser cases
  pass. Browser coverage includes four growth-review profiles, 28 combat cases,
  plus standard bullets and the full five-lesson sequence on desktop/Android
  emulation. Independent review also caught and fixed a near-cap rounding issue;
  tiny new pickups no longer erase accumulated fractional losses.
- [ ] Continue ordinary-match review of growth loss and genuine regrowth; the controlled review is at
  <http://localhost:3001/growth-account.html> and in ordinary matches. Existing
  upkeep now physically shrinks capped players at its unchanged rate (about
  1470→1426.5 width after one minute from 10m gems without gains).
- [x] Normalize assembled-weapon injury credit by pre-hit body width in the
  local candidate. Exact gem losses and builder rewards still use the gem bank.
  See [EARNED_WEAPON_INJURY.md](EARNED_WEAPON_INJURY.md).
- [x] Give smaller bots room to forage around a giant's flank and rear, react
  to visible turns, and use their speed for outer-cone retreat. See the paired
  local results in [BOT_GIANT_AVOIDANCE.md](BOT_GIANT_AVOIDANCE.md).
- [ ] Solo review with 11 real bots at <http://localhost:3001/bot-giant.html>.
  Compare close front, close flank, and a pursuit after turning toward the bot.
- [ ] Consider fan-opening revalidation for late growth/forced-entry overlaps.
  Existing selection already reserves players; the controlled 795-unit opening
  correction is an edge case, not proof of ordinary fans spawning under giants.
- [ ] Continue newcomer and device checks. Human-versus-human matches are
  deferred until another player is available.

## Released November 4 — PR #84

The user reviewed this local candidate, said it feels good and authorized commit,
merge to main, GitHub push and live deployment. The
[production workflow](https://github.com/life423/ascend-avoid/actions/workflows/deploy.yml)
records published commit `9344b16` and its successful rollout. Required CI passed
normally; the earlier one-time override was not reused. The local main checkout
was synchronized and clean before this subsequent playtest work.

- [x] Implement periodic black-hole retirement and safe relocation, with a
  closing warning, harmless new-location warning, activation revalidation and
  bounded retries. Provisional values: 60s active, first-cycle 12s slot stagger,
  3s closing, 1.5s dormant, 4s warning, 1s blocked retry. Preserve safe ordinary
  walking, shot-only lethality and full-size routes around holes. See
  [BLACK_HOLE_RELOCATION.md](BLACK_HOLE_RELOCATION.md).
- [x] Replace tilted ellipse art with circular dark cores and broken circular
  rings in both world and minimap. Hollow gold warns; closing retains its full
  lethal core until disappearance. No new gameplay banner or sound.
- [x] Improve HUD/award text readability without changing the restored Menu
  layout. Fade overlapping glass, retain outlined text and group readable
  gain/loss counters clear of the crown/name. Clarify tutorial radar/ownership
  and Help's black-hole warnings. See [HUD_READABILITY.md](HUD_READABILITY.md).
  Human recognition still needs review.
- [x] Pair this Mac with the user's Pixel 10 Pro XL over Wi-Fi. No APK installed.
  User selected Chrome-only phone testing; physical Firefox remains pending.
  Track exact checks in [DEVICE_VALIDATION_2026-11-04.md](DEVICE_VALIDATION_2026-11-04.md).
- [x] Short actual Pixel Chrome check: approximately 60Hz animation callbacks
  over 15s, no gaps above 50ms or page/network errors. Joystick plus inhale,
  release, puff and finger-scrolling pass. Phone Chrome can open
  <http://localhost:3001/> while the paired ADB connection and Mac preview run.
  This does not establish long-session, landscape or Firefox performance.
- [x] Review later hole-size, size-tiered weapon and pre-launch fan-aim directions.
  Concrete proposals and dependencies are in
  [NEXT_GAMEPLAY_DESIGNS.md](NEXT_GAMEPLAY_DESIGNS.md); these ideas are not enabled
  or agreed balance values. At this release fan impacts injured on any spill;
  the November 5 projectile gate now requires physical impact power for injury.
  Deliberate fan aim remains a separate design decision.
- [x] Verify build, schema, client/server types and lint; 58 server suites,
  18 multiplayer scenarios and 49 browser cases across the hole, mobile,
  starfield and HUD suites pass. Three 180s/20-bot simulations recorded 19 safe
  relocated openings with no all-hole starvation. Human balance, long sessions
  and globally open routes through existing fans are not established by this.
- [x] User reviewed the local candidate and approved release.
- [ ] Continue ordinary human matches and longer device sessions after release.

## Released November 4 — PR #83

The user reviewed the local version, said it feels good, and authorized commit,
merge to main, push and live deployment. The
[production workflow](https://github.com/life423/ascend-avoid/actions/workflows/deploy.yml)
records the final published revision and deployment result.

- [x] Make all assembled weapons earn injury through a meaningful central hit or
  concentrated burst. Provisional threshold: nominal impact credit equal to 5%
  of pre-hit physical mass in a rolling 2s window. Damage, rewards, guards and
  fixed non-refreshing 7s injury are unchanged. See
  [EARNED_WEAPON_INJURY.md](EARNED_WEAPON_INJURY.md).
- [x] Measure the late growth curve and try a later taper/larger maximum on the
  **same arena with the same bot count**. Local trial starts extra taper at 840
  and approaches 1,470 width; early growth is unchanged. See
  [LATE_GROWTH_TRIAL.md](LATE_GROWTH_TRIAL.md) and its recorded comparison.
- [x] Accommodate the new maximum through initial hole placement: upper holes
  now start at 40% arena height. Full-body routes from all corners to the center
  pass authoritative human/bot checks; no reduced body/rim collision or walking
  damage. Dynamic relocation shipped separately in PR #84 above.
- [x] Measure speed, body-length travel and turns across size tiers. Current
  formula gives 109.3 units/s and a roughly 1.03s 90° turn at maximum width;
  half-width prey retain 18.9% faster walking. Clear hole-only corner-to-center
  routes take 18.7–20.7s. Keep testing whether this feels slow without becoming
  tedious; no speed/turning constants have changed in this trial.
- [x] Implement bounded large-player inhale framing locally. The view pans
  forward smoothly and returns on release; **no inhale-driven zoom** (explicit
  user preference). Preserve player visibility, rounded containment, ordinary
  movement framing and tutorial objective framing. See
  [INHALE_CAMERA.md](INHALE_CAMERA.md) for tuning and verification.
- [ ] Human playtest these provisional values in ordinary matches, especially
  first-hit breathing availability, burst injury, giant capture reach, continued
  physical growth and tighter hole/corner routes. Automated checks are not a
  claim of final balance. At extreme uncapped gem totals, existing weapon damage
  can again exceed the injury threshold in one hit; assess this dependency.
- Local normal game: <http://localhost:3001/>. Disposable controlled review:
  <http://localhost:3001/growth-review.html>. No opt-in gameplay flag. Local
  review is complete; continue the broader human/device checks below after release.

## Newly discussed design follow-ups

- [x] Implement the join modal locally over the live arena. Let players enter a name and choose
  controls before they spawn. Prefill saved choices on return. Show **Tutorial**
  and **Play now** on the first visit, then use a single **Play** action on
  later visits. Keep practice accessible from the menu.
- [ ] Human/device review of the implemented [inhale framing](INHALE_CAMERA.md):
  reading targets/shots, turning, mouth visibility, corners, crowded HUD overlap
  and motion comfort. Preserve the user's explicit **no inhale zoom** preference.
  Full-cone visibility cannot always coexist with the current portrait viewport
  and no exterior: at width 1,470 reach is 3,020 units beyond the mouth.
- [x] Implement the agreed black-hole close–warning–reopen relocation locally.
  The closing core remains lethal until gone; a shot arriving afterward receives
  no black-hole reward. New locations cannot open underneath a late entrant.
- [x] Redesign black-hole world/minimap icons as circular dark cores and broken
  circular rings; retain distinct hollow warning and retiring live states.
- [ ] Consider modest small/medium black-hole size variation after relocation.
  This is an idea, not implemented tuning. Match visible/core/rim geometry and
  minimap size cues; check giant routes and avoid closing corridors with huge holes.
- [ ] Explore size-tiered weapons as a later progression goal. Physical size
  could unlock a recipe, while rare contested parts and an exposed build process
  earn the strongest weapon. Decide shrink-before-completion, duration/ammo and
  counterplay. Do not grant an automatic leader weapon or silently add recipes.
- [ ] Discuss pre-launch self-aiming in a fan. Existing fan flight has limited
  steering; a bounded aim/loading opportunity would be separate. Preserve small
  ammunition's physical limits against giants, avoid player-shot shooter bonuses
  on fan launches, and prevent re-entry spam. No implementation is approved yet.
- Arena enlargement and additional bots are **deferred**. First assess more
  rewarding physical growth, small-player escapes and mobile performance on the
  current arena. The user does not need to know an exact score where reward fades.

## Bot giant awareness — released November 4

- [x] Use actual mouth-facing inhale reach and bot radius for proactive giant
  avoidance, retaining the existing close-body caution and normal reactions.
  Other balance constants are unchanged. With the gem-clearance fix below,
  build/types/schema/lint, 53 server unit suites, 18 multiplayer scenarios and
  nine desktop/emulated-mobile checks pass (six AI and three full gem fields).
- [x] User reviewed the local [bot giant-awareness fix](BOT_GIANT_AVOIDANCE.md),
  said it feels good, and authorized commit, merge and live deployment. The main
  deployment workflow records the published revision and result.
- [ ] Continue ordinary-match testing of giant chasing, crowded encounters and
  whether bots remain engaging; retain the unchanged balance constants.
- The 288-case comparison shows earlier retreat with unchanged tuning, but its
  three-second warning setup does not establish human balance or invincibility.

## Gem placement — released November 4

- [x] Keep initial/refilled gems, showers, surge crystals and jackpots clear of
  black-hole rings. Clear settled overlaps while preserving moving drop paths,
  normal counts, values and refill/expiry timing. See
  [GEM_BLACK_HOLE_CLEARANCE.md](GEM_BLACK_HOLE_CLEARANCE.md).
- The user reported the overlap while the bot release was pending. This fix is
  included in released PR #82; the main deployment workflow records the rollout.
- Required GitHub CI statuses stayed queued despite completed successful logs,
  including a fresh run. The user explicitly authorized a one-time admin merge
  override. Original branch protections were restored and verified unchanged.
  Treat as isolated for now; investigate GitHub Actions/check reporting if it
  recurs. Do not reuse the one-time override as standing permission.

## Rounded camera follow-up — release approved November 3

- [x] Constrain the whole camera viewport to the rounded arena, including large-player
  visibility, growth, knockout/respawn and phone rotation. Geometry and browser checks
  pass locally; see [ROUNDED_CAMERA.md](ROUNDED_CAMERA.md).
- [x] User reviewed the local camera and approved release. Continue longer device
  playtests of corner zoom, maximum-size bodies and HUD overlap. Giants retain their center/body core; their outer edge can crop at
  a curved wall because a full circular body and zero exterior cannot always fit
  in the same rectangular viewport.
- [x] Camera follow-up approved for commit, merge and production release. The
  protected main deployment workflow records the published result.
- Menu experiments were explicitly reverted. Keep the original top-right Menu box
  with the minimap underneath; no collapsed dock, hidden-menu gesture or relocated icon.

## Rounded corners — release approved November 3

The user requested actual rounded corners with matching collision/movement and
smooth large-player navigation. The local implementation uses a 700-unit radius
on the 4200-unit arena, shared by server movement, prediction, world outline and
minimap. Growth, knockback, wall-puff recoil, flights, safe spawning and reachable
pickups/parts honor the same shape. Small/large/maximum-size corner checks pass;
see [ROUNDED_ARENA.md](ROUNDED_ARENA.md) for verification and local preview links.
The user reported that it feels good and authorized release. The protected
[main deployment workflow](https://github.com/life423/ascend-avoid/actions/workflows/deploy.yml)
records the published revision and deployment result. Keep 75% breath, shove
strength, speed and unrelated tuning.

## Previous verified live release — defense

- Live main: [`5ca85fb`](https://github.com/life423/ascend-avoid/commit/5ca85fbea932c55f73657ba193898e5eb0b52b22),
  [PR #76](https://github.com/life423/ascend-avoid/pull/76).
- [Production deployment](https://github.com/life423/ascend-avoid/actions/runs/41542025055)
  succeeded. Azure revision `ascend-avoid--0000116` was healthy, with one replica
  and 100% traffic. Live health, client bundle and WebSocket puff receipt passed;
  a full-meter puff left exactly 25% breath.
- Defense now costs **75% of a full breath**, with normal refill, no fixed
  gameplay cooldown and no added refill pause. Earliest next puff from a full
  starting meter is about 1.5s later with uninterrupted idle refill; from empty,
  collecting 75% takes 2.25s. Inhale shares the meter.
- Front/rear puffs preserve the pursuer's held inhale, latch and accumulated
  pressure. Ordinary loss of range/aim still decays contact. Rear arc is **140°**;
  front cone, reach and shove strength stay unchanged. Valid-hit recoil blocked
  by a wall can redirect along movement input within its existing recoil budget.
  Empty puffs cannot dash. No gust stun, shield, solid barrier or guaranteed escape.
- The user tested 75% and said it feels good. Build, types, schema, lint,
  47 unit suites plus progress checks and 45 desktop/emulated-mobile browser cases
  passed locally. Required CI and production unit/multiplayer checks passed.
  This establishes mechanics and release health, not broad human balance.
- Audit cleanup, README/gameplay screenshot, favicon/source-bundle placement,
  itch.io embedding headers and the share QR are complete. No unfinished release
  steps remain for that earlier release.

## Next playtests

1. Compare first-spawn pacing, lead turnover, giant routes and relic contesting
   with people in ordinary matches.
2. Compare longer physical Pixel sessions in Firefox and Chrome, including
   landscape and touch input under load. The Firefox CI and prior short physical
   results are documented in [device validation](DEVICE_VALIDATION_2026-11-04.md).
3. Review rear-puff reliability against a tracking player and decide whether its
   hit timing or strength needs a separate change.
4. Revisit [later gameplay designs](NEXT_GAMEPLAY_DESIGNS.md) when ready. Fan
   self-aim, tiered weapons and variable hole sizes are separate design work.

## Remaining work

### Defense and cornering

- [x] Local tracking playtest of released corners and 75% defense: nine UI-directed
  drills, 24 desktop/emulated-mobile input runs, and 1,872 scripted cases at the
  released 30Hz step plus a 60Hz sensitivity repeat. No gameplay tuning changed.
  See [CORNER_DEFENSE_PLAYTEST.md](CORNER_DEFENSE_PLAYTEST.md).
- [x] Add overlap-aware score/leaderboard glass fading while retaining opaque
  outlined text and the explicitly restored top-right Menu layout.
- [ ] Human review of top-left fights and face/airflow feedback with that fading.
- [x] Implement and locally test bounded wall slip from confirmed rear hits,
  sharing the existing caster recoil budget with front hits. Preserve 75% cost,
  recipient shove, ordinary capture and incoming pressure. See [REAR_WALL_SLIP.md](REAR_WALL_SLIP.md).
- [x] User reviewed rear-hit wall slip, reported that it feels good and authorized
  commit, merge and live deployment. The main deployment workflow records the
  released revision and result. Flank misses still give no slip; do not expand
  hit geometry or strengthen shove without a further decision.
- [ ] Assess 75% breath in real matches: a useful first escape, cost of misses,
  repeat pressure, and the shared choice between puff and inhale. Keep current
  shove strength and other balance unchanged until a further change is chosen.
- [ ] Evaluate wall-slip recoil at all walls/corners, with moving/tracking
  pursuers, size differences, diagonal input, several attackers and nearby holes.
  Check that movement can clear a mouth, while a failed escape can still be caught.
- [x] Implement rounded arena corners with matching server collision, movement,
  client prediction and visuals, including giant navigation. Implemented locally
  November 3; the user subsequently approved commit, merge and deployment.
- [ ] Playtest residual boundary pinning with people after the rounded-corner
  change. Rounding and wall slip do not guarantee escape from a tracking mouth
  or a crowded fight; choose further counterplay from evidence.
- [ ] Confirm real-phone puff registration, airflow readability and the remaining
  perceived-clash/control-lock complaint. Ordinary body contact and assembled
  weapon pushes are steerable; cannonball/turbine impact stun remains intentional.
  Do not restore automatic pressure cancellation or old overlapping protections.
  See [GUST_DEFENSE.md](GUST_DEFENSE.md) and [CONTROL_LOCK_AUDIT.md](CONTROL_LOCK_AUDIT.md).

### Growth, combat and the whole game loop

The November 4 [current-rule playtest](OVERALL_GROWTH_COMBAT_PLAYTEST.md) now
supplies reproducible evidence for the questions below. It identifies specific
follow-ups above; it does not close broader human-match validation.

- [ ] Validate time to a worthwhile first capture, shot, escape or build in
  ordinary play. Earlier scripted opportunity counts were much lower for passive
  gatherers than curious players; they do not establish newcomer understanding.
  Improve discovery without forced fights, bot handicaps or invented rewards.
  Assess whether friends can readily play together; a room-specific invite system
  remains a separate design decision beyond the shipped website QR.
- [ ] Measure opening setbacks, time to capability, small/medium knockouts,
  capture/ammunition supply, spill recovery, leader turnover and late giant counts.
  Compare the full time series, not a match average that hides late crowding.
- [ ] Test the released 25% rival-hit floor alongside stronger early hits,
  standard bullets, the 20%-wider shooter finish, injury theft and mouth finishes.
  Recheck meaningful damage, follow-up choices and near-peer escape opportunities.
  The pure 33% and capture-to-fire-delay experiments are not activated.
- [ ] Assess solo/group inhale, size resistance, injured outward retreat,
  repeat-capture recovery and safe respawns in human/group matches. Same-size
  inhale should allow understandable counterplay; proximity to the mouth can
  still be decisive. Keep healthy gem theft disabled.
- [ ] Validate the rare, durable-giant goal and memorable rivalries/replayability.
  Two or three giants in a 20-player arena is an observation target, not a quota.
  Sustainable hours-long reigns and human fun have not been demonstrated.
  Meaningful knockouts are part of the desired fun; do not optimize universal
  survival or act on the withdrawn accidental “too punishing” selection.
  See [GAME_LOOP_REVIEW.md](GAME_LOOP_REVIEW.md),
  [RIVAL_DAMAGE_AND_BREATH.md](RIVAL_DAMAGE_AND_BREATH.md),
  [BALANCE_VALIDATION.md](BALANCE_VALIDATION.md) and [INJURED_ESCAPE.md](INJURED_ESCAPE.md).

### Incoming shots and assembled-weapon fairness

- [x] **Implement ownership/safety cues for all six assembled weapons locally.**
  Mint `#80FFF1` rims with a small shield, paired friendly bolt trails, matching
  beam/Pulsar accents and minimap shields identify the actual local builder.
  Opaque navy `#07131F` edging keeps essential marks readable over white bodies
  and bright loot; recipe shapes and hollow/armed cues remain distinct. One brief
  assembly reveal respects reduced motion. Owner immunity and balance are unchanged.
  Implementation and verification: [WEAPON_OWNERSHIP.md](WEAPON_OWNERSHIP.md).
- [ ] Human/device review of the ownership cues in a crowded live match, including
  the actual Pixel/Firefox, bright overlaps and color-vision/readability. Automated
  mobile emulation does not establish physical-device or full accessibility compliance.
- [x] Ownership visuals approved for commit, merge and production release after
  the user's local playtest. GitHub Actions remains the release record.

- [ ] Check the player-cannonball warning on the actual Pixel/production camera:
  offscreen and partial entry, close/distant shots, moving defenders, several
  threats, changed trajectories, latency, HUD/touch occlusion and disappearing threats.
  The current warning uses up to 1.2s of deceleration-aware prediction; the original
  0.5s-only warning is superseded. No warning can create lead time before launch.
- [ ] Assess satellite/Pinwheel tracer-versus-gem recognition, close-launch fizzle,
  charge/readability, range and real dodge opportunities. Check giant central
  hits versus grazes, repeated Pulsar damage, two-weapon pressure and wall traps.
  Keep the classic spinning machine gun and Pulsar available alongside satellites.
- [ ] Confirm staggered construction availability keeps satellite/weapon clutter
  manageable even when players save and deploy cargo together. All six recipes
  already exist; evaluate current weapons before approving more.
- [ ] Play contested three-part assembly with people: discovery, matching guidance,
  reserved-part red X/mint ownership cues, healthy-carrier piece theft, interruption,
  defenses, takeover, recipe choice and deployment while continuously steering.
  Verify builder damage/knockout tally and gem awards remain understandable.
- [ ] Assess shot-only black-hole play and giant navigation around soft rims,
  especially by boundaries and under suction/recoil. Walking must remain safe.
  See [PROJECTILE_COUNTERPLAY.md](PROJECTILE_COUNTERPLAY.md),
  [WEAPON_FAIRNESS.md](WEAPON_FAIRNESS.md), [PULSAR_CRESCENT.md](PULSAR_CRESCENT.md),
  [WEAPON_PACING.md](WEAPON_PACING.md) and [WEAPON_CONTEST_PLAYTEST.md](WEAPON_CONTEST_PLAYTEST.md).

### Tutorial learning and visual clarity

- [ ] Observe fresh, uncoached players through all five lessons and the handoff to
  ordinary play: capture, deliberate aim/hit/finish, puff-and-flee versus injured
  escape, black-hole capture/shot/reward, and assembly/place.
- [ ] On real touch hardware, verify held joystick across Ready/automatic stage
  transitions, second-thumb actions, retained aim, local retries, reading time,
  and unobscured opponent framing. Countdown/loading/arrow escape are removed;
  do not reintroduce them from historical notes. Retain the joystick permanently.
- [ ] Confirm LET GO / HOLD AGAIN feedback explains exhausted held input without
  accidental firing/puffs; review lesson text and action reach at narrow sizes.
- [ ] Review the injured shell from front/rear/sides on a physical phone, including
  clear eyes, healing, holding ammo, finish effects and reduced motion. Artwork
  is implemented; recognition, appearance and device cost still need human review.
- [x] Fix transient gain/name/crown overlap locally with grouped gain/loss labels
  and a 12 CSS-pixel minimum at giant zoom. Preserve actual award values.
- [ ] Human/tutorial review of label recognition and newcomer comprehension. See
  [PRACTICE_TUTORIAL.md](PRACTICE_TUTORIAL.md) and [INJURY_ART.md](INJURY_ART.md).

### Physical device checks

- [ ] Confirm the Android Firefox rendering fix resolves the reported severe lag
  in a longer live session on the user's Pixel and compare with Chrome. The
  Android Firefox renderer shipped as `47941d2`; short local Pixel runs improved
  at both ordinary and giant size. See [device validation](DEVICE_VALIDATION_2026-11-04.md#november-8-firefox-rendering-release).
- [ ] Test Android Chrome/Firefox and the installed regular/Test wrappers in both
  orientations: movement/aim, puff/fire, weapon placement while steering, capture,
  flight, knockout/respawn, five lessons, sound/mute, menu finger scrolling,
  keyboard/name entry, focus restoration after Help and safe-area/browser-chrome changes.
- [ ] Test native Back, Home/resume, reconnect, repeat launch and a longer session
  for frame/input delays, heat and battery use. Record actual device/build/origin;
  keep physical results separate from desktop browser/device emulation.
- [ ] Recheck the original Pixel findings against the shipped fixes rather than
  treating their old issue text as current behavior. Trackers:
  [#66](https://github.com/life423/ascend-avoid/issues/66),
  [#69](https://github.com/life423/ascend-avoid/issues/69).

### Production performance and accessibility

- [ ] Freshly measure frame/input responsiveness, rendering under many effects,
  memory, console/network failures, PageSpeed/layout shifts and current metadata.
  Historic scores and predictor microbenchmarks are not on-phone FPS measurements.
- [ ] Review enlarged text, contrast/color-independent cues, reduced motion,
  keyboard/menu focus and screen-reader Help navigation. Full nonvisual gameplay
  has not been validated. The quiet projectile warning has no sound; any proposed
  alternative accessibility cue needs a deliberate design decision.

### Android readiness and deferred distribution

- [ ] Show both APK and web release identifiers in the menu; record actual device
  checks with the tested revision. Regular web changes arrive on a fresh load;
  native changes require an APK/Play update, with no automatic push to the phone.
- [ ] User action: copy the already restore-verified encrypted signing backup to
  secure off-computer storage and retain its full password separately. Never put
  keys/passwords into Git, images, workflow artifacts or issue attachments.
- [ ] Review both supplied V12 production/TEST icons on the Pixel launcher,
  other masks and themed icons. The source bundles, native resources and corrected
  installs are already done; do not recreate the artwork as an unstarted task.
- [ ] **Store preparation remains on hold pending Google account approval.**
  When resumed: finalize package identity, use the unmarked production listing
  icon, prepare privacy/Data safety/audience/ads/rating declarations from actual
  behavior, screenshots/feature graphic, Play signing association and an actual
  Play-installed check. Complete the applicable real-human testing requirements
  before a production application. Nothing has been published to Google Play.
- [ ] Later tooling follow-ups, not part of this release: native CI artifact
  distribution and more narrowly scoped Azure credentials/OIDC.
  See [ANDROID_TESTING_WORKFLOW.md](ANDROID_TESTING_WORKFLOW.md)
  and [ANDROID_RELEASE.md](ANDROID_RELEASE.md). Icon tracker
  [#68](https://github.com/life423/ascend-avoid/issues/68) still has stale pre-V12 text.

### Deferred CI and maintenance

- [ ] Restore wider Chromium and WebKit browser coverage on Linux. Preserve the
  required gameplay, desktop Firefox, and Android Firefox emulator checks.
  Physical Android performance remains a device playtest.
- [ ] Reconcile GitHub #66/#68/#69 with the later shipped changes when updating
  those trackers; retain their genuinely open physical-device/store/design work.
- [ ] Keep current docs separate from historical studies. Confirmed dead code/files
  and the follow-up audit cleanup are released; no known audit removal batch is
  waiting. Preserve the single-player fallback, browser networking adapters,
  neutral wire slots and intentional report/branding archives. Re-audit only
  when there is new evidence, rather than deleting required compatibility code.

## Completed or superseded requests — do not put back on the work queue

- **Shipped:** six weapon recipes, satellites plus Pinwheel/Pulsar, reserved sets
  and missing-part guidance, fewer orbital sets/staggered availability, healthy
  carried-part theft and moving deployment; builder gem rewards plus damage/KO tally.
- **Shipped:** large-body weapon fairness, readable weapon shots/charges,
  softer weapon pushes, bot deliberate aim/shared rules, group-pressure limits,
  shot-only black holes with safe soft rims, safer spawns and short recovery protection.
- **Shipped:** fixed non-refreshing seven-second injury, permanent gem losses,
  rapid injury theft and decisive mouth/cannon finishes. Sustained-theft
  continuation was later **removed**; it must not keep vulnerability alive.
- **Current capture:** healthy capture requires a captor at least 1.3× wider;
  captured prey become standard 60-unit ammunition;
  capture transfers excess growth above that bullet size, not the old 30% share.
  Hold duration uses pre-transfer sizes; input must be released before firing;
  the captor alone aims. Injury blocks inhale and puff, while ordinary movement
  and firing an already-held captive remain available. The old 15% weakened
  inhale proposal is superseded by this breathing block.
- **Removed by later decisions:** shot-follow/tether movement; belly salvage,
  interior bonus gems and pending payouts; arrow escape, captive steering,
  daze/loading prerequisites and tutorial countdowns. Belly downtime and tuning
  these removed systems are not outstanding work. Do not restore without a new request.
- **Shipped UI:** uncluttered arena notices/drawer history, symbol/color locked-part
  cues, revised menu/minimap layout with player count removed, mobile text centering,
  touch-scroll/focus/input fixes, optional five-lesson practice and exhausted-input cues.
- **Shipped maintenance:** confirmed audit cleanup, README plus actual gameplay
  image, favicon/source assets in the correct folders, itch.io embedding support,
  and the friend QR linking to https://ascend.drewclark.io/.
- **Withdrawn/superseded:** injury movement slowdown; fixed puff cooldown or refill
  pause; 35%/80% puff trials; old 0.5 speed exponent/130 minimum; automatic pressure
  reset. Current movement remains the released quarter-power size rule without a floor.

## Ideas requiring a decision

Additional boundary counterplay beyond the local rounded corners, more weapon types, run-over
power-ups, further weapon/capture pacing changes and alternate accessibility cues
are discussion items, not approved implementations. The fifteen earlier growth/
combat options and five cannon-strengthening options remain preserved in
[the historical inventory](TODO_HISTORY.md#fifteen-growth-and-combat-ideas-to-evaluate).
Do not apply them as a bundle or activate the pure-33%/one-second firing trials
without a new decision. Future tuning preserves shared human/bot mechanics,
finite non-wrapping boundaries, visible eyes, the existing joystick, safe ordinary
black-hole navigation and the user's preference for clean, contextual UI.

## Resume notes

Working copy: `/Users/andrewclark/programming/ascend-avoid` (the old Codex worktree
path is stale). Latest tested local game was served at http://localhost:3001/;
check the process before assuming it is running. Start future gameplay edits on a
feature branch, verify the changed behavior, and use the protected PR/main release
workflow when publication is authorized. Production currently uses **one replica**
for in-memory Colyseus rooms; scale-out requires deliberate shared-state/matchmaking
work. Test candidates on the separate staging/Test app when appropriate.
