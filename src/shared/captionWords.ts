// Adapted from ContentAngel 1.5.5, page/captionWords.ts.
import { ALWAYS_MUTED_MARKER_SOURCE } from './config.ts';

const ALWAYS_MUTED_TOKEN_PATTERN = new RegExp(ALWAYS_MUTED_MARKER_SOURCE, 'g');
/** Auto-generated lines start with ">>" when the speaker changes. */
export const SPEAKER_MARKER = /^\s*>>/;
/** Zero-width characters that some uploaded tracks put around every word. */
const ZERO_WIDTH_PATTERN = /[\u200B-\u200D\uFEFF]/g;

/**
 * Number of spoken words in caption text. YouTube's censor token "[ __ ]"
 * counts as one word despite its spaces, and a leading ">>" is not a word.
 */
export function countCaptionWords(text: string): number {
  return (
    text
      .replace(ZERO_WIDTH_PATTERN, '')
      .replace(ALWAYS_MUTED_TOKEN_PATTERN, '_')
      .replace(SPEAKER_MARKER, '')
      .match(/\S+/g)
      ?.filter((token) => /[\p{L}\p{N}_]/u.test(token)).length ?? 0
  );
}
