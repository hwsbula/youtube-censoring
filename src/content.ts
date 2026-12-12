import { MAX_PAYLOAD, parseCaptionPayload } from './filter/captionPayload.ts';
import { wordTimingShare, WORD_TIMED_SHARE, withAutoTiming } from './filter/autoTiming.ts';
import {
  findMainVideo,
  isAdPlaying,
  MuteController,
  type Transition,
} from './filter/muteController.ts';
import { generateMuteSchedule, type MuteWindow } from './filter/muteLogic.ts';
import {
  methods,
  REQUEST,
  RESPONSE,
  watchId,
  type CaptionResult,
  type Payload,
  type Report,
  type Status,
} from './shared/protocol.ts';
import type { CaptionEvent } from './shared/types.ts';
import { readSettings, STORAGE_KEY, type Settings } from './shared/settings.ts';

let settings: Settings | undefined;
let currentId: string | null = null;
let token = '';
let captions: CaptionEvent[] = [];
let schedule: MuteWindow[] = [];
let transitions: Transition[] = [];
let waiting: number | undefined;
let video: HTMLVideoElement | null = null;
let status: Status = 'idle';
let badge: Status | undefined;
let details: Omit<Report, 'transitions' | 'status'> = empty();
function empty() {
  return { method: '', share: 0, count: 0, skipped: 0, estimated: 0, detections: [], windows: [] };
}

const controller = new MuteController(
  () =>
    settings?.enabled && currentId && currentId === watchId() && chrome.runtime.id ? schedule : [],
  (event) => {
    if (!settings?.diagnostics) return;
    transitions.push(event);
    if (transitions.length > 100) transitions.shift();
  },
);
function actualStatus() {
  if (video && isAdPlaying(video) && settings?.enabled && currentId) return 'ad';
  if (status === 'ready' && !video) return 'loading';
  return status;
}
function updateBadge() {
  const next = actualStatus();
  if (badge === next || !chrome.runtime.id) return;
  badge = next;
  void chrome.runtime.sendMessage(next).catch(() => {
    badge = undefined;
  });
}
function report(): Report {
  return { ...details, status: actualStatus(), transitions };
}
function plan() {
  if (!settings || !captions.length) return;
  const { windows, detections } = generateMuteSchedule(captions, settings);
  schedule = windows;
  const skipped = detections.filter((d) => !d.window).length;
  const estimated = detections.filter((d) => d.window && d.timing !== 'precise').length;
  const coarse = detections.some((d) => d.timing === 'coarse');
  status = details.share < WORD_TIMED_SHARE || skipped || coarse ? 'limited' : 'ready';
  details = {
    ...details,
    count: detections.length,
    skipped,
    estimated,
    detections: settings.diagnostics ? detections.slice(0, 200) : [],
    windows: settings.diagnostics ? windows.slice(0, 200) : [],
  };
  controller.check();
  updateBadge();
}

function validPayload(value: Payload | null): value is Payload {
  return (
    !!value &&
    methods.includes(value.method) &&
    typeof value.auto === 'boolean' &&
    typeof value.language === 'string' &&
    /^[\w-]{1,32}$/.test(value.language) &&
    typeof value.data === 'string' &&
    value.data.length <= MAX_PAYLOAD
  );
}
function describe(p: Payload) {
  return p.method + (p.auto ? ' ASR' : ' uploaded') + ' · ' + p.language;
}
function limited() {
  if (captions.length) return;
  status = 'limited';
  updateBadge();
}
window.addEventListener(RESPONSE, (event) => {
  const raw: unknown = (event as CustomEvent).detail;
  if (!token || !settings?.enabled || typeof raw !== 'string' || raw.length > MAX_PAYLOAD * 3)
    return;
  let result: CaptionResult;
  try {
    result = JSON.parse(raw);
  } catch {
    return;
  }
  if (
    !result ||
    result.request !== token ||
    result.videoId !== currentId ||
    currentId !== watchId()
  )
    return;
  window.clearTimeout(waiting);
  const { source, timing } = result;
  if (!validPayload(source)) return limited();
  const original = parseCaptionPayload(source.data);
  if (!original.length) return limited();
  const compatible =
    validPayload(timing) &&
    timing.auto &&
    timing.language.toLowerCase().split('-')[0] === source.language.toLowerCase().split('-')[0];
  const refined = withAutoTiming(
    original,
    source.auto,
    compatible ? parseCaptionPayload(timing.data) : [],
  );
  const share = wordTimingShare(refined.captions);
  // A later low-quality native response must not downgrade working timing.
  if (captions.length && share < details.share && share < WORD_TIMED_SHARE) return;
  captions = refined.captions;
  const method =
    describe(source) +
    (compatible && (refined.stats || captions !== original) ? ' → ' + describe(timing) : '');
  details = { ...empty(), method, share, ...(refined.stats ? { stats: refined.stats } : {}) };
  plan();
});

