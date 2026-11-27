import type { ReelTick } from './reel';

type AudioContextConstructor = typeof AudioContext;

interface AudioContextWindow extends Window {
  AudioContext?: AudioContextConstructor;
  webkitAudioContext?: AudioContextConstructor;
}

interface TickVoice {
  source: OscillatorNode;
  gain: GainNode;
}

/**
 * Zero-asset Web Audio engine for the roll reel.
 *
 * Why this is shaped the way it is (Android WebView / Capacitor / iOS):
 * - The context is only ever *created* from a real user gesture
 *   (`unlockAudio`, wired to pointerdown/keydown and the roll button). A
 *   context created from a timer starts `suspended`, and WebViews refuse to
 *   resume it later, which silently disables every tick for the session.
 * - Unlock is retried on each gesture and when the app returns to the
 *   foreground: Android drops audio focus and iOS moves the context to
 *   `interrupted` when the app is backgrounded or another app grabs the
 *   audio stream, and a suspended context stops advancing `currentTime`.
 * - Ticks are scheduled in one batch on the AudioContext clock instead of one
 *   `setTimeout` per tick: sample-accurate timing, zero per-frame work, and no
 *   burst of stale clicks when the unlock resolves mid-spin.
 * - Mute is a single master-gain ramp plus stopping the <= 24 in-flight
 *   voices, so it is O(1) and never touches the item catalog.
 * - Every voice is tracked and released on `ended`, on mute, on the schedule's
 *   disposer and on backgrounding, so a suspended context cannot leak nodes.
 */

const MASTER_VOLUME = 0.9;

// A 24 ms, -37 dBFS square blip reads as "no sound" on phone speakers. The
// tick is now 45 ms at ~0.22 peak with a downward pitch sweep: still crisp,
// but clearly audible through a tiny speaker.
const TICK_PEAK_GAIN = 0.22;
const TICK_ATTACK_SECONDS = 0.002;
const TICK_DECAY_SECONDS = 0.045;
const TICK_PITCH_DROP = 0.72;
const TICK_BASE_HZ = 780;
const TICK_RANGE_HZ = 1250;

const TICK_MIN_SPACING_SECONDS = 0.01;
const SCHEDULE_LEAD_SECONDS = 0.006;
const SCHEDULE_LOOKBACK_SECONDS = 0.12;
const MAX_LIVE_VOICES = 96;
const UNLOCK_TIMEOUT_MS = 1500;

// Landing chime: G4 -> D5 (a clean perfect fifth rise), short enough to sit
// inside the settle beat without ever masking the next reel's ticks.
const SETTLE_BASE_HZ = 392;
const SETTLE_SWEEP_RATIO = 1.06;
const SETTLE_ECHO_INTERVAL = 1.5;
const SETTLE_ECHO_OFFSET_SECONDS = 0.045;
const SETTLE_PEAK_GAIN = 0.16;
const SETTLE_ATTACK_SECONDS = 0.004;
const SETTLE_DECAY_SECONDS = 0.13;

let audioContext: AudioContext | null = null;
let masterGain: GainNode | null = null;
let pendingUnlock: Promise<boolean> | null = null;
let muted = false;
let lifecycleHooked = false;
const liveVoices = new Set<TickVoice>();

function nowMs(): number {
  if (
    typeof performance !== 'undefined' &&
    typeof performance.now === 'function'
  ) {
    return performance.now();
  }

  return Date.now();
}

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const scopedWindow = window as AudioContextWindow;
  return scopedWindow.AudioContext ?? scopedWindow.webkitAudioContext ?? null;
}

/**
 * iOS 17+ routes Web Audio through the "ambient" session by default, which the
 * hardware mute switch silences. Declaring a playback session keeps reel ticks
 * audible when the ring/silent switch is on silent.
 */
function enablePlaybackAudioSession(): void {
  if (typeof navigator === 'undefined') {
    return;
  }

  const scopedNavigator = navigator as Navigator & {
    audioSession?: { type?: string };
  };

  try {
    if (scopedNavigator.audioSession) {
      scopedNavigator.audioSession.type = 'playback';
    }
  } catch {
    // Older iOS versions do not expose the Audio Session API.
  }
}

function releaseVoice(voice: TickVoice): void {
  liveVoices.delete(voice);
  try {
    voice.source.onended = null;
  } catch {
    // Ignore: the node is already gone.
  }
  try {
    voice.source.disconnect();
  } catch {
    // Ignore: the node is already disconnected.
  }
  try {
    voice.gain.disconnect();
  } catch {
    // Ignore: the node is already disconnected.
  }
}

