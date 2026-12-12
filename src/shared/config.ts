// Adapted from ContentAngel 1.5.5, content/config.ts.
export const ALWAYS_MUTED_MARKER_SOURCE = String.raw`\[\s*_{2,}\s*\]`;
const ALWAYS_MUTED_MARKER_INPUT = new RegExp(`^${ALWAYS_MUTED_MARKER_SOURCE}$`);

export function isAlwaysMutedMarker(pattern: string): boolean {
  return ALWAYS_MUTED_MARKER_INPUT.test(pattern.trim());
}
