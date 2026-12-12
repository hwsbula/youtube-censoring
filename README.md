# YouTube Censoring

YouTube Censoring is a Chrome 120+ extension for desktop YouTube watch pages. It mutes individual English profanities and YouTube’s bracketed censor markers using caption timing. It leaves the visible CC setting alone.

**Live verification is pending.** The controlled browser suite uses a real media clock and synthetic speech with fixture caption responses. It cannot establish that YouTube currently returns word offsets or that those offsets match speech on a particular video.

## Install locally

For a GitHub build, open the successful run for the commit you want to test and download the **extension-package** artifact. It contains the versioned extension ZIP. [GitHub Actions](https://github.com/hwsbula/youtube-censoring/actions)

1. Extract `artifacts/youtube-censoring-1.0.3.zip` into a permanent folder. If you have the checkout, you can use `dist/` directly.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and choose the folder containing `manifest.json`.
3. Reload open YouTube tabs. Pin YouTube Censoring and open a video at `https://www.youtube.com/watch`. Filtering starts automatically once timing is ready.

## Check protection

The badge shows **…** while loading, **ON** when word timing is available, **!** for limited protection and **Ad** during a recognized advertisement. Open the popup for the percentage of words with individual starts and counts of detected, skipped and estimated matches. **Retry** starts a fresh caption request. Speech played during loading may be missed.

**Diagnostics** shows the caption provider, language, alignment statistics when available, matched text and character indices, segment starts and durations, proposed windows and actual mute and restore positions. It can display explicit language. Enable it before replaying the section of interest. Times are seconds on the media clock. Each range includes its start and excludes its end. The popup shows up to 200 detections and 100 recent playback changes.

| Control         | Default  | Effect                                                                                         |
| --------------- | -------- | ---------------------------------------------------------------------------------------------- |
| Before          | 150 ms   | Start muting this much earlier.                                                                |
| After           | 0 ms     | Extend the end independently.                                                                  |
| Unknown end     | 1,500 ms | Cap a single word with a known start and uncertain end, within available caption bounds.       |
| Broad estimates | Off      | Opt into wider windows for untimed text. These can silence nearby speech or much of a caption. |
| Diagnostics     | Off      | Display match details and record playback changes in memory.                                   |

**Reset timing** restores all three numeric defaults. Settings persist in this Chrome profile. To carry over your previous settings, replace the files in the same unpacked extension directory and click **Reload** on its existing card. Switching the filter off releases the player's volume.

The built-in list contains all 1,161 Crunchyroll Censoring defaults, including mild insults, clinical terms, regional variants, and phrases. Matching requires word boundaries where applicable, so “hell” does not match “hello”. Whole terms with a harmless meaning can still match. [Default vocabulary](src/filter/defaultTerms.ts)

The censor marker is always checked. Missing or inaccurate captions, dubbed or translated content, other languages, browser throttling and ads can affect coverage. No audio transcription runs locally. Shorts, embedded players and live caption streams are outside this build’s verified scope.

## Build and verify

Use Node.js 24 or 26 with npm 11 or later. The `.nvmrc` file selects Node.js 24 by default. The installed Chrome extension does not require Node.js.

```sh
npm ci
npm run browser:install
npm run release
```

The release command checks formatting, lint, strict types, unit tests, browser tests, the installed extension via DevTools MCP and the production manifest before packaging. Run it in an environment supporting Chrome’s sandbox. Use `npm run build` for a local build. After rebuilding, click **Reload** on the extension and refresh the watch page.

The separate command `npm run test:live -- VIDEO_ID` accepts an 11-character public YouTube video ID. Run it with a video containing a clearly isolated captioned profanity. It uses a temporary Chrome profile, unmutes the test player, checks a precise scheduled window and samples actual playback volume without mocking network responses. It fails if the page, captions or a suitable match are unavailable. A successful measurement still needs a listening check against the actual speech. Follow the [verification checklist](docs/RELEASE.md).

See [architecture and source reuse](docs/ARCHITECTURE.md), [privacy](docs/PRIVACY.md) and [verification status](docs/PRODUCT.md).