function stopVoice(voice: TickVoice): void {
  try {
    voice.source.stop();
  } catch {
    // stop() after a source already ended is a no-op in most engines and
    // throws in some older WebViews; either way the voice is released below.
  }
  releaseVoice(voice);
}

function stopAllVoices(): void {
  for (const voice of [...liveVoices]) {
    stopVoice(voice);
  }
  liveVoices.clear();
}

function syncMuteGain(context: AudioContext): void {
  const gain = masterGain;
  if (!gain) {
    return;
  }

  const now = context.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setTargetAtTime(muted ? 0 : MASTER_VOLUME, now, 0.015);
}

/**
 * Android WebView keeps the page alive while backgrounded, so a context can be
 * left suspended for a long time. Clear pending clicks when hidden and try to
 * resume the moment the app is visible again.
 */
function installLifecycleHooks(): void {
  if (lifecycleHooked || typeof document === 'undefined') {
    return;
  }

  lifecycleHooked = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      stopAllVoices();
      return;
    }

    void unlockAudio();
  });
}

function createContext(): AudioContext | null {
  if (audioContext) {
    return audioContext;
  }

  const AudioContextConstructor = getAudioContextConstructor();
  if (!AudioContextConstructor) {
    return null;
  }

  let context: AudioContext | null = null;
  try {
    context = new AudioContextConstructor({ latencyHint: 'interactive' });
  } catch {
    try {
      context = new AudioContextConstructor();
    } catch (error) {
      console.warn('Web Audio is unavailable; reel ticks are disabled.', error);
      return null;
    }
  }

  if (!context) {
    return null;
  }

  try {
    const gain = context.createGain();
    gain.gain.value = muted ? 0 : MASTER_VOLUME;
    gain.connect(context.destination);
    masterGain = gain;
  } catch (error) {
    console.warn('Could not build the Web Audio graph.', error);
    return null;
  }

  audioContext = context;
  enablePlaybackAudioSession();
  installLifecycleHooks();

  context.onstatechange = () => {
    // Suspended/interrupted contexts stop advancing currentTime; drop pending
    // clicks instead of letting them fire late once audio comes back.
    if (context.state !== 'running') {
      stopAllVoices();
    }
  };

  return context;
}

function withTimeout(
  promise: Promise<boolean>,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let timer = 0;

    const finish = (value: boolean) => {
      if (settled) {
        return;
      }

      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };

    timer = window.setTimeout(() => finish(false), timeoutMs);
    promise.then(finish, () => finish(false));
  });
}

function getRunningContext(): AudioContext | null {
  return audioContext && audioContext.state === 'running' ? audioContext : null;
}

/**
 * Creates (on the first gesture) or resumes the AudioContext. Must be called
 * from a user gesture whenever possible; cheap and safe to call on every
 * interaction. Resolves `true` once the context is actually running.
 */
export function unlockAudio(): Promise<boolean> {
  const context = createContext();
  if (!context) {
    return Promise.resolve(false);
  }

  syncMuteGain(context);

  if (context.state === 'running') {
    return Promise.resolve(true);
  }

  if (pendingUnlock) {
    return pendingUnlock;
  }

  let attempt: Promise<void>;
  try {
    attempt = context.resume();
  } catch {
    return Promise.resolve(false);
  }

  pendingUnlock = withTimeout(
    attempt.then(() => context.state === 'running'),
    UNLOCK_TIMEOUT_MS,
  ).finally(() => {
    pendingUnlock = null;
  });

  return pendingUnlock;
}

export function setAudioMuted(nextMuted: boolean): void {
  if (muted === nextMuted) {
    return;
  }

  muted = nextMuted;

  if (nextMuted) {
    stopAllVoices();
  }

  if (audioContext) {
    syncMuteGain(audioContext);
  }
}

export function isAudioMuted(): boolean {
  return muted;
}

interface ToneShape {
  type: OscillatorType;
  startHz: number;
  endHz: number;
  peak: number;
  attackSeconds: number;
  decaySeconds: number;
}

/** Builds, schedules and tracks one short oscillator blip. O(1) per voice. */
function createVoice(
  context: AudioContext,
  when: number,
  shape: ToneShape,
): TickVoice | null {
  const output = masterGain;
  if (!output || liveVoices.size >= MAX_LIVE_VOICES) {
    return null;
  }

  try {
    const source = context.createOscillator();
    const gain = context.createGain();

    source.type = shape.type;
    source.frequency.setValueAtTime(shape.startHz, when);
    source.frequency.exponentialRampToValueAtTime(
      Math.max(40, shape.endHz),
      when + shape.decaySeconds * 0.6,
    );

    // Exponential ramps must never target 0; 0.0001 is effectively silent.
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(
      shape.peak,
      when + shape.attackSeconds,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, when + shape.decaySeconds);

    source.connect(gain);
    gain.connect(output);
    source.start(when);
    source.stop(when + shape.decaySeconds + 0.005);

    const voice: TickVoice = { source, gain };
    liveVoices.add(voice);
    source.onended = () => releaseVoice(voice);
    return voice;
  } catch (error) {
    console.warn('Could not schedule an audio voice.', error);
    return null;
  }
}

