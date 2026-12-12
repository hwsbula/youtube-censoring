// Adapted from ContentAngel 1.5.5, page/captionLoader.ts and page/autoTiming.ts.
import { parseCaptionPayload } from '../filter/captionPayload.ts';
import { wordTimingShare, WORD_TIMED_SHARE } from '../filter/autoTiming.ts';
import type { Payload } from '../shared/protocol.ts';
import {
  autoTrackUrl,
  pickCaptionTrack,
  type CaptionTracks,
  type TracksFetch,
} from './wordTimedTracks.ts';

interface PlayerResponse {
  videoDetails?: { videoId?: string };
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: CaptionTracks;
      audioTracks?: Array<{ defaultCaptionTrackIndex?: number }>;
    };
  };
}
interface Player {
  getPlayerResponse?: () => PlayerResponse;
  getOption?: (
    module: string,
    option: string,
  ) => { vss_id?: string; translationLanguage?: unknown } | undefined;
}
type Track = Record<string, unknown>;
interface Selection {
  tracks: CaptionTracks;
  selected: Track | undefined;
}
export function playerTracks(videoId: string): Selection | undefined {
  const player =
    document.querySelector<Element & { getPlayer?: () => Player }>('ytd-player')?.getPlayer?.() ??
    document.querySelector<Element & Player>('#movie_player');
  const response = [
    player?.getPlayerResponse?.(),
    (window as Window & { ytInitialPlayerResponse?: PlayerResponse }).ytInitialPlayerResponse,
  ].find(
    (r) =>
      r?.videoDetails?.videoId === videoId &&
      r.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length,
  );
  const renderer = response?.captions?.playerCaptionsTracklistRenderer;
  if (!renderer || !Array.isArray(renderer.captionTracks)) return;
  const tracks = renderer.captionTracks.filter(
    (t) => t && typeof t.baseUrl === 'string' && typeof t.languageCode === 'string',
  );
  let shown;
  try {
    shown = player?.getOption?.('captions', 'track');
  } catch {
    /* CC may be off. */
  }
  const index = renderer.audioTracks?.[0]?.defaultCaptionTrackIndex;
  const selected =
    (shown?.vss_id && !shown.translationLanguage
      ? tracks.find((t) => t.vssId === shown.vss_id)
      : undefined) ??
    (typeof index === 'number' ? tracks[index] : undefined) ??
    tracks.find((t) => t.kind === 'asr') ??
    tracks[0];
  return { tracks, selected };
}

export interface Providers {
  player: (id: string) => Selection | undefined;
  list: TracksFetch;
  fetchTrack: (url: string, signal: AbortSignal) => Promise<string>;
}
export function captionUrl(value: unknown, videoId: string): URL | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value, location.href);
    if (
      url.origin !== location.origin ||
      url.pathname !== '/api/timedtext' ||
      url.searchParams.get('v') !== videoId ||
      url.searchParams.has('tlang') ||
      url.username ||
      url.password
    )
      return null;
    url.searchParams.set('fmt', 'json3');
    return url;
  } catch {
    return null;
  }
}

export interface Sample extends Payload {
  url: string;
  share: number;
}
export function sample(
  url: URL,
  data: string,
  method: Payload['method'],
  auto = url.searchParams.get('kind') === 'asr',
): Sample | null {
  const language = url.searchParams.get('lang');
  if (!language) return null;
  const captions = parseCaptionPayload(data);
  return captions.length
    ? {
        url: url.href,
        language,
        data,
        method,
        auto: auto || url.searchParams.get('kind') === 'asr',
        share: wordTimingShare(captions),
      }
    : null;
}
function waitForPlayer(
  videoId: string,
  provider: Providers['player'],
  signal: AbortSignal,
): Promise<Selection> {
  return new Promise((resolve, reject) => {
    const until = Date.now() + 3000;
    let timer: number;
    const cancel = () => {
      window.clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener('abort', cancel, { once: true });
    function check() {
      let selected;
      try {
        selected = provider(videoId);
      } catch {
        /* Player is still being initialized. */
      }
      if (selected || Date.now() >= until) {
        signal.removeEventListener('abort', cancel);
        resolve(selected ?? { tracks: [], selected: undefined });
      } else timer = window.setTimeout(check, 150);
    }
    check();
  });
}

export async function loadCaptions(
  videoId: string,
  native: Sample | null,
  providers: Providers,
  signal: AbortSignal,
) {
  let source = native;
  let timing: Sample | null = null;
  if (source && source.share >= WORD_TIMED_SHARE) return { source, timing };
  signal.throwIfAborted();
  const { tracks, selected } = await waitForPlayer(videoId, providers.player, signal);
  const tried = new Set<string>(native ? [native.url] : []);
  async function read(raw: unknown, method: Payload['method'], asr: boolean) {
    const url = captionUrl(raw, videoId);
    if (!url || tried.has(url.href)) return null;
    tried.add(url.href);
    try {
      const data = await providers.fetchTrack(
        url.href,
        AbortSignal.any([signal, AbortSignal.timeout(4000)]),
      );
      signal.throwIfAborted();
      return sample(url, data, method, asr);
    } catch {
      signal.throwIfAborted();
      return null;
    }
  }
  if (!source && selected) source = await read(selected.baseUrl, 'Web', selected.kind === 'asr');
  if (source && source.share >= WORD_TIMED_SHARE) return { source, timing };
  let alternate: CaptionTracks = [];
  try {
    alternate = await providers.list(videoId, AbortSignal.any([signal, AbortSignal.timeout(5000)]));
  } catch {
    signal.throwIfAborted();
  }
  const wanted =
    typeof selected?.languageCode === 'string'
      ? {
          languageCode: selected.languageCode,
          ...(typeof selected.vssId === 'string' ? { vssId: selected.vssId } : {}),
        }
      : null;
  if (!source) {
    const pick = wanted
      ? pickCaptionTrack(alternate, wanted)
      : (alternate.find((t) => t.kind === 'asr') ?? alternate[0]);
    if (pick) source = await read(pick.baseUrl, 'VISIONOS', pick.kind === 'asr');
  }
  if (source && source.share >= WORD_TIMED_SHARE) return { source, timing };
  const reference = source?.url ?? captionUrl(selected?.baseUrl, videoId)?.href;
  if (!reference) return { source, timing };
  // Keep the two ASR routes independent. A refused or coarse VISIONOS result
  // still allows an uploaded caption to be aligned against the web ASR.
  for (const [method, list] of [
    ['VISIONOS', alternate],
    ['Web', tracks],
  ] as const) {
    // More than one regional ASR variant can be listed. Try the exact
    // language first and only accept a track whose words actually have offsets.
    const language = new URL(reference).searchParams.get('lang');
    const urls = new Set(
      list.map((track) => autoTrackUrl(reference, [track])).filter((url) => url !== null),
    );
    const priority = (url: string) => Number(new URL(url).searchParams.get('lang') === language);
    for (const url of [...urls].sort((a, b) => priority(b) - priority(a)).slice(0, 3)) {
      const candidate = await read(url, method, true);
      if (!candidate) continue;
      if (!source) source = candidate;
      else if (candidate.share >= WORD_TIMED_SHARE) timing = candidate;
      if (timing || source.share >= WORD_TIMED_SHARE) return { source, timing };
    }
  }
  return { source, timing };
}
