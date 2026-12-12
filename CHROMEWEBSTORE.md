# YouTube Censoring store record

**Extension Name:** YouTube Censoring

**Short Description:** Mute individual profanities on YouTube using caption word timings. Check coverage and adjust audio buffers.

**Version:** 1.0.2

**Minimum Chrome Version:** 120

## Single purpose

Mute selected spoken English profanities and YouTube censor tokens during playback. The popup shows timing coverage, independently adjustable buffers and optional in-memory diagnostics. Broad estimates are optional and can silence surrounding dialogue. Missing or incorrect captions can leave speech unfiltered.

## Permissions Justification

| Permission | Type        | Justification                                                            |
| ---------- | ----------- | ------------------------------------------------------------------------ |
| storage    | permissions | Save the filter switches and timing preferences in this browser profile. |

Two top-frame content scripts on `https://www.youtube.com/*` observe native timedtext and manage watch-page playback, including in-site navigation. No additional host permissions. No remote executable code.

## Data and publication

The video ID, player visitor data and caption requests go only to YouTube. Captions and optional diagnostics remain in tab memory. No analytics, accounts, sale or third-party data sharing. See [privacy](docs/PRIVACY.md) for retention and limits.

Developer build. Live YouTube verification, publisher identity, account details, support contact, public privacy URL, final disclosures and listing screenshots are pending. Packaged action and listing icons are in `public/icons`. No submission or review has taken place.
