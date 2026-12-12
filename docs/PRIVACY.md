# YouTube Censoring privacy

YouTube Censoring runs on top-level www.youtube.com pages to follow navigation to watch pages. It reads the current video ID, player and caption metadata, timedtext responses and playback state. It controls the video element’s volume. No microphone, tab recording, history API, account credentials or external transcription service are used.

Direct requests go to YouTube for the current video’s captions. The alternate player request includes the video ID and YouTube’s visitor data when available. Caption URLs may include YouTube session parameters. Extension-initiated requests omit browser credentials. YouTube’s own requests retain their normal behaviour. No extension analytics or third-party server receives captions, viewing data or settings.

The extension saves only filter preferences in Chrome local storage under `wordhush.v1`. These remain until changed or the extension is removed. Removing the extension deletes its local preferences. The content script reads this key and observes changes to apply settings immediately.

Captions and the mute schedule are processed in tab memory. The native interceptor can cache one response even when visible CC is off. Turning diagnostics on exposes potentially explicit matches in the popup and keeps up to 100 recent playback changes per tab. Turning diagnostics off clears those events. Changing videos discards the active schedule. Closing the tab releases the in-memory data. There is no persistent transcript, playback log or exported history.
