import { ALWAYS_MUTED_MARKER_SOURCE } from '../shared/config.ts';
import { DEFAULT_TERMS } from './defaultTerms.ts';

export interface CaptionMatch {
  from: number;
  to: number;
}

const WORD = /[\p{L}\p{N}_]/u;
const WORD_BEFORE = /(?<=[\p{L}\p{N}_])/uy;
const WORD_AFTER = /[\p{L}\p{N}_]/uy;
const MARKER = new RegExp(ALWAYS_MUTED_MARKER_SOURCE, 'gu');

const terms = DEFAULT_TERMS.map((text) => ({
  text,
  wordStart: WORD.test(text[0]!),
  wordEnd: WORD.test(text.at(-1)!),
}));

// Match typographic variants and repeated caption whitespace while retaining
// the original UTF-16 offsets needed by the caption timing code.
function normalizeCaption(text: string) {
  let normalized = '';
  const positions: CaptionMatch[] = [];
  let from = 0;
  for (const character of text) {
    const to = from + character.length;
    const normalizedCharacter = /\s/u.test(character)
      ? ' '
      : character.normalize('NFKC').replace(/[’‘ʼ]/g, "'").replace(/[‐‑]/g, '-').toLowerCase();
    if (normalizedCharacter === ' ' && normalized.endsWith(' ')) {
      positions.at(-1)!.to = to;
    } else {
      normalized += normalizedCharacter;
      for (let i = 0; i < normalizedCharacter.length; i++) positions.push({ from, to });
    }
    from = to;
  }
  return { normalized, positions };
}

export function findCaptionMatches(text: string): CaptionMatch[] {
  const { normalized, positions } = normalizeCaption(text);
  const candidates: CaptionMatch[] = [];
  for (const term of terms) {
    let start = normalized.indexOf(term.text);
    while (start !== -1) {
      const end = start + term.text.length;
      WORD_BEFORE.lastIndex = start;
      WORD_AFTER.lastIndex = end;
      if (
        (!term.wordStart || !WORD_BEFORE.test(normalized)) &&
        (!term.wordEnd || !WORD_AFTER.test(normalized))
      ) {
        candidates.push({ from: positions[start]!.from, to: positions[end - 1]!.to });
      }
      start = normalized.indexOf(term.text, start + 1);
    }
  }

  // A longer phrase takes precedence over the words it contains.
  const matches: CaptionMatch[] = [];
  candidates.sort((a, b) => b.to - b.from - (a.to - a.from) || a.from - b.from);
  for (const candidate of candidates) {
    if (!matches.some(({ from, to }) => candidate.from < to && from < candidate.to))
      matches.push(candidate);
  }
  for (const marker of text.matchAll(MARKER)) {
    matches.push({ from: marker.index!, to: marker.index! + marker[0].length });
  }
  return matches.sort((a, b) => a.from - b.from);
}
