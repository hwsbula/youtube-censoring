// Adapted from ContentAngel 1.5.5, page/autoTiming.ts.
import { countCaptionWords, SPEAKER_MARKER } from '../shared/captionWords.ts';
import { ALWAYS_MUTED_MARKER_SOURCE, isAlwaysMutedMarker } from '../shared/config.ts';
import type { CaptionEvent, CaptionSegment } from '../shared/types.ts';

/**
 * Word timing taken from the auto-generated track.
 *
 * Uploaded captions usually time whole lines, so a blocked word inside a long
 * line can only be placed by estimate. Auto-generated (ASR) captions time
 * each word but often hear words differently. The web player can also get
 * the auto-generated track as whole lines; a copy that times each word is
 * then loaded as another player client (see wordTimedTracks.ts). The rule
 * per video:
 *
 * 1. Captions that already time most words are used as they are.
 * 2. Auto-generated captions without word times are replaced by the copy
 *    that has them.
 * 3. Otherwise the uploaded words are matched to the auto-generated words,
 *    after measuring how far the uploaded lines are shifted from them. If
 *    enough words match, matched words get the auto-generated times, the
 *    text between them is placed between its matched neighbours, and lines
 *    without matches are moved by the measured shift.
 * 4. Otherwise (no word-timed auto-generated track, a translation, or too
 *    few matches) report limited protection. Coarse estimates require explicit opt-in.
 */

/** Share of words with their own time at which a track counts as word-timed. */
export const WORD_TIMED_SHARE = 0.8;
/** Share of uploaded words that must match for the auto-generated timing to be used. */
export const MIN_MATCH_SHARE = 0.6;
/** How far outside its line an uploaded word's match may be spoken. */
const LINE_SLACK_SECONDS = 2;
/**
 * How many words apart two copies of a word can be for a match of one to be
 * doubted ("damn it, damn it" with one "damn it" misheard).
 */
const REPEAT_DISTANCE_WORDS = 3;
/** Largest shift between the two tracks that is looked for. */
const MAX_OFFSET_SECONDS = 60;
/** A line's shift is measured from matches within this distance of it. */
const OFFSET_NEIGHBOURHOOD_SECONDS = 60;
/** Fewest matches needed to measure a shift. */
const MIN_OFFSET_SAMPLES = 5;
/** Shorter words are too common to measure a shift with. */
const MIN_OFFSET_WORD_LENGTH = 5;
/**
 * Uploaded words; YouTube's censor token "[ __ ]" and a [sound] tag such as
 * "[clears throat]" each count as one.
 */
const UPLOADED_WORD_PATTERN = new RegExp(
  String.raw`${ALWAYS_MUTED_MARKER_SOURCE}|\[[^\[\]]*\]|(?:(?!${ALWAYS_MUTED_MARKER_SOURCE})\S)+`,
  'g',
);

export interface AutoTimingStats {
  /** Uploaded words that can be compared (not punctuation or [sound] tags). */
  words: number;
  matched: number;
  /** Seconds the uploaded lines are early (median over the video). */
  offset: number;
}

/**
 * Share of words that have their own time: words alone in a segment that
 * holds the line's first word or carries its own offset. Segments split
 * only for formatting have no offset and do not count.
 */
export function wordTimingShare(captions: CaptionEvent[]): number {
  let words = 0;
  let timed = 0;
  captions.forEach((caption) => {
    caption.segments.forEach((segment) => {
      const count = countCaptionWords(segment.text);
      if (count === 0) return;
      words += count;
      if (count === 1 && !segment.unanchored) {
        timed += 1;
      }
    });
  });
  return words === 0 ? 0 : timed / words;
}

/**
 * Lowercase letters, digits, and apostrophes; empty for [sound] tags, also
 * after a speaker-change ">>". YouTube's censor token is kept, so it gets the
 * time the auto-generated track gives its own censor token.
 */
function normalizeWord(text: string): string {
  const trimmed = text.replace(SPEAKER_MARKER, '').trim();
  if (isAlwaysMutedMarker(trimmed)) return '[__]';
  if (trimmed.startsWith('[')) return '';
  return trimmed
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}']/gu, '')
    .replace(/^'+|'+$/g, '');
}

interface UploadedWord {
  norm: string;
  /** Character range in the caption text. */
  start: number;
  end: number;
  caption: number;
  /** Estimated time, from the word's position in its line. */
  time: number;
}

interface AutoWord {
  norm: string;
  segment: CaptionSegment;
}

interface LineWindow {
  start: number;
  end: number;
}

