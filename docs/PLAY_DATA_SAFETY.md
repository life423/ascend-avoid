# Play data declaration for the owner-alert update

On December 1, Play Console's existing Ascend Avoid declaration still answered
**No** to collection of required data types. It was last edited November 21.
That answer predates the retained player monitor and must be corrected before
publishing the native-alert update. No form changes have been submitted at this
checkpoint.

This draft maps the actual implementation to Google's
[data definitions](https://support.google.com/googleplay/android-developer/answer/10787469)
and [Firebase Android disclosure](https://firebase.google.com/docs/android/play-data-disclosure#cloud-messaging).
Recheck the final console preview against the released code and privacy page.

| Data type | Actual use | Collection and retention | Purpose |
| --- | --- | --- | --- |
| Personal info: Name | Entered or generated nickname; Google's definition includes nicknames | Sent for online play and retained with session history/logs; not ephemeral | App functionality; Analytics for private activity monitoring |
| App activity: App interactions | Play, rename, arrival, departure and session duration | Required for online play; up to 30 days of monitor history; not ephemeral | App functionality; Analytics |
| App activity: Other actions | Multiplayer movement, combat inputs, position and score | Required for online gameplay; live room state is in memory and removed with the room/player. Confirm any separately retained diagnostic action data before marking this type ephemeral | App functionality |
| Device or other IDs | Connection/session identifiers; an explicitly enrolled owner's FCM installation/token and native device ID | Session IDs are retained with history. Native FCM is owner-only and optional, but session identifiers are required for online play, so do not describe the entire type as optional or ephemeral | App functionality; Analytics for session counting |

Native FCM initializes only after authenticated owner enrollment. Ordinary
players do not register for FCM or receive a permission prompt. No Analytics,
Crashlytics or Performance SDK is included, and notification analytics/BigQuery
export is not enabled. Private session measurement still meets Google's
Analytics purpose; absence of an analytics SDK does not erase that use.

Traffic is encrypted through HTTPS/WSS. Azure and Firebase act as service
providers; the expected user-initiated multiplayer display also needs to be
evaluated under Google's sharing exceptions. Do not report sale, advertising,
location inference, contacts, photos/audio or consumer account creation that the
implementation does not perform. Nicknames and room presence shown to other
players remain disclosed in the privacy page.

The existing privacy contact handles identifiable deletion requests, and native
enrollment can be revoked. The app does not create consumer accounts. Review
the console's deletion questions using those actual capabilities rather than
claiming an in-app account-deletion flow.

The published privacy URL remains
`https://ascendavoid.com/privacy-policy.html`. The candidate page describes
retained session history, owner-only Firebase processing, revocation and the
separate game-only cookie. This draft is preparation, not evidence that the
Play declaration has been updated or accepted.
