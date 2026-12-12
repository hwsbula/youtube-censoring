// Adapted from ContentAngel 1.5.5, page/captionPayload.ts.
import type { CaptionEvent, CaptionSegment } from '../shared/types.ts';

const VISIBLE_TEXT = /[^\s\u200B-\u200D\uFEFF]/;
export const MAX_PAYLOAD = 12_000_000;

interface RawEvent {
  tStartMs: number;
  dDurationMs?: number;
  segs: Array<{ utf8?: string; tOffsetMs?: number }>;
}
function millis(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 604_800_000;
}
function validEvent(event: RawEvent) {
  return (
    event &&
    millis(event.tStartMs) &&
    Array.isArray(event.segs) &&
    event.segs.length <= 4096 &&
    event.segs.some((s) => typeof s?.utf8 === 'string' && VISIBLE_TEXT.test(s.utf8))
  );
}

// Whitespace stays in the character map but never terminates a spoken segment.
export function parseCaptionPayload(payload: string): CaptionEvent[] {
  if (!payload || payload.length > MAX_PAYLOAD) return [];
  let data: { events?: RawEvent[] };
  try {
    data = JSON.parse(payload);
  } catch {
    return [];
  }
  if (!Array.isArray(data?.events)) return [];
  const events = data.events.filter(validEvent).sort((a, b) => a.tStartMs - b.tStartMs);
  const nextLineStartAfter = (time: number) => {
    let low = 0,
      high = events.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (events[mid]!.tStartMs <= time) low = mid + 1;
      else high = mid;
    }
    return events[low]?.tStartMs;
  };
  return events.map(({ tStartMs: start, dDurationMs, segs }) => {
    const duration = millis(dDurationMs) ? dDurationMs : 0;
    const segments: CaptionSegment[] = [];
    let nextOffset: number | undefined;
    for (let i = segs.length - 1; i >= 0; i--) {
      const seg = segs[i];
      if (typeof seg?.utf8 !== 'string' || !seg.utf8) continue;
      const offset = millis(seg.tOffsetMs) ? seg.tOffsetMs : 0;
      const absolute = start + offset;
      const remaining = duration > 0 ? Math.max(0, duration - offset) : Infinity;
      const nextLine = nextLineStartAfter(absolute);
      const knownEnd = nextOffset !== undefined && nextOffset > offset;
      const length = Math.min(
        remaining,
        knownEnd ? nextOffset! - offset : (nextLine ?? Infinity) - absolute,
      );
      segments.push({
        text: seg.utf8,
        offsetMs: offset,
        absoluteStart: absolute / 1000,
        duration: Number.isFinite(length) ? length / 1000 : 0,
        ...(!knownEnd ? { estimatedTiming: true } : {}),
        ...(!Number.isFinite(length) ? { unknownDuration: true } : {}),
      });
      if (VISIBLE_TEXT.test(seg.utf8))
        nextOffset = millis(seg.tOffsetMs) ? seg.tOffsetMs : undefined;
    }
    segments.reverse();
    // The first spoken segment can implicitly start at zero. Subsequent formatting
    // splits without an increasing offset have no independent onset.
    let lastOffset = -1;
    for (const segment of segments) {
      if (!VISIBLE_TEXT.test(segment.text)) continue;
      if (segment.offsetMs <= lastOffset) {
        segment.unanchored = true;
        segment.estimatedTiming = true;
      }
      lastOffset = Math.max(lastOffset, segment.offsetMs);
    }
    return {
      start: start / 1000,
      end: (start + duration) / 1000,
      duration: duration / 1000,
      text: segments.map((s) => s.text).join(''),
      segments,
    };
  });
}
