import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCaptionPayload } from '../../src/filter/captionPayload.ts';
import { alignToAutoTiming, wordTimingShare, withAutoTiming } from '../../src/filter/autoTiming.ts';
import { generateMuteSchedule, mergeWindows } from '../../src/filter/muteLogic.ts';
import { DEFAULTS, readSettings } from '../../src/shared/settings.ts';
import { example } from '../example.ts';

function parse(...events: unknown[]) {
  return parseCaptionPayload(JSON.stringify({ events }));
}
function line(text: string, start = 10000, duration = 2500) {
  return { tStartMs: start, dDurationMs: duration, segs: [{ utf8: text }] };
}
function words(text: string, start = 10000) {
  const tokens = text.split(' ');
  return {
    tStartMs: start,
    dDurationMs: tokens.length * 300,
    segs: tokens.map((word, i) => ({ utf8: i ? ' ' + word : word, tOffsetMs: i * 300 })),
  };
}
void test('full caption offsets include leading segment space and end on the last letter', () => {
  const captions = parse(example);
  assert.equal(wordTimingShare(captions), 1);
  assert.deepEqual(captions[0]!.segments[2], {
    text: ' hell',
    absoluteStart: 10.55,
    offsetMs: 550,
    duration: 0.35,
  });
  const { detections, windows } = generateMuteSchedule(captions, DEFAULTS);
  assert.deepEqual(windows, [{ start: 10.47, end: 10.9 }]);
  assert.equal(detections[0]?.from, 9);
  assert.equal(detections[0]?.to, 13);
  assert.equal(detections[0]?.timing, 'precise');
});
void test('preserve whitespace, skip formatting boundaries and clip known durations', () => {
  const captions = parse({
    tStartMs: 2000,
    dDurationMs: 800,
    segs: [
      { utf8: '  hell' },
      { utf8: ' \u200B', tOffsetMs: 1 },
      { utf8: ' next', tOffsetMs: 950 },
      { utf8: ' ' },
    ],
  });
  const caption = captions[0]!;
  assert.equal(caption.text, '  hell \u200B next ');
  assert.equal(caption.segments[0]!.duration, 0.8);
  assert.equal(caption.segments[2]!.duration, 0);
  assert.equal(caption.segments.map((s) => s.text).join(''), caption.text);
});
void test('estimated word uses the earliest of the next visible caption, event end or configured cap', () => {
  for (const [duration, next, expected] of [
    [9000, 10500, 10.5],
    [240, 10700, 10.24],
    [8000, 13000, 11.5],
    [0, 11100, 11.1],
  ] as const) {
    const captions = parse(line('more', next), line('hell', 10000, duration), line(' \n', 10020));
    const { detections, windows } = generateMuteSchedule(captions, DEFAULTS);
    assert.equal(detections[0]!.timing, 'estimated');
    assert.equal(windows[0]!.end, expected);
  }
  assert.deepEqual(generateMuteSchedule(parse(line('hell', 0, 0)), DEFAULTS).windows, [
    { start: 0, end: 1.5 },
  ]);
});
void test('character spans cross segment boundaries, punctuation stays outside, buffers are independent', () => {
  const captions = parse({
    ...example,
    segs: [
      { utf8: 'Oh ', tOffsetMs: 0 },
      { utf8: 'he', tOffsetMs: 500 },
      { utf8: 'll!', tOffsetMs: 700 },
      { utf8: ' next', tOffsetMs: 1000 },
    ],
  });
  const { windows, detections } = generateMuteSchedule(captions, {
    ...DEFAULTS,
    preMs: 0,
    postMs: 200,
  });
  assert.equal(detections[0]!.segments.length, 2);
  assert.equal(windows[0]!.start, 10.5);
  assert.ok(Math.abs(windows[0]!.end - 11.1) < 1e-8);
});
void test('always match censor tokens, avoid partial words and merge consecutive profanity', () => {
  const captions = parse(
    words('shell class hell SHIT! hello'),
    line('[ __ ]', 13000),
    line('[____]', 15000),
    line('[ _ ]', 17000),
  );
  const { windows, detections } = generateMuteSchedule(captions, DEFAULTS);
  assert.deepEqual(
    detections.map((d) => d.word),
    ['hell', 'SHIT', '[ __ ]', '[____]'],
  );
  assert.equal(windows.length, 3);
  assert.deepEqual(
    mergeWindows([
      { start: 3.151, end: 4 },
      { start: 2.15, end: 3 },
      { start: 1, end: 2 },
    ]),
    [
      { start: 1, end: 3 },
      { start: 3.151, end: 4 },
    ],
  );
});
void test('whole lines and broken character maps never silently trigger a mute', () => {
  const captions = parse(line('What the hell are you doing?', 2000, 8000));
  assert.equal(wordTimingShare(captions), 0);
  const strict = generateMuteSchedule(captions, DEFAULTS);
  assert.deepEqual(strict.windows, []);
  assert.equal(strict.detections[0]!.timing, 'coarse');
  const wide = generateMuteSchedule(captions, { ...DEFAULTS, coarse: true });
  assert.equal(wide.windows.length, 1);
  assert.equal(wide.detections[0]!.timing, 'coarse');
  captions[0]!.text = 'hell';
  assert.deepEqual(generateMuteSchedule(captions, { ...DEFAULTS, coarse: true }).windows, []);
});
void test('word timing percentage counts words, not events, and accepts the 80% boundary', () => {
  const auto = parse(example);
  const captions = parse(words('one two three four five six seven eight'), line('nine ten', 14000));
  assert.equal(wordTimingShare(captions), 0.8);
  assert.equal(withAutoTiming(captions, true, auto).captions, captions);
  const poor = parse(line('one two three'));
  assert.equal(withAutoTiming(poor, true, auto).captions, auto);
  assert.equal(withAutoTiming(poor, true, poor).captions, poor);
});
void test('manual alignment keeps case, whitespace and punctuation, with exact ASR starts', () => {
  const manual = parse(line('  What the “HELL!” are you doing?  '));
  const aligned = alignToAutoTiming(manual, parse(example));
  assert.equal(aligned.stats.matched, 6);
  assert.equal(wordTimingShare(aligned.captions), 1);
  assert.equal(aligned.captions[0]!.segments.map((s) => s.text).join(''), manual[0]!.text);
  assert.deepEqual(generateMuteSchedule(aligned.captions, DEFAULTS).windows, [
    { start: 10.4, end: 10.9 },
  ]);
});
void test('offset compensation transfers shifted timestamps without counting sound tags', () => {
  const text = 'cleaner volume hello damn danger timing today';
  const result = alignToAutoTiming(parse(line('[Music] ' + text, 2000)), parse(words(text, 14000)));
  assert.equal(result.stats.matched, 7);
  assert.ok(result.stats.offset > 10);
  assert.equal(result.captions[0]!.segments.find((s) => s.text === 'damn')!.absoluteStart, 14.9);
});
void test('60% comparable matches are required and unmatched words stay uncertain', () => {
  const input = parse(line('one two three hell five'));
  const ok = alignToAutoTiming(input, parse(words('one two three other words')));
  assert.equal(ok.stats.matched, 3);
  assert.notEqual(ok.captions, input);
  assert.deepEqual(generateMuteSchedule(ok.captions, DEFAULTS).windows, []);
  const poor = alignToAutoTiming(input, parse(words('one two other awful words')));
  assert.equal(poor.stats.matched, 2);
  assert.equal(poor.captions, input);
});
void test('unanchored splits, zero duration, missing and corrupt data', () => {
  assert.deepEqual(parseCaptionPayload('bad json'), []);
  assert.deepEqual(parseCaptionPayload('{"events":[null,{},{"segs":[null]}]}'), []);
  const captures = parse({
    ...example,
    segs: [{ utf8: 'What' }, { utf8: ' the' }, { utf8: ' hell' }],
  });
  assert.equal(wordTimingShare(captures), 1 / 3);
  assert.deepEqual(generateMuteSchedule(captures, DEFAULTS).windows, []);
  const clipped = parse({ ...example, dDurationMs: 550 });
  assert.deepEqual(generateMuteSchedule(clipped, DEFAULTS).windows, []);
});
void test('settings reject corrupt or out-of-range data', () => {
  assert.deepEqual(readSettings(undefined), DEFAULTS);
  for (const value of [
    null,
    {},
    { ...DEFAULTS, coarse: 1 },
    { ...DEFAULTS, preMs: -12 },
    { ...DEFAULTS, postMs: 1.1 },
    { ...DEFAULTS, unknownMs: Infinity },
  ])
    assert.throws(() => readSettings(value));
});

void test('censored tokens align as single words and do not mute their neighbours', () => {
  const manual = parse(line('Well [ __ ] then'));
  const result = alignToAutoTiming(
    manual,
    parse({
      ...example,
      segs: [
        { utf8: 'Well' },
        { utf8: ' [____]', tOffsetMs: 420 },
        { utf8: ' then', tOffsetMs: 750 },
      ],
    }),
  );
  assert.equal(result.stats.matched, 3);
  assert.equal(wordTimingShare(result.captions), 1);
  const detected = generateMuteSchedule(result.captions, DEFAULTS);
  assert.equal(detected.detections[0]?.word, '[ __ ]');
  assert.deepEqual(detected.windows, [{ start: 10.27, end: 10.75 }]);
});
