import type { Report } from './shared/protocol.ts';
import { DEFAULTS, readSettings, STORAGE_KEY, type Settings } from './shared/settings.ts';

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
const fields = Object.keys(DEFAULTS) as (keyof Settings)[];
const titles = {
  ready: 'Word filtering active',
  limited: 'Limited protection',
  loading: 'Finding word timings…',
  off: 'Filtering off',
  idle: 'Waiting for a video',
  ad: 'Paused for an ad',
};
const seconds = (n: number) => n.toFixed(3);
function render(report: Report | undefined) {
  const state = el<HTMLInputElement>('enabled').checked ? (report?.status ?? 'idle') : 'off';
  el('card').dataset.status = state;
  el('status').textContent = titles[state];
  el('retry').hidden = state !== 'limited' || !report;
  const measured = !!report?.method && (state === 'ready' || state === 'limited');
  el('metrics').hidden = !measured;
  const summary = {
    idle: 'Open a YouTube watch page. Reload any tab opened before installation.',
    off: 'Video volume is left unchanged.',
    ad: 'Filtering resumes when the video returns.',
    loading: 'Playback is unprotected until captions are ready.',
    limited: 'No usable caption timing. Audio is unfiltered.',
    ready: '',
  };
  if (measured && report) {
    el<HTMLProgressElement>('coverage').value = report.share;
    el('percent').textContent = (report.share * 100).toFixed(1).replace(/\.0$/, '') + '%';
    const info = [
      report.count + ' detected',
      report.skipped + ' skipped',
      report.estimated + ' estimated',
    ];
    summary.ready = info.join(' · ');
    summary.limited =
      summary.ready +
      (el<HTMLInputElement>('coarse').checked
        ? ' · Broad estimates on.'
        : ' · Only words with individual starts are eligible.');
  }
  el('summary').textContent = summary[state];
  const diagnostic = el<HTMLInputElement>('diagnostics').checked && measured;
  el('log').hidden = !diagnostic;
  if (!report || !diagnostic) return;
  const stats = report.stats;
  el('source').textContent =
    report.method +
    (stats
      ? ' · ' +
        stats.matched +
        '/' +
        stats.words +
        ' aligned candidates · shift ' +
        seconds(stats.offset) +
        ' s'
      : '');
  const events = report.transitions
    .slice()
    .reverse()
    .map((e) => seconds(e.time) + ' s  ' + e.action + ' (' + e.reason + ')');
  el('events').textContent = events.join('\n') || 'Waiting for a mute or restore…';
  const lines = report.detections.map((d) => {
    const raw = d.segments
      .map(
        (s) =>
          seconds(s.absoluteStart) +
          ' s  +' +
          (s.unknownDuration ? '?' : seconds(s.duration)) +
          ' s  ' +
          JSON.stringify(s.text),
      )
      .join('\n');
    const range = d.window
      ? seconds(d.window.start) + '–' + seconds(d.window.end) + ' s'
      : 'skipped';
    return (
      d.word + ' [' + d.from + ', ' + d.to + ') · ' + d.timing + '\n' + raw + '\nMute ' + range
    );
  });
  if (report.windows.length < report.count - report.skipped) {
    lines.unshift(
      'Merged mute schedule\n' +
        report.windows.map((w) => seconds(w.start) + '–' + seconds(w.end) + ' s').join('\n'),
    );
  }
  if (report.count > report.detections.length)
    lines.push('Showing the first ' + report.detections.length + ' detections.');
  el('detections').textContent = lines.join('\n\n') || 'No matching words.';
}

let tabId: number | undefined;
async function refresh(retry = false) {
  let report: Report | undefined;
  if (tabId !== undefined)
    try {
      report = await chrome.tabs.sendMessage(tabId, retry ? 'retry' : 'report', { frameId: 0 });
    } catch {
      /* No YouTube receiver on this page. */
    }
  render(report);
}
function display(values: Settings) {
  for (const key of fields) {
    const input = el<HTMLInputElement>(key);
    if (input.type === 'checkbox') input.checked = !!values[key];
    else input.value = String(values[key]);
    input.disabled = false;
  }
  el<HTMLButtonElement>('reset').disabled = false;
}
async function save(patch: Partial<Settings>) {
  try {
    const next = await navigator.locks.request(STORAGE_KEY, async () => {
      const previous = readSettings((await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY]);
      const values = readSettings({ ...previous, ...patch });
      await chrome.storage.local.set({ [STORAGE_KEY]: values });
      return values;
    });
    el('error').textContent = '';
    display(next);
    await refresh();
  } catch {
    el('error').textContent =
      'Could not save these settings. Reopen YouTube Censoring to check them.';
  }
}
async function init() {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    display(readSettings(stored[STORAGE_KEY]));
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    tabId = tab?.id;
    for (const key of fields) {
      const input = el<HTMLInputElement>(key);
      input.addEventListener('change', () => {
        if (!input.reportValidity()) return;
        void save({ [key]: input.type === 'checkbox' ? input.checked : input.valueAsNumber });
      });
    }
    el('reset').onclick = () =>
      void save({ preMs: DEFAULTS.preMs, postMs: DEFAULTS.postMs, unknownMs: DEFAULTS.unknownMs });
    el('retry').onclick = () => void refresh(true);
    await refresh();
    window.setInterval(() => void refresh(), 500);
  } catch {
    el('error').textContent = 'Unable to load preferences. Existing settings have been kept.';
    el('status').textContent = 'Settings unavailable';
  }
}
void init();
