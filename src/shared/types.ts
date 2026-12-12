export interface CaptionSegment {
  text: string;
  offsetMs: number;
  absoluteStart: number;
  duration: number;
  estimatedTiming?: boolean;
  unanchored?: boolean;
  // Distinguish no duration information from a known zero-length bound.
  unknownDuration?: boolean;
}
export interface CaptionEvent {
  start: number;
  end: number;
  duration: number;
  text: string;
  segments: CaptionSegment[];
}
