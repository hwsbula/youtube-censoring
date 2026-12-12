import type { AutoTimingStats } from '../filter/autoTiming.ts';
import type { Transition } from '../filter/muteController.ts';
import type { Detection, MuteWindow } from '../filter/muteLogic.ts';

export const REQUEST = 'youtube-censoring:captions',
  RESPONSE = 'youtube-censoring:result';
export function watchId(url = location.href) {
  const current = new URL(url);
  const id = current.searchParams.get('v');
  return current.pathname === '/watch' && id && /^[\w-]{1,64}$/.test(id) ? id : null;
}
export const methods = ['Native fetch', 'Native XHR', 'Web', 'VISIONOS'] as const;
export interface Payload {
  method: (typeof methods)[number];
  auto: boolean;
  language: string;
  data: string;
}
export interface CaptionResult {
  request: string;
  videoId: string;
  source: Payload | null;
  timing: Payload | null;
}
export type Status = 'idle' | 'off' | 'loading' | 'limited' | 'ready' | 'ad';
export interface Report {
  status: Status;
  method: string;
  share: number;
  stats?: AutoTimingStats;
  count: number;
  skipped: number;
  estimated: number;
  detections: Detection[];
  windows: MuteWindow[];
  transitions: Transition[];
}
