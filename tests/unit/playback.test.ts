import test from 'node:test';
import assert from 'node:assert/strict';
import { MuteController, type Transition } from '../../src/filter/muteController.ts';
import { createWordTimedTracksFetch, pickCaptionTrack } from '../../src/page/wordTimedTracks.ts';
import { watchId } from '../../src/shared/protocol.ts';

void test('rechecks media time after early timers, stalls, rate changes and seeks, and releases a detached player', () => {
  const scheduled = new Map<number, () => void>();
  let delay = 0,
    serial = 0;
  const clock = {
    setTimeout(callback: () => void, ms: number) {
      delay = ms;
      scheduled.set(++serial, callback);
      return serial;
    },
    clearTimeout(id: number) {
      scheduled.delete(id);
    },
  };
  const video = Object.assign(new EventTarget(), {
    currentTime: 9,
    volume: 0.7,
    playbackRate: 2,
    isConnected: true,
    readyState: 4,
    paused: false,
    ended: false,
    seeking: false,
    closest: () => null,
  });
  const transitions: Transition[] = [];
  const controller = new MuteController(
    () => [
      { start: 10, end: 10.7 },
      { start: 20, end: 21 },
    ],
    (e) => transitions.push(e),
  );
  Object.defineProperty(globalThis, 'window', { value: clock, configurable: true });
  try {
    controller.setVideo(video as unknown as HTMLVideoElement);
    assert.equal(delay, 500);
    video.currentTime = 9.99;
    scheduled.get(serial)!();
    assert.equal(video.volume, 0.7);
    assert.equal(delay, 15);
    video.readyState = 2;
    video.dispatchEvent(new Event('waiting'));
    assert.equal(scheduled.size, 0);
    video.playbackRate = 0.5;
    video.readyState = 4;
    video.dispatchEvent(new Event('playing'));
    assert.ok(Math.abs(delay - 20) < 1e-6);
    video.currentTime = 10.2;
    scheduled.get(serial)!();
    assert.equal(video.volume, 0);
    assert.equal(delay, 1000);
    video.paused = true;
    video.dispatchEvent(new Event('pause'));
    assert.equal(scheduled.size, 0);
    video.volume = 0.5;
    video.dispatchEvent(new Event('volumechange'));
    assert.equal(video.volume, 0);
    video.currentTime = 10.7;
    video.dispatchEvent(new Event('seeked'));
    assert.equal(video.volume, 0.5);
    video.currentTime = 20.1;
    video.paused = false;
    video.dispatchEvent(new Event('play'));
    assert.equal(video.volume, 0);
    controller.setVideo(null);
    assert.equal(video.volume, 0.5);
    assert.equal(scheduled.size, 0);
    assert.deepEqual(
      transitions.map((t) => [t.action, t.time]),
      [
        ['mute', 10.2],
        ['unmute', 10.7],
        ['mute', 20.1],
        ['unmute', 20.1],
      ],
    );
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
  }
});
void test('VISIONOS provider omits credentials, includes visitor data, and rejects refusal and stale videos', async () => {
  const signal = new AbortController().signal;
  const track = { kind: 'asr', languageCode: 'en-US', baseUrl: '/api/timedtext?v=abc' };
  let status = 'OK',
    videoId = 'abc';
  const provider = createWordTimedTracksFetch(
    async (url, options) => {
      assert.equal(url, '/youtubei/v1/player?prettyPrint=false');
      assert.equal(options?.signal, signal);
      assert.equal(options?.method, 'POST');
      assert.equal(options?.credentials, 'omit');
      assert.equal(new Headers(options.headers).get('X-Goog-Visitor-Id'), 'fixture');
      assert.deepEqual(JSON.parse(options.body as string), {
        videoId: 'abc',
        context: {
          client: { clientName: 'VISIONOS', clientVersion: '1.02', visitorData: 'fixture' },
        },
      });
      return Response.json({
        playabilityStatus: { status },
        videoDetails: { videoId },
        captions: { playerCaptionsTracklistRenderer: { captionTracks: [null, track] } },
      });
    },
    () => 'fixture',
  );
  assert.deepEqual(await provider('abc', signal), [track]);
  status = 'LOGIN_REQUIRED';
  await assert.rejects(provider('abc', signal), /refused/);
  status = 'OK';
  videoId = 'def';
  await assert.rejects(provider('abc', signal), /refused/);
});
void test('track selection stays in the requested language and watch IDs follow SPA changes', () => {
  const tracks = [
    { languageCode: 'de', vssId: 'a.en', baseUrl: 'de' },
    { languageCode: 'en-GB', kind: 'asr', baseUrl: 'en' },
  ];
  assert.equal(pickCaptionTrack(tracks, { languageCode: 'en', vssId: 'a.en' })?.baseUrl, 'en');
  assert.equal(pickCaptionTrack(tracks, { languageCode: 'fr' }), undefined);
  assert.equal(watchId('https://www.youtube.com/watch?list=123&v=abc-123#t=25'), 'abc-123');
  assert.equal(watchId('https://www.youtube.com/results?v=abc'), null);
});
