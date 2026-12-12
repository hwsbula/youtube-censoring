import { test, expect, chromium } from '@playwright/test';
import type { Page, BrowserContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { example } from '../example.ts';
import type { Report } from '../../src/shared/protocol.ts';
import { DEFAULTS, STORAGE_KEY } from '../../src/shared/settings.ts';

// A real, seekable PCM stream in a video element. No fake timers or overrides
// of play(), currentTime, playbackRate or volume.
function media() {
  const frames = 16 * 8000;
  const bytes = Buffer.alloc(44 + frames * 2);
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(16000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(frames * 2, 40);
  // Synthetic six-word speech (Flite SLT, 8 kHz mono s16le) aligned to the
  // supplied JSON3 offsets. The same audio is used for both control and filter.
  readFileSync('tests/fixtures/question.pcm').copy(bytes, 44 + 10 * 16000);
  return bytes;
}
const sound = media();
const origin = 'https://www.youtube.com';
let context: BrowserContext;
let page: Page;
let popup: Page;
let errors: string[];
let requests: string[];
let id: number;
let prefs: string;
test.beforeEach(async () => {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  context = await chromium.launchPersistentContext('', {
    ...(executablePath ? { executablePath } : { channel: 'chromium' }),
    chromiumSandbox: true,
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging'],
  });
  // Install into the temporary profile through the DevTools pipe. Regular
  // Chrome builds no longer support the --load-extension launch flag.
  const browser = context.browser();
  if (!browser) throw new Error('The test profile has no browser-level DevTools session.');
  const devtools = await browser.newBrowserCDPSession();
  const { id: extensionId } = await devtools.send('Extensions.loadUnpacked', {
    path: resolve('dist'),
  });
  await devtools.detach();
  const extensionUrl = `chrome-extension://${extensionId}/`;
  const isExtensionWorker = (worker: { url(): string }) => worker.url().startsWith(extensionUrl);
  const worker =
    context.serviceWorkers().find(isExtensionWorker) ??
    (await context.waitForEvent('serviceworker', {
      predicate: isExtensionWorker,
      timeout: 10_000,
    }));
  prefs = extensionUrl + 'popup.html';
  await worker.evaluate(({ key, value }) => chrome.storage.local.set({ [key]: value }), {
    key: STORAGE_KEY,
    value: { ...DEFAULTS, diagnostics: true },
  });
  errors = [];
  requests = [];
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', async (route) => {
    const r = route.request();
    const url = new URL(r.url());
    if (url.origin !== origin) return route.abort();

    const videoId = url.searchParams.get('v') ?? '';
    const track = (video: string, auto: boolean, alt = false, language = 'en') => ({
      languageCode: language,
      vssId: (auto ? 'a.' : '.') + language,
      kind: auto ? 'asr' : 'standard',
      baseUrl:
        origin +
        '/api/timedtext?v=' +
        video +
        '&lang=' +
        language +
        (auto ? '&kind=asr' : '') +
        (alt ? '&alt=1' : '&exp=web'),
    });
    if (url.pathname === '/watch') {
      const manual = videoId === 'manual';
      const renderer = { captionTracks: [track(videoId, !manual)] };
      const player = {
        videoDetails: { videoId },
        captions: { playerCaptionsTracklistRenderer: renderer },
      };
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html>
 <video id="preview"></video><div id="movie_player" class="html5-video-player"><video class="html5-main-video" preload="auto" src="data:audio/wav;base64,${sound.toString('base64')}" ></video></div>
 <script>
 window.ytcfg={get:key=>key==='VISITOR_DATA'?'test-visitor':undefined};
 const player=document.querySelector('#movie_player');
 const video=player.querySelector('video');
 video.volume=.64;
 window.data=${JSON.stringify(player)};
 player.getPlayerResponse=()=>window.data;
 </script>`,
      });
    }
    if (url.pathname === '/youtubei/v1/player') {
      const body = r.postDataJSON();
      requests.push('VISIONOS ' + body.videoId);
      if (
        body.context.client.clientName !== 'VISIONOS' ||
        body.context.client.clientVersion !== '1.02' ||
        body.context.client.visitorData !== 'test-visitor' ||
        r.headers()['x-youtube-client-name'] !== '101' ||
        r.headers()['x-youtube-client-version'] !== '1.02' ||
        r.headers()['x-goog-visitor-id'] !== 'test-visitor' ||
        url.search !== '?prettyPrint=false'
      )
        errors.push('Bad VISIONOS request');
      if (!['manual', 'asr'].includes(body.videoId)) return route.fulfill({ status: 403 });
      return route.fulfill({
        json: {
          playabilityStatus: { status: 'OK' },
          videoDetails: { videoId: body.videoId },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                track(body.videoId, true, true, 'de'),
                track(body.videoId, true, true),
              ],
            },
          },
        },
      });
    }
    if (url.pathname === '/api/timedtext') {
      requests.push(url.search);
      if (url.searchParams.get('lang') !== 'en' || url.searchParams.get('fmt') !== 'json3')
        errors.push('Wrong track');
      if (videoId === 'slow' && !url.searchParams.has('native'))
        await new Promise((resolve) => setTimeout(resolve, 600));
      const timed =
        videoId === 'timed' ||
        videoId === 'slow' ||
        url.searchParams.has('alt') ||
        url.searchParams.has('native');
      const text =
        videoId === 'manual' ? 'What the HELL are you doing?' : 'What the hell are you doing?';
      const line = { ...example, segs: [{ utf8: text }] };
      const clean = { ...example, segs: [{ utf8: 'Welcome' }] };
      return route.fulfill({
        json: { events: [videoId === 'clean' ? clean : timed ? example : line] },
      });
    }
    return route.fulfill({ status: 204 });
  });
  popup = await context.newPage();
  popup.on('pageerror', (e) => errors.push(e.message));
});
test.afterEach(async () => {
  await context?.close();
  expect(errors).toEqual([]);
});
async function open(videoId: string) {
  await page.bringToFront();
  await page.goto(origin + '/watch?v=' + videoId);
  await page.waitForFunction(
    () =>
      document.querySelector('div video')!.getAttribute('src') &&
      (document.querySelector('div video') as HTMLVideoElement).readyState >= 3,
  );
  await popup.goto(prefs);
  expect(await page.locator('div video').evaluate((v: HTMLVideoElement) => v.seekable.end(0))).toBe(
    16,
  );
  id = await popup.evaluate(
    async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]!.id!,
  );
}
async function report(): Promise<Report> {
  return popup.evaluate(async (id) => chrome.tabs.sendMessage(id, 'report'), id);
}
const volume = () => page.locator('div video').evaluate((v: HTMLVideoElement) => v.volume);
async function seek(time: number) {
  await page.locator('div video').evaluate((v: HTMLVideoElement, t) => {
    v.currentTime = t;
  }, time);
}

test('CC off, ASR replacement, real timed boundaries at three rates and volume restoration', async () => {
  await open('asr');
  await expect.poll(async () => (await report()).status).toBe('ready');
  const info = await report();
  expect(info.method).toContain('VISIONOS ASR');
  expect(info.share).toBe(1);
  expect(info.windows).toEqual([{ start: 10.47, end: 10.9 }]);
  for (const speed of [1, 0.5, 2]) {
    await page.locator('div video').evaluate(async (video: HTMLVideoElement, speed) => {
      video.pause();
      video.currentTime = 10.05;
      video.playbackRate = speed;
      await video.play();
    }, speed);
    await page.waitForFunction(
      () => (document.querySelector('div video') as HTMLVideoElement).currentTime > 11.07,
    );
    const last = (await report()).transitions.slice(-2);
    console.log(speed + '×', last);
    expect(last.map((e) => e.action)).toEqual(['mute', 'unmute']);
    expect(last[0]!.time).toBeGreaterThanOrEqual(10.47);
    expect(last[0]!.time).toBeLessThan(10.57);
    expect(last[1]!.time).toBeGreaterThanOrEqual(10.9);
    expect(last[1]!.time).toBeLessThan(11);
    expect(last[0]!.reason).toBe('timer');
    expect(await volume()).toBeCloseTo(0.64);
  }
});
test('manual alignment, seeks, pause, user volume, ad transitions and SPA replacement', async () => {
  await open('manual');
  await expect.poll(async () => (await report()).stats?.matched).toBe(6);
  expect((await report()).windows).toEqual([{ start: 10.4, end: 10.9 }]);
  await seek(10.64);
  await expect.poll(volume).toBe(0);
  await page.locator('div video').evaluate((v: HTMLVideoElement) => {
    v.volume = 0.38;
  });
  await expect.poll(volume).toBe(0);
  await page.locator('#movie_player').evaluate((v) => v.classList.add('ad-showing'));
  await expect.poll(volume).toBeCloseTo(0.38);
  expect((await report()).status).toBe('ad');
  await page.locator('#movie_player').evaluate((v) => v.classList.remove('ad-showing'));
  await expect.poll(volume).toBe(0);
  await seek(11.4);
  await expect.poll(volume).toBeCloseTo(0.38);
  await seek(10.7);
  await expect.poll(volume).toBe(0);
  await navigate();
  await expect.poll(volume).toBeCloseTo(0.38);
  await expect.poll(async () => (await report()).status).toBe('ready');
  expect((await report()).windows).toEqual([]);
});
async function navigate() {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('yt-navigate-start'));
    history.pushState({}, '', '/watch?v=clean');
    const data = Reflect.get(window, 'data');
    data.videoDetails.videoId = 'clean';
    data.captions.playerCaptionsTracklistRenderer.captionTracks[0].baseUrl =
      '/api/timedtext?v=clean&lang=en&kind=asr';
    window.dispatchEvent(new Event('yt-navigate-finish'));
  });
}
test('late response from prior video cannot create a stale schedule', async () => {
  await open('slow');
  await navigate();
  await seek(10.65);
  await expect.poll(async () => (await report()).status).toBe('ready');
  await new Promise((resolve) => setTimeout(resolve, 800));
  expect((await report()).count).toBe(0);
  expect(await volume()).toBeCloseTo(0.64);
});
for (const method of ['fetch', 'XHR']) {
  test(
    'limited coverage recovers through native ' + method + ' without changing the player response',
    async () => {
      await open('native');
      await expect.poll(async () => (await report()).status).toBe('limited');
      await seek(10.64);
      expect(await volume()).toBeCloseTo(0.64);
      expect((await report()).skipped).toBe(1);
      const body = await page.evaluate(async (method) => {
        const url = '/api/timedtext?v=native&lang=en&kind=asr&fmt=json3&native=1';
        if (method === 'fetch')
          return (await fetch(new Request(new URL(url, location.href)))).json();
        return new Promise((resolve) => {
          const req = new XMLHttpRequest();
          req.open('GET', url);
          req.responseType = 'json';
          req.send();
          req.onload = () => resolve(req.response);
        });
      }, method);
      expect(body).toEqual({ events: [example] });
      await expect.poll(async () => (await report()).method).toContain('Native ' + method);
      await expect.poll(volume).toBe(0);
    },
  );
}
test('popup settings, diagnostics, keyboard access, toggle, storage and no needless fallback', async () => {
  await open('timed');
  await expect(popup.getByRole('heading', { name: 'YouTube Censoring' })).toBeVisible();
  await expect(popup.locator('#status')).toHaveText('Word filtering active');
  await expect(popup.locator('#detections')).toContainText('10.470–10.900');
  expect(requests).toHaveLength(1);
  await popup.setViewportSize({ width: 364, height: 600 });
  await popup.screenshot({ path: '/tmp/youtube-censoring-popup.png', fullPage: true });
  await popup.setViewportSize({ width: 300, height: 600 });
  expect(await popup.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(300);
  await seek(10.62);
  await expect.poll(volume).toBe(0);
  const toggle = popup.getByRole('switch', { name: 'Filter profanity' });
  await toggle.press('Space');
  await expect.poll(volume).toBeCloseTo(0.64);
  await toggle.press('Space');
  await popup.locator('#postMs').fill('220');
  await popup.locator('#postMs').press('Tab');
  await expect.poll(async () => (await report()).windows[0]?.end).toBeCloseTo(11.12);
  await popup.reload();
  await expect(popup.locator('#postMs')).toHaveValue('220');
  await popup.getByRole('button', { name: 'Reset timing' }).click();
  await expect(popup.locator('#postMs')).toHaveValue('0');
});

test('measured speech energy drops only during the selected word', async () => {
  await open('timed');
  await expect.poll(async () => (await report()).status).toBe('ready');
  async function measure() {
    return page.locator('div video').evaluate(async (v: HTMLVideoElement) => {
      const meter: AnalyserNode =
        Reflect.get(v, 'meter') ??
        (() => {
          const audio = new AudioContext();
          const analyser = audio.createAnalyser();
          analyser.fftSize = 256;
          audio.createMediaElementSource(v).connect(analyser).connect(audio.destination);
          Reflect.set(v, 'meter', analyser);
          return analyser;
        })();
      const frame = new Float32Array(meter.fftSize);
      const peaks = [0, 0, 0];
      v.currentTime = 9.8;
      await v.play();
      while (v.currentTime < 11.75) {
        const t = v.currentTime;
        meter.getFloatTimeDomainData(frame);
        const index = t < 10.45 ? 0 : t >= 10.58 && t <= 10.84 ? 1 : t > 10.95 ? 2 : -1;
        if (index >= 0) peaks[index] = Math.max(peaks[index]!, ...frame.map(Math.abs));
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      v.pause();
      return peaks;
    });
  }
  const filtered = await measure();
  await popup.getByRole('switch', { name: 'Filter profanity' }).press('Space');
  await expect.poll(async () => (await report()).status).toBe('off');
  const control = await measure();
  console.log('Speech peaks before, inside and after', { filtered, control });
  expect(control.every((peak) => peak > 0.01)).toBeTruthy();
  expect(filtered[0]).toBeGreaterThan(0.01);
  expect(filtered[1]).toBeLessThan(0.001);
  expect(filtered[2]).toBeGreaterThan(0.01);
});

test('broad estimates are opt-in, reversible and clearly marked in diagnostics', async () => {
  await open('coarse');
  await expect(popup.locator('#status')).toHaveText('Limited protection');
  await expect(popup.locator('#detections')).toContainText('skipped');
  await seek(10.64);
  expect(await volume()).toBeCloseTo(0.64);
  const toggle = popup.getByRole('switch', { name: 'Broad estimates' });
  await toggle.check();
  await expect.poll(volume).toBe(0);
  await expect(popup.locator('#status')).toHaveText('Limited protection');
  await expect(popup.locator('#detections')).toContainText('coarse');
  await toggle.uncheck();
  await expect.poll(volume).toBeCloseTo(0.64);
  await popup.getByRole('switch', { name: 'Diagnostics' }).uncheck();
  await expect.poll(async () => (await report()).detections.length).toBe(0);
  expect((await report()).transitions).toEqual([]);
});
