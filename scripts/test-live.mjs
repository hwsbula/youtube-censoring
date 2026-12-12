/* global chrome */
// No route overrides. Exercise the installed extension on a public YouTube watch page.
import assert from 'node:assert/strict';
import path from 'node:path';
import { browserEnvironment, projectRoot } from './browser-environment.mjs';
import { DEFAULTS, STORAGE_KEY } from '../src/shared/settings.ts';
process.env.PLAYWRIGHT_BROWSERS_PATH = browserEnvironment().PLAYWRIGHT_BROWSERS_PATH;
const { chromium } = await import('playwright');
const videoId = process.argv[2] ?? 'XbGs_qK2PQA';
assert.match(videoId, /^[\w-]{11}$/);
const extension = path.join(projectRoot, 'dist');
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  chromiumSandbox: true,
  headless: true,
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate(({ key, value }) => chrome.storage.local.set({ [key]: value }), {
    key: STORAGE_KEY,
    value: { ...DEFAULTS, diagnostics: true },
  });
  const popup = await context.newPage();
  await popup.goto('chrome-extension://' + new URL(worker.url()).host + '/popup.html');
  const watch = await context.newPage();
  await watch.bringToFront();
  await watch.goto('https://www.youtube.com/watch?v=' + videoId, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  const video = watch.locator('#movie_player video.html5-main-video').first();
  await video.waitFor({ timeout: 15000 });
  const report = () =>
    popup.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return chrome.tabs.sendMessage(tab.id, 'report');
    });
  const stop = Date.now() + 60000;
  let info;
  do {
    await new Promise((resolve) => setTimeout(resolve, 300));
    info = await report();
  } while (['ad', 'loading', 'idle'].includes(info?.status) && Date.now() < stop);
  console.log('Live track', info?.method, 'word share', info?.share, 'status', info?.status);
  assert.equal(info?.status, 'ready', 'No reliable word timing on this watch page');
  const window = info.windows.find(
    (w, i) =>
      w.start > 2 &&
      w.end - w.start < 1 &&
      w.start - (info.windows[i - 1]?.end ?? 0) > 1 &&
      (info.windows[i + 1]?.start ?? Infinity) - w.end > 1 &&
      info.detections.some(
        (d) => d.timing === 'precise' && d.window?.start === w.start && d.window.end === w.end,
      ),
  );
  assert.ok(window, 'Need an isolated, precisely timed match on this video');
  const samples = await video.evaluate(
    async (v, range) => {
      v.pause();
      v.currentTime = range.start - 0.75;
      v.playbackRate = 1;
      v.muted = false;
      v.volume = 0.55;
      const samples = [];
      const start = performance.now();
      await v.play();
      while (v.currentTime < range.end + 0.45 && performance.now() - start < 10000) {
        if (v.closest('.ad-showing,.ad-interrupting'))
          throw new Error('Ad interrupted the measurement');
        samples.push({ t: v.currentTime, volume: v.volume, muted: v.muted });
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      v.pause();
      return samples;
    },
    window,
    { timeout: 20000 },
  );
  const first = samples.find((s) => s.volume === 0);
  const restored = samples.find((s) => s.t > first?.t && s.volume > 0);
  assert.ok(
    first && restored && samples[0].volume > 0 && samples.every((s) => !s.muted),
    'Expected audible volume before and after the word and zero inside',
  );
  assert.ok(Math.abs(first.t - window.start) < 0.1 && Math.abs(restored.t - window.end) < 0.1);
  assert.equal(restored.volume, samples[0].volume);
  console.log(
    'Scheduled',
    window,
    'observed',
    { mute: first.t, restore: restored.t },
    'diagnostics',
    (await report()).transitions.slice(-2),
  );
} finally {
  await context.close();
}
