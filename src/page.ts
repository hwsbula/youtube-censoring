import { installCaptionInterceptor } from './page/interceptor.ts';
import {
  captionUrl,
  loadCaptions,
  playerTracks,
  sample,
  type Providers,
  type Sample,
} from './page/captionLoader.ts';
import { createWordTimedTracksFetch, pageVisitorData } from './page/wordTimedTracks.ts';
import { REQUEST, RESPONSE, watchId, type CaptionResult, type Payload } from './shared/protocol.ts';

// Capture the untouched fetch so direct requests never re-enter the interceptor.
const pageFetch = window.fetch.bind(window);
const providers: Providers = {
  player: playerTracks,
  list: createWordTimedTracksFetch(pageFetch, pageVisitorData),
  async fetchTrack(url, signal) {
    const response = await pageFetch(url, { signal, credentials: 'omit', redirect: 'error' });
    return response.ok ? response.text() : '';
  },
};
let active: AbortController | undefined;
let request = '';
let cached: { id: string; sample: Sample } | undefined;
function payload(value: Sample | null): Payload | null {
  if (!value) return null;
  const { method, auto, language, data } = value;
  return { method, auto, language, data };
}
async function load(id: string) {
  active?.abort();
  const controller = (active = new AbortController());
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(18000)]);
  const result: CaptionResult = { videoId: id, request, source: null, timing: null };
  try {
    const { source, timing } = await loadCaptions(
      id,
      cached?.id === id ? cached.sample : null,
      providers,
      signal,
    );
    result.source = payload(source);
    result.timing = payload(timing);
  } catch {
    /* Send a limited result on timeout. Navigation cancels delivery. */
  }
  if (!controller.signal.aborted && watchId() === id)
    window.dispatchEvent(new CustomEvent(RESPONSE, { detail: JSON.stringify(result) }));
}
installCaptionInterceptor(window, (raw, data, method) => {
  const id = watchId();
  if (!id) return;
  const url = captionUrl(raw, id);
  if (!url || (cached?.sample.data === data && cached.id === id)) return;
  const item = sample(url, data, method);
  if (!item) return;
  cached = { id, sample: item };
  if (request) void load(id);
});
window.addEventListener(REQUEST, (event) => {
  const token: unknown = (event as CustomEvent).detail;
  if (typeof token !== 'string' || token.length > 64) return;
  active?.abort();
  request = token;
  const id = watchId();
  if (!id || cached?.id !== id) cached = undefined;
  if (id && request) void load(id);
});
