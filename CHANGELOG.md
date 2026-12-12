# Changelog

## 1.0.3

- Enabled installation and release checks on Node.js 26 alongside Node.js 24.

## 1.0.2

- Imported all 1,161 default terms from Crunchyroll Censoring.
- Matched literal phrases and punctuation variants using the original YouTube caption offsets.

## 1.0.1

- Renamed the extension and installation ZIP to YouTube Censoring.
- Established Git version tags for testable builds.
- Kept preference storage compatible with existing unpacked installations.

## 1.0.0

- Added word-level muting, timed caption providers, manual caption alignment, and playback diagnostics.
- Set a 150 ms pre-mute buffer, a 0 ms post-mute buffer, and a bounded estimate for unknown word ends. Broad estimates require opt-in.
- Verified the filter with synthetic speech in Chromium. Live YouTube playback verification is pending.
