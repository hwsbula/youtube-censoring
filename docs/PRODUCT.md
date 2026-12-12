# YouTube Censoring 1.0.3

Mute individual English profanity and YouTube censor markers on desktop YouTube watch pages, even when CC is off. Keep preferences local. Require only storage and two static scripts on www.youtube.com to handle native caption traffic, playback and in-site navigation.

Accept 80% word starts or better, or align uploaded captions to word-timed ASR at 60% comparable matches. Skip unanchored or multi-word estimates unless the user explicitly enables broad estimates. Show limited protection for missing or insufficient timing. Preserve the user's volume and release it on ads or navigation.

Acceptance requires a 10.470–10.900 s mute for the supplied example, automated timing and real media checks, release checks and live YouTube playback. Live verification pending.

The default vocabulary matches all 1,161 built-in entries from Crunchyroll Censoring. Each term is literal. Matches map back to the original caption text so phrases can use the word timings of all their segments. The YouTube censor marker remains supported. [Source vocabulary](https://github.com/hwsbula/crunchyroll-censoring/blob/56329b4d9e80d82629fe5f6317d134314c14fa5c/src/core/terms.ts)

## Verification record

**Live acceptance remains unverified.** The clean-profile live test failed to reach the YouTube watch page with `ERR_TUNNEL_CONNECTION_FAILED`. The network proxy returned HTTP 403. No live word-offset payload, VISIONOS service response or real YouTube audio was verified. See [the live checklist](RELEASE.md).

`npm run release` passed formatting, lint, strict types, 21 unit and tooling tests, eight Chromium scenarios, manifest and store-record validation, the DevTools MCP lifecycle and packaging. The test suite loads the production extension against controlled YouTube responses with synthetic speech. It exercises CC off, coarse ASR replacement, uploaded alignment, native fetch and XHR recovery, volume changes, seeking, advertisements, late responses, navigation, popup settings and reversible coarse mode. MCP triggered the native action. Popup interactions were scripted in an extension tab.

The supplied JSON3 example scheduled just “hell” at 10.470–10.900 s. Playback measurements from the 1.0.0 release run are in media seconds.

| Speed | Mute    | Restore |
| ----- | ------- | ------- |
| 0.5×  | 10.4764 | 10.9028 |
| 1×    | 10.4846 | 10.9144 |
| 2×    | 10.4767 | 10.9063 |

In a separate normal-speed audio test, the sampled peak during the middle of the target word fell from 0.431 to zero. With filtering enabled, peaks before and after were 0.317 and 0.373. The paired test uses the same synthetic clip with the filter on and off.

The 1.0.1 rename passed `npm run release`, including 21 unit and tooling tests, eight Chromium tests, and the DevTools MCP check. The build is in `dist/` and the installable archive is `artifacts/youtube-censoring-1.0.1.zip`.

The 1.0.2 vocabulary update passed `npm run release`, including 24 unit and tooling tests, eight Chromium scenarios, and the DevTools MCP check. The imported list was compared with the Crunchyroll settings at the referenced commit. The installable archive is `artifacts/youtube-censoring-1.0.2.zip`.

Version 1.0.3 passed `npm ci`, `npm run browser:install`, and `npm run release` on Node.js 26.13.1 and npm 11.20.0. The installable archive is `artifacts/youtube-censoring-1.0.3.zip`.
