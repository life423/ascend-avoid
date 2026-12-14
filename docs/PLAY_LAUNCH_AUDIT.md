# Ascend Avoid · Google Play launch audit

December 14, 2026 · `io.drewclark.ascendavoid` · source `2056694`

**Keep the closed test running. Google published the corrected description and Data safety answers on December 14. Hold the public rollout until the child-safety and Android delivery questions below are resolved.** These are release recommendations. The console showed no open policy issue, and Google has not issued a rejection.

## What can still change

The application under review requests permission to use Production. Approval unlocks that track. A public release still has to be prepared and submitted. Local work does not alter the answers already sent or guarantee a particular outcome. See [Google's production access process](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en) and [publishing process](https://support.google.com/googleplay/android-developer/answer/9859751?hl=en).

| Where | What can be corrected | How players receive it |
| --- | --- | --- |
| Play Console | Data safety, full description, screenshots, privacy URL, contact details, audience and rating answers | Review the changes in Publishing overview. No binary change is needed for metadata alone. |
| Hosted game and server | Nickname checks, safety copy, data minimization, moderation, UI fixes | After testing and deployment, the installed 1.0.2 app loads the hosted game on a fresh page load. Existing sessions and historical records need separate handling. |
| Android package | Bundled game content, WebView behavior, native permissions and owner-only SDKs | A new signed bundle with an unused higher version code, tested via Play before release. |

Do not withdraw the production access application just to edit the listing. Google warns that submitting more changes during an **app review** may extend that review. It does not say a listing edit automatically restarts a production access application. Check the [publishing queue guidance](https://support.google.com/googleplay/android-developer/answer/9859654?hl=en) before sending changes.

## Initial audit findings before the December 14 Play update

### 1. Data safety conflicts with the running game

The November 21 declaration in App content reported no collection or sharing. The hosted game collects nicknames and play activity. The private monitor retains names, room and session identifiers, timestamps and duration for up to 30 days. It records actual play and tutorials, excluding bots and entry previews. Join and leave logs also include names. Owner arrival alerts can carry a name outside the arena.

This already affects closed testers on Android 1.0.2. Google's [Data safety definitions](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en) cover closed tests, developer-controlled WebViews and nicknames. Changing the nickname filter alone would leave the declaration inaccurate.

- Reconcile [the field-by-field draft](PLAY_DATA_SAFETY.md) with the builds actually distributed. Include **Name** and **App interactions**, their purposes and retention. Separate live gameplay actions from retained activity. Check whether any IDs identify devices or installations versus individual sessions. Assess the owner Firebase installation separately if distributing 1.0.3.
- Verify the encryption response across all endpoints. The console summary indicated no encryption, while the game uses HTTPS and WSS. Review service-provider and expected multiplayer-display exceptions before declaring sharing. Collection and sharing are separate questions.
- The [privacy page](https://ascendavoid.com/privacy-policy.html) is linked before Play and in the menu. The old URL redirects successfully. Use the direct URL in Play. Verify the support and deletion process, including historical logs. Disclose unexpected uses in context and assess consent under [Google's User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en).
- Prefer anonymous session counts and durations for history, with names restricted to active play where needed. Send generic arrival alerts with a player count and room link. Remove raw names from routine logs. Review existing records separately and update the policy to match the final behavior.

Evidence in [GameRoom](../server/rooms/GameRoom.ts#L393), [monitor](../server/owner/monitor.ts#L6), [browser alerts](../server/owner/push.ts#L144), [Android alerts](../server/owner/native.ts#L121) and [network setup](../src/managers/MultiplayerManager.ts#L33).

### 2. Replace the public description

The saved English full description starts with “Paste the longer description I sent above” and tells the developer to save a draft. This fails to explain the product. Use accurate player-facing copy under [Google's metadata policy](https://support.google.com/googleplay/android-developer/answer/9898842?hl=en).

**Suggested full description**

> Start small and race for gems in a live space arena. As you grow, you can inhale smaller rivals and launch them as cannonballs. Fire at a bigger rival to knock gems loose, or aim for a black hole to claim a reward.
>
> Small creatures can turn quickly and slip out of danger. Bigger creatures can take on tougher opponents. Use a gust to break away, ride a fan to escape, or collect three matching parts to build a weapon.
>
> Jump straight into a match or practice at your own pace in six optional lessons. Play online with other players and bots that fill the arena. An internet connection is required. No account is needed.

## Resolve before public release

### 3. Keep nicknames personal without publishing contact details

**Reproduced locally with fictional data.** An email entered at startup appeared in a second client's arena state on phone and tablet. Desktop and phone accepted a saved email, a phone number and a domain during rename. The final email remained in private session history after disconnect. No real contact data was used.

Keep typing available wherever appropriate. Change **Your name** to **Public nickname** with the hint “Other players can see this. Keep contact details private.” Keep the generated default and one-tap Play. Reject obvious email addresses, phone numbers, links and invite codes in context. Allow names like `Nova42`, `Dr. Orbit`, `R2-D2` and `Zoë`. Avoid banning all digits, periods, punctuation or non-English letters.

Check the full input before shortening it, including pasted text, Unicode lookalikes and hidden separators. Validate before saving or sending and enforce the same rules on the server. Keep the last safe name on a rejected rename. Replace unsafe saved defaults before reconnecting. Give a short inline explanation without repeating the rejected value. Test that rejected text never reaches other clients, logs, session history or notifications.

Review [saved names](../src/core/PlayerName.ts), [entry](../src/ui/JoinUI.ts#L145), [desktop Save, Enter and blur](../src/ui/DesktopChrome.ts#L82), [mobile Save](../src/ui/DrawerUI.ts#L186), [server join and rename](../server/rooms/GameRoom.ts#L292), [direct join](../server/rooms/GameRoom.ts#L385) and [tutorial entry](../server/rooms/TutorialRoom.ts#L55).

**Residual risk.** Ages 9–12 are selected alongside older audiences. There is no general chat, but a public, changeable name can convey free text. I found no player reporting, blocking, name moderation or adult controls. A filter cannot catch every disguised message. Google does not specify a particular email filter or require preset names for every game.

Review the [Families social-feature requirements](https://support.google.com/googleplay/android-developer/answer/9893335?hl=en) and [user-generated content rules](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en). If applicable, implement safety reminders, adult management, adult action before children can exchange personal information, terms, reporting, blocking and moderation. A lower-friction fallback is generated public aliases for players who cannot use custom names, with a private local label. Check the [FTC guidance on contact-capable screen names](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions) with a children's privacy specialist. Revisit the audience and IARC answers against actual gameplay, public names and cartoon combat. Current ratings include Everyone and PEGI 3.

### 4. Review the Android player experience

Play has **Alpha 1.0.2, code 3**. The [native launcher](../android/app/src/main/java/io/drewclark/ascendavoid/LauncherActivity.java) opens the hosted game with immersive display, navigation and connection recovery. Google's [Families functionality rule](https://support.google.com/googleplay/android-developer/answer/9893335?hl=en) specifically addresses apps that only present a website in a WebView. This is a material review risk, not a finding from Google. Document what the Android app adds for players. Consider packaging the shared game client with meaningful local functionality such as playable offline practice if the wrapper falls short. Preserve common physics.

**1.0.3, code 4** adds private owner alerts. It was installed directly for the owner. Do not assume testers have it. Ordinary installs have messaging auto-init disabled. The newer package adds notification, boot, network and messaging capabilities. Prefer separating owner tooling from the player release. If restricted features ship, reconcile [reviewer access](https://support.google.com/googleplay/android-developer/answer/15748846?hl=en) with the actual build and provide isolated demo access where required. Never share real owner credentials or live player history.

## Improve launch quality

- **Listing imagery.** Four phone captures are present. The inspected menu shot shows the previous domain, blue surround and older audio controls. Capture current gameplay, ideally three or more 1080 × 1920 portrait shots for [recommendation eligibility](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en). Lead with a capture, a black-hole shot and a giant chase. The icon and feature graphic are present.
- **Contact details.** Store settings list a public phone number. Confirm that is intentional. Prefer a dedicated support contact. The portfolio link works.
- **Tutorial.** The start button's text contrast falls from 11.78:1 to 1.36:1 on hover. Give the [primary hover state](../src/practice/practice.css#L4) a legible foreground. At 360 × 280, Ready starts outside the scrollable toolbar. Keep it visible and scroll secondary actions. At 320 × 568, 360 × 640, 412 × 915 and 568 × 320 the visible actions were reachable without scrolling.
- **Friend link.** The [QR code](../src/ui/DrawerUI.ts#L13) opens the game home page. It cannot guarantee a shared arena. Say “Share the game” or provide a room-specific invitation with a full-room fallback.

### Interface review

These scores out of ten are design judgments for prioritization. They do not predict Google approval or measure player satisfaction.

| Surface | Usability | Hierarchy | Accessibility | Consistency | Responsiveness | Feedback | Performance | First improvement |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Entry and rename | 7 | 8 | 7 | 7 | 8 | 6 | 8 | Explain visibility before typing. Use the same accessible error and safe recovery on Save, Enter and blur. Test with the keyboard open on the Play build. |
| Lessons | 8 | 8 | 6 | 7 | 7 | 8 | 8 | Fix hover contrast and keep Ready visible. Check focus and transition timing with enlarged text on a slower device. |
| Arena and menu | 8 | 8 | 7 | 8 | 8 | 8 | 7 | Clarify the QR destination. Check readable labels and control reach during recovery, then measure frame times in a crowded room. |

## Verification record

| Check | Result and limits |
| --- | --- |
| Hosted game | Home, health, privacy redirect, manifest and Digital Asset Links responded. Main client asset names matched the local production build. This does not establish the running server commit. |
| Build and multiplayer | Production package verification, unit suite and 19 of 19 multiplayer scenarios passed. Signed local 1.0.3 APK and bundle verification passed. Target API 36, minimum 24. |
| Browser checks | Chromium desktop, emulated Android phone and tablet. 108 passed, 24 skipped and 3 failed. Temporary checks selecting the game canvas and visible tutorial buttons passed on rerun. The original selectors in [viewport](../tests/e2e/viewport.spec.mjs#L73) and [tutorial layout](../tests/e2e/tutorial-layout.spec.mjs#L52) still need correction. |
| Full tutorial and reconnect | All six lessons completed at regular phone size and 320px with reduced motion. Phone and tablet reconnected after a local interruption with a new session. |
| Rendering | 18 additional checks passed, including offscreen effects and cached starfield rendering. The 30-frame background sample reached 400 draws per frame on tablet and desktop, 172 on phone. No per-frame canvas allocations were observed. This does not measure sustained Android frame rate. |
| Private dashboard | Two checks failed with the local production monitor unconfigured. All three passed with an isolated test store. No real owner data was used in the tests. |
| Release evidence | Historical direct APK checks cover 10 emulator and 5 Pixel cold starts. No fresh Play install, physical device test or complete pre-launch device report in this audit. Sparse crash data cannot establish reliability. |

Before rollout, test a fresh install from Play and an upgrade. Check portrait startup before and after Play, rotation, keyboard, Back, offline startup, interrupted matches, privacy access, nickname handling, tutorials and ordinary installs without owner prompts. Check Play vitals and pre-launch results for that exact build. Recheck the visible listing and Data safety preview after approval.

## December 14 follow-up in Play Console

After the read-only audit, two changes were saved in Publishing overview. The English (United States) full description now uses the three paragraphs above in the pending change. The app name, short description, screenshots and release tracks were left intact. Production access was still under review.

| Data safety entry | Answer saved | Reason |
| --- | --- | --- |
| Name | Required, retained, functionality and analytics | Every participant has a chosen or generated nickname recorded in session history. |
| App interactions | Required, retained, functionality and analytics | Arrival, rename, departure, mode and session timing support the owner dashboard. |
| Other actions | Required, ephemeral, functionality | Live gameplay commands support the match in memory. Reassess if gameplay recording or event analytics are added. |
| Device or other IDs | Required, retained, functionality, analytics and security | This includes connection IDs used for sessions, activity counts and [message limits](../server/rooms/GameRoom.ts#L357). No advertising ID was assumed. |

The preview showed encrypted transport, the three retained types, and no third-party sharing under Google's [service provider and expected user action exceptions](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en#sharing). Other players can still see multiplayer names and gameplay. The optional deletion URL was left blank pending clearer public instructions about what is deleted or kept. The existing Families commitment and privacy URL were unchanged.

**Published December 14.** Google Play recorded submission 5 as published at 3:44 PM. It covered the US English full description and Data safety answers. The production access application remained under review at the last check. Closed testing was still on 1.0.2. No new Android bundle was part of this submission.

## Nickname follow-up · local validation

Free typing and the generated default remain available. The shared client and
server filter now covers entry, rename, old saved names, direct joins and
tutorials. In the local regression, a player changed from Nova42 to lowercase
`life` via the phone menu and kept it after reload. Unsafe input produced
inline feedback. Rejected samples did not appear in peer state, the presence
log, session history or arrival alerts. No historical records were modified.

The build, type checks, unit suites, owner tests and 20 multiplayer scenarios
passed. Entry and menu tests across ten browser profiles had 80 passes and
60 platform-specific skips. Six additional private dashboard checks passed
with an isolated store. The narrow-layout regression covered widths down to
280px and landscape height down to 280px. These were emulated viewports.

| Local surface | Usability | Hierarchy | Accessibility | Consistency | Responsiveness | Feedback | Performance | Next verification |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Entry | 9 | 9 | 8 | 9 | 8 | 9 | 8 | Check TalkBack announcements, keyboard resize and first interaction on a slower Play-installed device. |
| Menu and desktop edits | 8 | 8 | 8 | 9 | 8 | 9 | 8 | Check discovery in focus view, touch reach with the keyboard open, large text, screen-reader feedback and live-match input latency. |

The filter covers common patterns and a limited English vocabulary. No new
compliance claim has been made in Play Console.

## Players & safety follow-up · local validation

The [December 14 implementation](GAME_DESIGN.md#players--safety) adds
in-game reports, separate blocking, an owner review queue and optional
PIN-locked Safe names. The prior findings describe the live build at audit
time. These hosted changes require a separate review of the disclosures for nickname reports.

The local build and type checks passed. All 20 multiplayer scenarios passed.
24 safety and owner tests passed on Chromium desktop, Firefox desktop and
emulated Android phone and tablet. Another 43 menu and entry tests passed
with 27 device-specific skips. Tests used an isolated owner store and fake
players. They covered stale and self reports, duplicates, limits, owner-only
actions, rename and reload, wrong and correct PINs, and what the second
client received. Storage tests covered reopening a saved restriction and
discarding expired records. No physical device or Play installation was used.

| Local surface | Usability | Hierarchy | Accessibility | Consistency | Responsiveness | Feedback | Performance | Next verification |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Safe names and PIN | 8 | 8 | 8 | 9 | 8 | 8 | 8 | Verify PIN entry and failed-attempt feedback with TalkBack, a real keyboard and a lower-end phone. |
| Player list and reporting | 8 | 8 | 8 | 9 | 8 | 8 | 8 | Verify a full human roster with large text, duplicate names, players leaving and a slow network. |
| Owner reports | 8 | 8 | 8 | 9 | 8 | 8 | 8 | Check focus after actions, a long queue and storage latency in staging. |

Before release, review the new data flows and the app's social-feature
classification. Safe names is opt-in. The device PIN is a family preference
lock and does not establish adulthood or parental consent. Incoming names
are masked for display, while the ordinary multiplayer state still reaches
the client. The local block cannot establish identity across accounts or
new sessions under a new nickname. Check whether these limits meet the
[Families](https://support.google.com/googleplay/android-developer/answer/9893335?hl=en)
and [user content](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en)
requirements before public rollout.
