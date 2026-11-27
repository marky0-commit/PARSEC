const AUDIO_SETTINGS_KEY = 'parsec.audio.v1';

export interface AudioSettings {
  muted: boolean;
}

const DEFAULT_AUDIO_SETTINGS: AudioSettings = { muted: false };

/**
 * Audio preferences live in their own key so the save schema, validator and
 * backup format stay untouched. A missing/corrupt entry simply falls back to
 * "sound on".
 */
export function loadAudioSettings(): AudioSettings {
  if (typeof window === 'undefined') {
    return DEFAULT_AUDIO_SETTINGS;
  }

  try {
    const serialized = window.localStorage.getItem(AUDIO_SETTINGS_KEY);
    if (!serialized) {
      return DEFAULT_AUDIO_SETTINGS;
    }

    const parsed: unknown = JSON.parse(serialized);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      const candidate = parsed as Partial<AudioSettings>;
      if (typeof candidate.muted === 'boolean') {
        return { muted: candidate.muted };
      }
    }
  } catch (error) {
    console.warn('Could not read audio settings.', error);
  }

  return DEFAULT_AUDIO_SETTINGS;
}

export function saveAudioSettings(settings: AudioSettings): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('Could not persist audio settings.', error);
  }
}
