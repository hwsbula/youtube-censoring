import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCaptionPayload } from '../../src/filter/captionPayload.ts';
import { findCaptionMatches } from '../../src/filter/captionMatcher.ts';
import { DEFAULT_TERMS } from '../../src/filter/defaultTerms.ts';
import { generateMuteSchedule } from '../../src/filter/muteLogic.ts';
import { DEFAULTS } from '../../src/shared/settings.ts';

void test('each unique Crunchyroll default is recognizable as a complete term', () => {
  assert.equal(DEFAULT_TERMS.length, 1161);
  assert.equal(new Set(DEFAULT_TERMS).size, DEFAULT_TERMS.length);
  for (const term of DEFAULT_TERMS) {
    assert.deepEqual(findCaptionMatches(term), [{ from: 0, to: term.length }], term);
  }
});

void test('literal punctuation, phrase whitespace and Unicode variants keep their source positions', () => {
  const text = '🙂Ｆ＊ＣＫ! Mother‑fuckers. You son\n of   a bitch! Fuckin’ hell. [ __ ]';
  assert.deepEqual(
    findCaptionMatches(text).map(({ from, to }) => text.slice(from, to)),
    ['Ｆ＊ＣＫ', 'Mother‑fuckers', 'son\n of   a bitch', 'Fuckin’', 'hell', '[ __ ]'],
  );
  assert.deepEqual(
    findCaptionMatches('Assassin, analysis, cockroach, shell, grapes, screwdriver, fZZck'),
    [],
  );
});

void test('a longer phrase schedules the timed segments it spans and leaves surrounding words out', () => {
  const captions = parseCaptionPayload(
    JSON.stringify({
      events: [
        {
          tStartMs: 10000,
          dDurationMs: 2000,
          segs: [
            { utf8: 'You ', tOffsetMs: 0 },
            { utf8: 'son', tOffsetMs: 400 },
            { utf8: ' of', tOffsetMs: 650 },
            { utf8: ' a', tOffsetMs: 800 },
            { utf8: ' bitch', tOffsetMs: 1000 },
            { utf8: ' listen', tOffsetMs: 1300 },
          ],
        },
      ],
    }),
  );
  const { windows, detections } = generateMuteSchedule(captions, { ...DEFAULTS, preMs: 0 });
  assert.deepEqual(windows, [{ start: 10.4, end: 11.3 }]);
  assert.deepEqual(
    detections.map(({ word, timing }) => ({ word, timing })),
    [{ word: 'son of a bitch', timing: 'precise' }],
  );
});