function scheduleTick(
  context: AudioContext,
  when: number,
  progress: number,
): TickVoice | null {
  const clamped = Math.min(1, Math.max(0, progress));
  const frequency = TICK_BASE_HZ + clamped * TICK_RANGE_HZ;

  return createVoice(context, when, {
    type: 'square',
    startHz: frequency,
    // A short downward sweep gives the click a mechanical "tok" instead of a
    // flat buzzing blip.
    endHz: frequency * TICK_PITCH_DROP,
    peak: TICK_PEAK_GAIN * (0.65 + clamped * 0.35),
    attackSeconds: TICK_ATTACK_SECONDS,
    decaySeconds: TICK_DECAY_SECONDS,
  });
}

/**
 * One immediate tick, used as an audible confirmation when the player turns
 * sound back on. Never creates a context (that must happen in a gesture).
 */
export function playTick(progress: number): void {
  const context = getRunningContext();
  if (!context || muted) {
    return;
  }

  scheduleTick(context, context.currentTime + SCHEDULE_LEAD_SECONDS, progress);
}

/**
 * Two-note rise played when a *manual* reel lands: the audible half of the
 * "this roll is finished, the next one is coming" beat. Two voices per reveal,
 * both released by `onended` (or by mute/backgrounding), so it stays O(1).
 * Auto-roll skips it on purpose — a chime every cadence becomes a metronome.
 */
export function playSettle(): void {
  const context = getRunningContext();
  if (!context || muted) {
    return;
  }

  const when = context.currentTime + SCHEDULE_LEAD_SECONDS;
  createVoice(context, when, {
    type: 'triangle',
    startHz: SETTLE_BASE_HZ,
    endHz: SETTLE_BASE_HZ * SETTLE_SWEEP_RATIO,
    peak: SETTLE_PEAK_GAIN,
    attackSeconds: SETTLE_ATTACK_SECONDS,
    decaySeconds: SETTLE_DECAY_SECONDS,
  });
  createVoice(context, when + SETTLE_ECHO_OFFSET_SECONDS, {
    type: 'sine',
    startHz: SETTLE_BASE_HZ * SETTLE_ECHO_INTERVAL,
    endHz: SETTLE_BASE_HZ * SETTLE_ECHO_INTERVAL * SETTLE_SWEEP_RATIO,
    peak: SETTLE_PEAK_GAIN * 0.6,
    attackSeconds: SETTLE_ATTACK_SECONDS,
    decaySeconds: SETTLE_DECAY_SECONDS,
  });
}

/**
 * Schedules every divider crossing for one spin on the AudioContext clock.
 * Returns a disposer that cancels crossings which have not fired yet (imports,
 * tab changes, reduced motion toggling mid-spin).
 */
export function scheduleReelTicks(ticks: readonly ReelTick[]): () => void {
  if (muted || ticks.length === 0) {
    return () => {};
  }

  const requestedAt = nowMs();
  const voices: TickVoice[] = [];
  let cancelled = false;

  const play = () => {
    if (cancelled) {
      return;
    }

    const context = getRunningContext();
    if (!context) {
      return;
    }

    const contextNow = context.currentTime;
    // Unlocking can take a few frames on the first roll. Shift the schedule to
    // the audio clock so the clicks still line up with the CSS animation
    // instead of restarting from zero (or firing all at once).
    const elapsedSeconds = Math.max(0, (nowMs() - requestedAt) / 1000);
    const baseTime = contextNow - elapsedSeconds;
    let previousTime = contextNow + SCHEDULE_LEAD_SECONDS;

    for (const tick of ticks) {
      const target = baseTime + tick.atMs / 1000;
      if (target < contextNow - SCHEDULE_LOOKBACK_SECONDS) {
        continue;
      }

      const when = Math.max(target, previousTime);
      previousTime = when + TICK_MIN_SPACING_SECONDS;

      const voice = scheduleTick(context, when, tick.progress);
      if (voice) {
        voices.push(voice);
      }
    }
  };

  if (getRunningContext()) {
    play();
  } else {
    void unlockAudio().then((ready) => {
      if (ready) {
        play();
      }
    });
  }

  return () => {
    cancelled = true;
    for (const voice of voices) {
      stopVoice(voice);
    }
    voices.length = 0;
  };
}
