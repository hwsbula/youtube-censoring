// Adapted from ContentAngel 1.5.5, content/muteController.ts and muteLogic.ts.
import type { MuteWindow } from './muteLogic.ts';

const RECHECK_EVENTS = [
  'play',
  'playing',
  'pause',
  'seeking',
  'seeked',
  'ratechange',
  'waiting',
  'canplay',
  'ended',
  'emptied',
  'loadedmetadata',
  'volumechange',
];
export function findMainVideo(doc: Document): HTMLVideoElement | null {
  return (
    doc.querySelector('#movie_player video.html5-main-video') ??
    doc.querySelector('#movie_player video') ??
    doc.querySelector('ytd-watch-flexy video.html5-main-video')
  );
}
export function isAdPlaying(video: HTMLVideoElement) {
  return !!video.closest('.ad-showing, .ad-interrupting');
}

export interface Transition {
  action: 'mute' | 'unmute';
  time: number;
  reason: string;
}

// First window still in progress or in the future. Ends are exclusive.
function nextWindow(schedule: readonly MuteWindow[], time: number) {
  let low = 0,
    high = schedule.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (schedule[mid]!.end <= time) low = mid + 1;
    else high = mid;
  }
  return schedule[low];
}

export class MuteController {
  private video: HTMLVideoElement | null = null;
  private timer: number | undefined;
  private savedVolume: number | undefined;
  private readonly getSchedule: () => readonly MuteWindow[];
  private readonly report: (event: Transition) => void;
  private readonly onEvent = (event: Event) => this.check(event.type);
  constructor(getSchedule: () => readonly MuteWindow[], report: (event: Transition) => void) {
    this.getSchedule = getSchedule;
    this.report = report;
  }
  setVideo(video: HTMLVideoElement | null) {
    if (video === this.video) return;
    this.clearTimer();
    const old = this.video;
    if (old) {
      for (const event of RECHECK_EVENTS) old.removeEventListener(event, this.onEvent);
      this.restore(old, 'detached');
    }
    this.video = video;
    if (!video) return;
    for (const event of RECHECK_EVENTS) video.addEventListener(event, this.onEvent);
    this.check('attached');
  }

  check(reason = 'schedule') {
    this.clearTimer();
    const video = this.video;
    if (!video) return;
    const now = video.currentTime;
    const next =
      video.isConnected && !video.ended && video.readyState > 0 && !isAdPlaying(video)
        ? nextWindow(this.getSchedule(), now)
        : undefined;
    const active = next && next.start <= now;
    if (active) {
      const entering = this.savedVolume === undefined;
      // A new nonzero volume while muted is the user's latest choice.
      if (entering || video.volume !== 0) {
        this.savedVolume = video.volume;
        video.volume = 0;
        if (entering) this.report({ action: 'mute', time: video.currentTime, reason });
      }
    } else this.restore(video, reason);
    if (!next || video.paused || video.seeking || video.readyState < 3 || video.playbackRate <= 0)
      return;
    const boundary = active ? next.end : next.start;
    const delayMs = Math.max(15, ((boundary - video.currentTime) / video.playbackRate) * 1000);
    this.timer = window.setTimeout(() => this.check('timer'), delayMs);
  }
  private clearTimer() {
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    this.timer = undefined;
  }
  private restore(video: HTMLVideoElement, reason: string) {
    if (this.savedVolume === undefined) return;
    const restore = this.savedVolume;
    this.savedVolume = undefined;
    if (video.volume === 0) video.volume = restore;
    this.report({ action: 'unmute', time: video.currentTime, reason });
  }
}
