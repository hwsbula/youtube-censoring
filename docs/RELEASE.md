# YouTube Censoring verification

Run `npm run release` from the checkout using Node.js 24 or 26 and npm 11 or later. This requires formatting, lint, type checks, automated tests, the built manifest and store-record checks, real Chromium with controlled responses and the DevTools MCP extension lifecycle. The test fixture plays a generated Flite SLT utterance in a video element. It compares Web Audio analyser peaks with filtering on and off. It also checks the playhead at multiple rates. The tests use the actual packaged permissions.

Inspect `artifacts/youtube-censoring-1.0.3.zip` with `unzip -l`. The root must contain the manifest, runtime bundles, popup, CSS and icons only. Verify the checksum from inside `artifacts/` with `sha256sum -c youtube-censoring-1.0.3.zip.sha256`.

## Live acceptance remains a separate gate

1. Run `npm run test:live -- VIDEO_ID` on a network where YouTube playback is available. The video must have an isolated precise match with enough dialogue on each side. The test checks that volume falls to zero and returns to the original level within 100 ms of the planned boundaries.
2. Load the same build in Chrome. On an English watch page, keep CC off, enable diagnostics, and check the provider, coverage, source segments and planned range. Replay with the filter on and off. Listen for the adjacent words on both sides. Repeat with CC on.
3. Check a web ASR track, a VISIONOS replacement for coarse captions and an uploaded track with ASR alignment. Confirm the intended language, measured timing share and alignment count. Verify a rejected provider or inadequate alignment shows limited protection. Confirm broad estimates are off by default.
4. Test an isolated word, a censor marker and adjacent profanities at 0.5×, 1× and 2×. Compare observed boundaries and actual audio. Pause, seek, change volume and resume around a boundary. Navigate while muted and during caption loading. Check an ad transition. The old schedule must have no effect on the next video or advertisement.
5. Record provider, match quality, scheduled times, observed times and listening outcome. Keep private URLs, visitor data and signed track URLs out of reports.

A packaged build alone does not establish live acceptance. Store submission is outside this workflow. See [the store record](../CHROMEWEBSTORE.md).
