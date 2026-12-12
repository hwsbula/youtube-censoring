// Adapted from ContentAngel 1.5.5, content/muteLogic.ts.
import { countCaptionWords } from '../shared/captionWords.ts';
import { ALWAYS_MUTED_MARKER_SOURCE } from '../shared/config.ts';
import type { CaptionEvent, CaptionSegment } from '../shared/types.ts';
import type { Settings } from '../shared/settings.ts';

export interface MuteWindow {
  start: number;
  end: number;
}
export interface Detection {
  word: string;
  from: number;
  to: number;
  timing: 'precise' | 'estimated' | 'coarse' | 'unavailable';
  segments: CaptionSegment[];
  window: MuteWindow | null;
}

// Whole words only. The built-in YouTube marker is independent of the lexicon.
const BLOCKED =
  /(?<![\p{L}\p{N}_])(?:hell|(?:god)?damn(?:ed|it)?|(?:mother)?fuck(?:s|er[s]?|ed|ing|in)?|bitch(?:es|y|ing)?|whore[s]?|(?:bull|horse|dip|bat|ape|chicken|jack)?shit(?:s|ty|ting|head[s]?)?|piss(?:es|ing|ed)?|crap|ass(?:es|hole[s]?)?|bastard[s]?|dick[s]?|cock[s]?|puss(?:y|ies)|slut[s]?|cunt[s]?)(?![\p{L}\p{N}_])/iu;
const pattern = new RegExp(ALWAYS_MUTED_MARKER_SOURCE + '|' + BLOCKED.source, 'giu');

/**
 * Margin around a character-position estimate inside a multi-word segment
 * with estimated timing: at least this many seconds...
 */
const ESTIMATE_MARGIN_MIN_SECONDS = 1;
/** ...or this fraction of the segment's window, whichever is larger. */
const ESTIMATE_MARGIN_FRACTION = 0.4;
/**
 * Allow some shift in an uploaded line only when broad estimates are enabled.
 */
const ESTIMATE_WINDOW_SLACK_SECONDS = 0.5;

/**
 * Time at which the character at `charInSeg` is spoken.
 *
 * Segments with estimated timing only bound *when* the text can occur. A
 * single word that starts its window (auto-generated captions time each word)
 * is assumed to be spoken within the fallback duration from its start. Other
 * segments (uploaded captions give one segment per line, often 5-12 seconds
 * long) are placed by character position, widened by a margin because speech
 * is not spread evenly over the line, and kept near the window.
 */
function segmentTimeAt(
  segment: CaptionSegment,
  charInSeg: number,
  edge: 'start' | 'end',
  muteDuration: number,
): number {
  if (segment.estimatedTiming) {
    const windowStart = segment.absoluteStart;
    const windowDuration = segment.unknownDuration ? muteDuration : segment.duration;
    if (countCaptionWords(segment.text) === 1 && !segment.unanchored) {
      return edge === 'start' ? windowStart : windowStart + Math.min(windowDuration, muteDuration);
    }

    const segLen = Math.max(1, segment.text?.length ?? 0);
    const estimate = windowStart + charInSeg * (windowDuration / segLen);
    const margin = Math.max(ESTIMATE_MARGIN_MIN_SECONDS, windowDuration * ESTIMATE_MARGIN_FRACTION);
    // Text between matched words is bounded by their exact times.
    const slack = segment.unanchored ? 0 : ESTIMATE_WINDOW_SLACK_SECONDS;
    return edge === 'start'
      ? Math.max(windowStart - slack, estimate - margin)
      : Math.min(windowStart + windowDuration + slack, estimate + margin);
  }

  const segLen = segment.text?.length ?? 0;
  const segDuration = segment.duration ?? muteDuration;
  return segment.absoluteStart + charInSeg * (segDuration / Math.max(1, segLen));
}

function findSegmentForCharIndex(segments: CaptionSegment[], charIdx: number) {
  let startChar = 0;
  for (const [index, segment] of segments.entries()) {
    if (charIdx >= startChar && charIdx < startChar + segment.text.length)
      return { index, segment, startChar };
    startChar += segment.text.length;
  }
  return null;
}

function locate(
  segments: CaptionSegment[],
  match: RegExpMatchArray,
  settings: Settings,
): Detection {
  const word = match[0],
    from = match.index!,
    to = from + word.length;
  const result: Detection = { word, from, to, timing: 'unavailable', segments: [], window: null };
  const first = findSegmentForCharIndex(segments, from);
  const last = findSegmentForCharIndex(segments, to - 1);
  if (!first || !last) return result;
  result.segments = segments.slice(first.index, last.index + 1);
  const coarse = result.segments.some((s) => s.unanchored || countCaptionWords(s.text) > 1);
  if (
    result.segments.some((s) => s.duration === 0 && !s.unknownDuration && countCaptionWords(s.text))
  )
    return result;
  result.timing = coarse
    ? 'coarse'
    : result.segments.some((s) => s.estimatedTiming)
      ? 'estimated'
      : 'precise';
  if (coarse && !settings.coarse) return result;
  const fallback = settings.unknownMs / 1000;
  const begin = segmentTimeAt(first.segment, from - first.startChar, 'start', fallback);
  const finish = segmentTimeAt(last.segment, to - last.startChar, 'end', fallback);
  if (finish <= begin) {
    result.timing = 'unavailable';
    return result;
  }
  result.window = {
    start: Math.max(0, begin - settings.preMs / 1000),
    end: finish + settings.postMs / 1000,
  };
  return result;
}

export function mergeWindows(windows: MuteWindow[]): MuteWindow[] {
  const merged: MuteWindow[] = [];
  for (const entry of windows.sort((a, b) => a.start - b.start)) {
    const previous = merged.at(-1);
    if (previous && entry.start <= previous.end + 0.15 + 1e-9)
      previous.end = Math.max(previous.end, entry.end);
    else merged.push({ ...entry });
  }
  return merged;
}

export function generateMuteSchedule(captions: CaptionEvent[], settings: Settings) {
  const detections: Detection[] = [];
  const windows: MuteWindow[] = [];
  for (const caption of captions) {
    const segments =
      caption.segments.map((s) => s.text).join('') === caption.text ? caption.segments : [];
    for (const match of caption.text.matchAll(pattern)) {
      const detection = locate(segments, match, settings);
      detections.push(detection);
      if (detection.window) windows.push(detection.window);
    }
  }
  return { detections, windows: mergeWindows(windows) };
}