function reset() {
  window.clearTimeout(waiting);
  token = '';
  schedule = [];
  controller.check('reset');
  details = empty();
  captions = [];
  transitions = [];
  window.dispatchEvent(new CustomEvent(REQUEST, { detail: '' }));
}
function reload() {
  reset();
  currentId = watchId();
  status = !settings?.enabled ? 'off' : currentId ? 'loading' : 'idle';
  updateBadge();
  if (status !== 'loading') return;
  token = crypto.randomUUID();
  waiting = window.setTimeout(limited, 19_000);
  window.dispatchEvent(new CustomEvent(REQUEST, { detail: token }));
}

const playerObserver = new MutationObserver(() => {
  controller.check('player state');
  updateBadge();
});
let navigating = false;
let navigationStart = 0;
function refresh() {
  if (!chrome.runtime.id) {
    controller.setVideo(null);
    playerObserver.disconnect();
    window.clearInterval(watchdog);
    return;
  }
  if ((navigating && performance.now() - navigationStart < 4000) || !settings) return;
  navigating = false;
  const id = watchId();
  if (id !== currentId) reload();
  const next = id && settings.enabled ? findMainVideo(document) : null;
  if (next !== video) {
    playerObserver.disconnect();
    video = next;
    const player = video?.closest('#movie_player, .html5-video-player');
    if (player) playerObserver.observe(player, { attributes: true, attributeFilter: ['class'] });
    controller.setVideo(video);
    updateBadge();
  }
}
function suspend() {
  navigating = true;
  navigationStart = performance.now();
  reset();
  currentId = null;
  controller.setVideo(null);
  video = null;
  playerObserver.disconnect();
  status = 'idle';
  updateBadge();
}
function resume() {
  navigating = false;
  refresh();
}
window.addEventListener('yt-navigate-start', suspend);
for (const event of ['yt-navigate-finish', 'yt-page-data-updated', 'popstate', 'pageshow'])
  window.addEventListener(event, resume);
window.addEventListener('pagehide', suspend);
document.addEventListener('loadedmetadata', refresh, true);
// Detect a replaced player or navigation if YouTube changes its SPA events.
// Mute boundaries are scheduled by the playback controller alone.
const watchdog = window.setInterval(refresh, 500);
function apply(value: unknown) {
  const prior = settings;
  try {
    settings = readSettings(value);
  } catch {
    settings = undefined;
    reset();
    status = 'limited';
    updateBadge();
    return;
  }
  if (!settings.diagnostics) transitions = [];
  if (prior?.enabled !== settings.enabled || watchId() !== currentId) reload();
  else plan();
  refresh();
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEY]) apply(changes[STORAGE_KEY].newValue);
});
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html')) return;
  if (message === 'retry' && settings?.enabled) reload();
  if (message === 'report' || message === 'retry') reply(report());
});
async function start() {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    if (!settings) apply(stored[STORAGE_KEY]);
  } catch {
    status = 'limited';
    updateBadge();
  }
}
void start();
