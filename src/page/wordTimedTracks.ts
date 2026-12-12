// Adapted from ContentAngel 1.5.5, page/wordTimedTracks.ts.
// The web client may return ASR captions without offsets. The alternate
// player API is undocumented, so the caller measures the actual response.

export type CaptionTracks = ReadonlyArray<Record<string, unknown>>;

/** Caption tracks for a video; rejects when YouTube could not be asked. */
export type TracksFetch = (videoId: string, signal: AbortSignal) => Promise<CaptionTracks>;

const PLAYER_ENDPOINT = '/youtubei/v1/player?prettyPrint=false';
const CLIENT = { clientName: 'VISIONOS', clientVersion: '1.02' } as const;
/** YouTube's numeric id for the visionOS client. */
const CLIENT_ID = '101';

export function createWordTimedTracksFetch(
  pageFetch: typeof fetch,
  visitorData: () => string | undefined,
): TracksFetch {
  return async (videoId, signal) => {
    const visitor = visitorData();
    const response = await pageFetch(PLAYER_ENDPOINT, {
      method: 'POST',
      signal,
      // The request is made as another client, so the account's cookies stay out of it.
      credentials: 'omit',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'X-Youtube-Client-Name': CLIENT_ID,
        'X-Youtube-Client-Version': CLIENT.clientVersion,
        ...(visitor ? { 'X-Goog-Visitor-Id': visitor } : {}),
      },
      body: JSON.stringify({
        context: { client: { ...CLIENT, ...(visitor ? { visitorData: visitor } : {}) } },
        videoId,
      }),
    });
    if (!response.ok) {
      throw new Error(`player request failed with status ${response.status}`);
    }
    const data = (await response.json()) as {
      playabilityStatus?: { status?: unknown };
      videoDetails?: { videoId?: unknown };
      captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: unknown } };
    };
    // A refusal (such as the bot check) may pass, so it is an error, not "no tracks".
    const status = data?.playabilityStatus?.status;
    if (status !== 'OK' || data?.videoDetails?.videoId !== videoId) {
      throw new Error(`player request refused: ${String(status)}`);
    }
    const tracks = data.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!Array.isArray(tracks)) return [];
    return tracks.filter(
      (track): track is Record<string, unknown> => typeof track === 'object' && track !== null,
    );
  };
}

/** A caption track the player shows or would show. */
export interface WantedTrack {
  languageCode: string;
  /** YouTube's id for the track, such as ".en" or "a.en" (auto-generated). */
  vssId?: string;
}

/**
 * The listed track matching `wanted`: the same track, else an ASR track
 * in its language (matched on the base language, so "en" finds "en-GB"),
 * else an uploaded track. Never a track in another language.
 */
export function pickCaptionTrack(
  tracks: CaptionTracks,
  wanted: WantedTrack,
): Record<string, unknown> | undefined {
  const base = (code: unknown) => String(code).toLowerCase().split('-')[0];
  const loadable = tracks.filter((track) => typeof track.baseUrl === 'string');
  const inLanguage = loadable.filter(
    (track) => base(track.languageCode) === base(wanted.languageCode),
  );
  return (
    (wanted.vssId ? inLanguage.find((track) => track.vssId === wanted.vssId) : undefined) ??
    inLanguage.find((track) => track.kind === 'asr') ??
    inLanguage[0]
  );
}

/** The visitor ID YouTube's page config holds, if any. */
export function pageVisitorData(): string | undefined {
  const config = (window as unknown as { ytcfg?: { get?: (key: string) => unknown } }).ytcfg;
  const value = config?.get?.('VISITOR_DATA');
  return typeof value === 'string' && value ? value : undefined;
}

// Adapted from page/autoTiming.ts.
/**
 * Request parameters that select a track or its format; never copied to the
 * other track. `exp` asks for auto-generated lines without word times.
 */
const TRACK_PARAMS = new Set(['v', 'lang', 'tlang', 'kind', 'name', 'fmt', 'exp']);
/**
 * URL of the auto-generated track in the language of the track the player
 * loaded (the first match in `tracks`), or null when there is none or the
 * loaded track is a translation. YouTube only answers caption requests that
 * carry the player's session parameters (such as `pot`), so those are copied
 * from the player's own request.
 */
export function autoTrackUrl(
  sourceUrl: string,
  tracks: ReadonlyArray<Record<string, unknown>>,
): string | null {
  let source: URL;
  try {
    // A relative request URL belongs to the page's own host (www or m.youtube.com).
    source = new URL(sourceUrl, location.href);
  } catch {
    return null;
  }
  const lang = source.searchParams.get('lang');
  if (!lang || source.searchParams.has('tlang')) {
    return null;
  }

  const baseLanguage = (code: string) => code.toLowerCase().split('-')[0];
  const autoTracks = tracks.filter(
    (track) =>
      track.kind === 'asr' &&
      typeof track.baseUrl === 'string' &&
      typeof track.languageCode === 'string',
  );
  const track =
    autoTracks.find((candidate) => candidate.languageCode === lang) ??
    autoTracks.find(
      (candidate) => baseLanguage(candidate.languageCode as string) === baseLanguage(lang),
    );
  if (!track) return null;

  let url: URL;
  try {
    // Relative to the player's request so m.youtube.com stays same-origin.
    url = new URL(track.baseUrl as string, source);
  } catch {
    return null;
  }
  source.searchParams.forEach((value, key) => {
    if (!TRACK_PARAMS.has(key) && !url.searchParams.has(key)) {
      url.searchParams.set(key, value);
    }
  });
  url.searchParams.set('fmt', 'json3');
  return url.toString();
}
