export const DEFAULTS = {
  enabled: true,
  preMs: 150,
  postMs: 0,
  unknownMs: 1500,
  coarse: false,
  diagnostics: false,
};
export type Settings = typeof DEFAULTS;
// Keep the original key so Chrome reloads preserve existing filter settings.
export const STORAGE_KEY = 'wordhush.v1';
export function readSettings(value: unknown): Settings {
  if (value === undefined) return { ...DEFAULTS };
  if (!value || typeof value !== 'object') throw new Error('Invalid settings');
  const v = value as Settings;
  for (const key of ['enabled', 'coarse', 'diagnostics'] as const) {
    if (typeof v[key] !== 'boolean') throw new Error('Invalid settings');
  }
  for (const key of ['preMs', 'postMs', 'unknownMs'] as const) {
    const [min, max] = key === 'unknownMs' ? [100, 5000] : [0, 1000];
    if (!Number.isInteger(v[key]) || v[key] < min || v[key] > max)
      throw new Error('Invalid timing');
  }
  return {
    enabled: v.enabled,
    preMs: v.preMs,
    postMs: v.postMs,
    unknownMs: v.unknownMs,
    coarse: v.coarse,
    diagnostics: v.diagnostics,
  };
}
