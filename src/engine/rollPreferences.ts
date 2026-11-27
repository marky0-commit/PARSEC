/**
 * Roll pacing is a *device preference*, deliberately kept out of `SaveState`:
 * export/import and `normalizeSaveState` must keep working byte-for-byte, and a
 * corrupted preference may never block the game from booting. It lives in its
 * own localStorage key, like `audioSettings`, and every read is validated.
 */
export const ROLL_PREFERENCES_STORAGE_KEY = 'parsec.rollPrefs.v1';

export interface RollPreferences {
  /**
   * Spec §1.1 instant-skip / fast-spin: play the short reel strip instead of the
   * full deceleration. Presentation only — `getRollCooldownMs` is untouched, so
   * the roll rate (and therefore every Section 1/2 mechanic) is identical.
   */
  fastRoll: boolean;
}

export const DEFAULT_ROLL_PREFERENCES: RollPreferences = { fastRoll: false };

/**
 * Pure and defensive: only booleans survive, anything else (corrupt JSON, an
 * array, a string "true", a future field) falls back to the default per field.
 * Exported so the pacing path can be verified without a DOM.
 */
export function normalizeRollPreferences(value: unknown): RollPreferences {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ...DEFAULT_ROLL_PREFERENCES };
  }

  const candidate = value as { fastRoll?: unknown };

  return {
    fastRoll:
      typeof candidate.fastRoll === 'boolean'
        ? candidate.fastRoll
        : DEFAULT_ROLL_PREFERENCES.fastRoll,
  };
}

export function loadRollPreferences(): RollPreferences {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_ROLL_PREFERENCES };
  }

  try {
    const serialized = window.localStorage.getItem(
      ROLL_PREFERENCES_STORAGE_KEY,
    );
    if (!serialized) {
      return { ...DEFAULT_ROLL_PREFERENCES };
    }

    return normalizeRollPreferences(JSON.parse(serialized));
  } catch (error) {
    console.warn('Could not read roll preferences.', error);
    return { ...DEFAULT_ROLL_PREFERENCES };
  }
}

export function saveRollPreferences(preferences: RollPreferences): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(
      ROLL_PREFERENCES_STORAGE_KEY,
      JSON.stringify(normalizeRollPreferences(preferences)),
    );
  } catch (error) {
    console.warn('Could not persist roll preferences.', error);
  }
}