/** Time window of a line whose segments all have estimated timing, else null. */
function lineWindow(caption: CaptionEvent): LineWindow | null {
  const { segments } = caption;
  if (segments.length === 0 || !segments.every((segment) => segment.estimatedTiming)) {
    return null;
  }
  const start = Math.min(...segments.map((segment) => segment.absoluteStart));
  const end = Math.max(...segments.map((segment) => segment.absoluteStart + segment.duration));
  return end > start ? { start, end } : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/**
 * Seconds each line's speech comes after the line (negative: before).
 * Uploaded captions can be made for another cut of the video, for example
 * one without an intro, so the shift can be many seconds and can change
 * during the video. It is measured from longer words that occur only once in
 * the auto-generated track near their estimated time; lines with too few of
 * those nearby use the median over the whole video, or no shift at all.
 */
function lineOffsets(
  words: UploadedWord[],
  autoWords: AutoWord[],
  windows: Array<LineWindow | null>,
): { offsets: number[]; overall: number } {
  const timesByWord = new Map<string, number[]>();
  autoWords.forEach((word) => {
    const times = timesByWord.get(word.norm) ?? [];
    times.push(word.segment.absoluteStart);
    timesByWord.set(word.norm, times);
  });

  const samples: Array<{ time: number; offset: number }> = [];
  words.forEach((word) => {
    if (word.norm.length < MIN_OFFSET_WORD_LENGTH) return;
    const times = timesByWord.get(word.norm) ?? [];
    const first = partitionPoint(times, (t) => t < word.time - MAX_OFFSET_SECONDS);
    const end = partitionPoint(times, (t) => t <= word.time + MAX_OFFSET_SECONDS);
    if (end - first === 1) samples.push({ time: word.time, offset: times[first]! - word.time });
  });
  if (samples.length < MIN_OFFSET_SAMPLES) {
    return { offsets: windows.map(() => 0), overall: 0 };
  }

  const overall = median(samples.map((sample) => sample.offset));
  samples.sort((a, b) => a.time - b.time);
  const sampleTimes = samples.map((sample) => sample.time);
  const offsets = windows.map((window) => {
    if (!window) return 0;
    const local = samples
      .slice(
        partitionPoint(sampleTimes, (t) => t < window.start - OFFSET_NEIGHBOURHOOD_SECONDS),
        partitionPoint(sampleTimes, (t) => t <= window.start + OFFSET_NEIGHBOURHOOD_SECONDS),
      )
      .map((sample) => sample.offset);
    return local.length >= MIN_OFFSET_SAMPLES ? median(local) : overall;
  });
  return { offsets, overall };
}

/** The caption moved by `seconds`. */
function shiftCaption(caption: CaptionEvent, seconds: number): CaptionEvent {
  if (seconds === 0) return caption;
  return {
    ...caption,
    start: caption.start + seconds,
    end: caption.end + seconds,
    segments: caption.segments.map((segment) => ({
      ...segment,
      absoluteStart: segment.absoluteStart + seconds,
    })),
  };
}

/**
 * For each uploaded word, the index of the auto-generated word it matches,
 * or -1. Of all pairings that keep both tracks in order, one with the most
 * matches is used (a longest common subsequence), so a misheard word cannot
 * pull its neighbours onto a later repeat of the same phrase. Only
 * auto-generated words spoken near an uploaded word's shifted line count.
 */
function matchWords(
  words: UploadedWord[],
  autoWords: AutoWord[],
  windows: Array<LineWindow | null>,
): number[] {
  const indexesByWord = new Map<string, number[]>();
  autoWords.forEach((word, index) => {
    const indexes = indexesByWord.get(word.norm) ?? [];
    indexes.push(index);
    indexesByWord.set(word.norm, indexes);
  });

  // Each word's candidates are listed latest first, so a chain that only
  // rises in auto-generated index uses each uploaded word at most once.
  const timeOf = (auto: number) => autoWords[auto]!.segment.absoluteStart;
  const pairs: Array<{ word: number; auto: number }> = [];
  words.forEach((word, index) => {
    const window = windows[word.caption]!;
    const indexes = indexesByWord.get(word.norm) ?? [];
    const first = partitionPoint(
      indexes,
      (auto) => timeOf(auto) < window.start - LINE_SLACK_SECONDS,
    );
    const end = partitionPoint(indexes, (auto) => timeOf(auto) <= window.end + LINE_SLACK_SECONDS);
    // Bound work on malformed tracks containing thousands of repeated words.
    if (end - first > 256 || pairs.length > 500_000) return;
    for (let i = end - 1; i >= first; i -= 1) {
      pairs.push({ word: index, auto: indexes[i]! });
    }
  });

  // Longest chain of pairs rising in auto-generated index.
  const tails: number[] = [];
  const previous = pairs.map(() => -1);
  pairs.forEach((pair, index) => {
    const length = partitionPoint(tails, (tail) => pairs[tail]!.auto < pair.auto);
    previous[index] = length > 0 ? tails[length - 1]! : -1;
    tails[length] = index;
  });

  const matches = words.map(() => -1);
  for (
    let index = tails.length ? tails[tails.length - 1]! : -1;
    index >= 0;
    index = previous[index]!
  ) {
    matches[pairs[index]!.word] = pairs[index]!.auto;
  }
  return matches;
}

/** Number of leading items for which `before` holds; it must hold for a prefix only. */
function partitionPoint(items: number[], before: (item: number) => boolean): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (before(items[middle]!)) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Character range of the letters and digits in a word, without the punctuation around it. */
function wordCore(text: string, word: UploadedWord): [number, number] {
  const token = text.slice(word.start, word.end);
  const first = token.search(/[\p{L}\p{N}]/u);
  const last = /[\p{L}\p{N}](?=[^\p{L}\p{N}]*$)/u.exec(token);
  if (first < 0 || !last) return [word.start, word.end];
  return [word.start + first, word.start + last.index + last[0].length];
}

/** Latest time the text after this matched word can start. */
function anchorEnd(segment: CaptionSegment): number {
  return segment.estimatedTiming ? segment.absoluteStart : segment.absoluteStart + segment.duration;
}

/**
 * Give uploaded captions the word timing of the auto-generated captions
 * (rule step 3). Returns the uploaded captions unchanged when too few words
 * match.
 *
 * Words are matched in order near their line, after moving the line by its
 * measured shift (see lineOffsets and matchWords). A match only counts when
 * the neighbouring word matches the neighbouring auto-generated word as
 * well, so a common word matched on its own is not trusted.
 */
export function alignToAutoTiming(
  captions: CaptionEvent[],
  autoCaptions: CaptionEvent[],
): { captions: CaptionEvent[]; stats: AutoTimingStats } {
  const autoWords: AutoWord[] = autoCaptions
    .flatMap((caption) => caption.segments)
    .filter((s) => !s.unanchored && countCaptionWords(s.text) === 1)
    .map((segment) => ({ norm: normalizeWord(segment.text), segment }))
    .filter((word) => word.norm)
    .sort((a, b) => a.segment.absoluteStart - b.segment.absoluteStart);

  const uploadedWindows = captions.map(lineWindow);
  const words: UploadedWord[] = [];
  captions.forEach((caption, captionIndex) => {
    const window = uploadedWindows[captionIndex];
    if (!window) return;
    const secondsPerChar = (window.end - window.start) / Math.max(1, caption.text.length);
    for (const match of caption.text.matchAll(UPLOADED_WORD_PATTERN)) {
      const norm = normalizeWord(match[0]);
      if (!norm) continue;
      const start = match.index ?? 0;
      const end = start + match[0].length;
      words.push({
        norm,
        start,
        end,
        caption: captionIndex,
        time: window.start + ((start + end) / 2) * secondsPerChar,
      });
    }
  });

  const { offsets, overall } = lineOffsets(words, autoWords, uploadedWindows);
  const windows = uploadedWindows.map((window, captionIndex) =>
    window
      ? { start: window.start + offsets[captionIndex]!, end: window.end + offsets[captionIndex]! }
      : null,
  );

  const candidates = matchWords(words, autoWords, windows);
  const matches = candidates.map((k, index) => {
    if (k < 0) return null;
    const before = k > 0 && index > 0 && candidates[index - 1] === k - 1;
    const after = index < candidates.length - 1 && candidates[index + 1] === k + 1;
    return before || after ? autoWords[k]!.segment : null;
  });

  const stats = { words: words.length, matched: matches.filter(Boolean).length, offset: overall };
  if (stats.words === 0 || stats.matched / stats.words < MIN_MATCH_SHARE) {
    return { captions, stats };
  }

  // When a word is repeated close by (in its line or the next) and only one
  // copy matched, the match may belong to the other copy, so both are placed
  // as unmatched text.
  const anchors = matches.map((match, index) => {
    if (!match) return null;
    const last = Math.min(words.length - 1, index + REPEAT_DISTANCE_WORDS);
    for (let other = Math.max(0, index - REPEAT_DISTANCE_WORDS); other <= last; other += 1) {
      if (other !== index && !matches[other] && words[other]!.norm === words[index]!.norm)
        return null;
    }
    return match;
  });

  const wordsByCaption = new Map<number, number[]>();
  words.forEach((word, index) => {
    const list = wordsByCaption.get(word.caption) ?? [];
    list.push(index);
    wordsByCaption.set(word.caption, list);
  });
  const previousAnchor = (index: number) => {
    for (let i = index - 1; i >= 0; i -= 1) if (anchors[i]) return anchors[i];
    return null;
  };
  const nextAnchor = (index: number) => {
    for (let i = index + 1; i < anchors.length; i += 1) if (anchors[i]) return anchors[i];
    return null;
  };

  const refined = captions.map((uploadedCaption, captionIndex) => {
    const window = windows[captionIndex];
    if (!window) return uploadedCaption;
    const caption = shiftCaption(uploadedCaption, offsets[captionIndex]!);
    const indexes = wordsByCaption.get(captionIndex);
    if (!indexes?.some((index) => anchors[index])) {
      return caption;
    }

    const segments: CaptionSegment[] = [];
    const segmentAt = (
      from: number,
      to: number,
      timing: Pick<
        CaptionSegment,
        'absoluteStart' | 'duration' | 'estimatedTiming' | 'unanchored' | 'unknownDuration'
      >,
    ): CaptionSegment => {
      const segment: CaptionSegment = {
        text: caption.text.slice(from, to),
        offsetMs: Math.max(0, Math.round((timing.absoluteStart - caption.start) * 1000)),
        absoluteStart: timing.absoluteStart,
        duration: timing.duration,
      };
      if (timing.estimatedTiming) segment.estimatedTiming = true;
      if (timing.unknownDuration) segment.unknownDuration = true;
      if (timing.unanchored) segment.unanchored = true;
      return segment;
    };

    let segmentStart = 0;
    let lastAnchor: CaptionSegment | null = null;
    let runFirst = -1; // first word of the current run of unmatched words
    const closeRun = (to: number, lastWord: number) => {
      if (runFirst < 0) return;
      const previous = previousAnchor(runFirst);
      const following = nextAnchor(lastWord);
      const before =
        previous && anchorEnd(previous) >= window.start - LINE_SLACK_SECONDS ? previous : null;
      const after =
        following && following.absoluteStart <= window.end + LINE_SLACK_SECONDS ? following : null;
      // The run starts with the matched word before it: the auto-generated
      // track gives a word it left out to the word before.
      let start = before ? before.absoluteStart : window.start;
      let end = after ? after.absoluteStart : window.end;
      if (end <= start) {
        start = window.start;
        end = window.end;
      }
      segments.push(
        segmentAt(segmentStart, to, {
          absoluteStart: start,
          duration: end - start,
          estimatedTiming: true,
          unanchored: true,
        }),
      );
      segmentStart = to;
      runFirst = -1;
    };

    indexes.forEach((index, position) => {
      const anchor = anchors[index];
      const word = words[index]!;
      if (!anchor) {
        if (runFirst < 0) runFirst = index;
        return;
      }
      if (runFirst >= 0) closeRun(word.start, indexes[position - 1]!);
      // The matched word's time covers its letters only; spaces, quotes, and
      // other punctuation around it take no time.
      const [coreStart, coreEnd] = wordCore(caption.text, word);
      if (segmentStart < coreStart) {
        segments.push(
          segmentAt(segmentStart, coreStart, { absoluteStart: anchor.absoluteStart, duration: 0 }),
        );
      }
      segments.push(segmentAt(coreStart, coreEnd, anchor));
      segmentStart = coreEnd;
      lastAnchor = anchor;
    });
    closeRun(caption.text.length, indexes[indexes.length - 1]!);
    if (segmentStart < caption.text.length && lastAnchor) {
      // Punctuation after the line's last matched word ends with that word,
      // whose end is not known when it ends its auto-generated line.
      const { absoluteStart, duration, estimatedTiming } = lastAnchor;
      segments.push(
        segmentAt(
          segmentStart,
          caption.text.length,
          estimatedTiming
            ? { absoluteStart, duration, estimatedTiming }
            : { absoluteStart: anchorEnd(lastAnchor), duration: 0 },
        ),
      );
    }

    return { ...caption, segments };
  });

  return { captions: refined, stats };
}

export function withAutoTiming(
  captions: CaptionEvent[],
  isAuto: boolean,
  alternative: CaptionEvent[],
) {
  if (
    wordTimingShare(captions) >= WORD_TIMED_SHARE ||
    wordTimingShare(alternative) < WORD_TIMED_SHARE
  )
    return { captions, stats: null };
  if (isAuto) return { captions: alternative, stats: null };
  return alignToAutoTiming(captions, alternative);
}
