import { RARE_REVEAL_TIER_INDEX } from '../data/rarity';
import type { ReelTick } from './reel';

/**
 * Zero-asset Web Audio synth for the roll reel (v1.0.0).
 *
 * Two voice families, both built from oscillators and procedurally generated
 * noise — no `.mp3` / `.wav` assets, so the APK stays small and nothing has to
 * be decoded on the roll path. Both are deliberately *metallic*, the way a CS:GO
 * case opening sounds, and both are deliberately **treble-only**: there is no
 * sub, no low sine, no noise body, because that is exactly what used to make the
 * tick read as a muddy, distorted "fart" on a phone speaker.
 *
 * - **Tick** (`scheduleReelTicks` / `playTick`): a pin/latch strike, ~15 ms total.
 *   Layer 1 is a ~10 ms noise transient through a high-Q (Q 10) bandpass swept
 *   *down* inside the envelope, then a static 1.6 kHz high-pass so only the
 *   bright edge survives. Layer 2 is an *inharmonic* partial at 1.51× the strike
 *   pitch — the part that reads as struck steel instead of a musical blip. The
 *   strike pitch climbs 2.6 → 4.0 kHz with the reel's progress and every layer is
 *   finished before the next crossing (27 clicks over 2 s, >= 14.9 ms apart), so
 *   a spin is a clean rising clatter instead of a buzz.
 * - **Reveal** (`playReveal`): the lid releasing — a high-pass clack, a pair of
 *   inharmonic sine partials (1× and 2.76×, the classic bell ratio) ringing for
 *   ~260 ms, then a tier-scaled bell arpeggio (1 note for Earth up to 5 for
 *   Cosmic) an octave above the old bodies, plus a high-passed shimmer from
 *   Galaxy upward. Manual and AUTO play the identical shape; the shared ~2 s
 *   gate leaves a clean gap, so nothing ever has to be squeezed or stacked.
 *
 * Why this is shaped the way it is (Android WebView / Capacitor / iOS):
 * - The context is only ever *created* from a real user gesture
 *   (`unlockAudio`, wired to pointerdown/keydown and the roll button). A
 *   context created from a timer starts `suspended`, and WebViews refuse to
 *   resume it later, which silently disables every sound for the session.
 * - Unlock is retried on each gesture and when the app returns to the
 *   foreground: Android drops audio focus and iOS moves the context to
 *   `interrupted` when the app is backgrounded or another app grabs the
 *   audio stream, and a suspended context stops advancing `currentTime`.
 * - Every entry point is wrapped in `try/catch` and starts with a state check,
 *   so a missing `AudioContext`, a denied autoplay policy, a dead audio device
 *   or a closed context degrades to silence instead of throwing into a roll.
 * - The graph is `master gain → 400 Hz high-pass → dynamics compressor →
 *   destination`. The high-pass is the anti-mud guarantee: whatever a voice
 *   does, nothing below ~400 Hz can reach the speakers, so the mix can never
 *   turn into a low thump. The compressor is the peak safety net (a rare reveal
 *   adds ~13 voices at once), and the voice gains below are set for headroom,
 *   not loudness.
 * - Ticks are scheduled in one batch on the AudioContext clock instead of one
 *   `setTimeout` per tick: sample-accurate timing, zero per-frame work, and no
 *   burst of stale clicks when the unlock resolves mid-spin. A tick that cannot
 *   get its min-spacing slot is *dropped*, never pushed later, so the schedule
 *   can never drift past the strip's landing.
 * - Mute is a single master-gain ramp plus stopping the in-flight voices, so it
 *   is O(1) and never touches the item catalog.
 * - Every voice is tracked and released on `ended`, on mute, on the schedule's
 *   disposer and on backgrounding, so a suspended context cannot leak nodes.
 */

type AudioContextConstructor = typeof AudioContext;

interface AudioContextWindow extends Window {
  AudioContext?: AudioContextConstructor;
  webkitAudioContext?: AudioContextConstructor;
}

/** A scheduled source plus every node it feeds, so teardown is one loop. */
interface Voice {
  source: AudioScheduledSourceNode;
  nodes: AudioNode[];
}

interface ToneShape {
  type: OscillatorType;
  startHz: number;
  endHz: number;
  peak: number;
  attackSeconds: number;
  decaySeconds: number;
}

interface ClickShape {
  durationSeconds: number;
  peak: number;
  attackSeconds: number;
  decaySeconds: number;
  filterType: BiquadFilterType;
  filterStartHz: number;
  filterEndHz: number;
  q: number;
  /**
   * Optional static high-pass after the swept filter. A resonant bandpass alone
   * still passes a little low rumble that makes a click sound "cardboard", so
   * the metallic voices shave everything under ~1 kHz.
   */
  highpassHz?: number;
}

const MASTER_VOLUME = 0.9;
const MAX_LIVE_VOICES = 128;
const NOISE_BUFFER_SECONDS = 0.6;
const SCHEDULE_LEAD_SECONDS = 0.006;
const SCHEDULE_LOOKBACK_SECONDS = 0.12;
const UNLOCK_TIMEOUT_MS = 1500;
/**
 * Anti-mud high-pass on the master bus. Everything this synth plays lives above
 * ~780 Hz, so the filter is inaudible on its own material but guarantees a phone
 * speaker (or a WebView with a sagging low end) never gets a low-frequency thump.
 */
const MASTER_HIGHPASS_HZ = 400;

/* ------------------------------ tick voice ------------------------------ */
/**
 * Strike pitch: 2.6 kHz on the first crossing, 4.0 kHz on the last. Metal pins
 * live up here; the old 820 Hz square body is what made the tick sound dull.
 */
const TICK_METAL_BASE_HZ = 2_600;
const TICK_METAL_RANGE_HZ = 1_400;
/**
 * Noise transient: a high-Q bandpass swept down inside the envelope (the pin
 * biting) plus a static high-pass so only the bright edge survives. Total voice
 * length ~15 ms - inside the 5-15 ms pinch a case-opening click should have.
 */
const TICK_STRIKE_PEAK = 0.24;
const TICK_STRIKE_ATTACK_SECONDS = 0.0004;
const TICK_STRIKE_DECAY_SECONDS = 0.008;
const TICK_STRIKE_DURATION_SECONDS = 0.01;
const TICK_STRIKE_Q = 10;
const TICK_STRIKE_HIGHPASS_HZ = 1_600;
/** 1.51x is inharmonic - the ring of struck steel, not a musical interval. */
const TICK_PING_RATIO = 1.51;
const TICK_PING_PEAK = 0.1;
const TICK_PING_ATTACK_SECONDS = 0.0006;
const TICK_PING_DECAY_SECONDS = 0.012;

/**
 * The voices are <= 15 ms long and the easing's tightest pair of crossings is
 * ~14.9 ms apart at the 2 s reel, so the spacing guard only exists to stop
 * literal overlaps. A tick that cannot get its slot is dropped instead of
 * pushing the rest of the spin later.
 */
const TICK_MIN_SPACING_SECONDS = 0.0045;
const TICK_BURST_WINDOW_SECONDS = 1;
/** Safety net: a 2 s spin peaks around 60 ticks/s in its fastest cluster. */
const TICK_BURST_LIMIT = 72;

/* ----------------------------- reveal voice ----------------------------- */
/**
 * Metal ring root per tier: 990 Hz (Earth) -> 1,370 Hz (Cosmic). Deliberately
 * an octave above the old bodies: this is the "clink", so it must sit in the
 * higher mids where a case latch lives, not in the bass.
 */
const REVEAL_RING_BASE_HZ = 990;
const REVEAL_RING_RANGE_HZ = 380;
/** The classic inharmonic bell ratio: this is what makes it ring, not beep. */
const REVEAL_BELL_RATIO = 2.76;
const REVEAL_RING_PEAK = 0.13;
const REVEAL_BELL_PEAK = 0.055;
const REVEAL_RING_ATTACK_SECONDS = 0.0015;
const REVEAL_RING_DECAY_SECONDS = 0.26;
const REVEAL_BELL_DECAY_SECONDS = 0.18;

/** The lid releasing: a bright, very short high-pass clack. */
const REVEAL_CLACK_PEAK = 0.24;
const REVEAL_CLACK_ATTACK_SECONDS = 0.0006;
const REVEAL_CLACK_DECAY_SECONDS = 0.02;
const REVEAL_CLACK_DURATION_SECONDS = 0.026;
const REVEAL_CLACK_Q = 0.9;

/**
 * Bell arpeggio: root per tier (an octave above the old 392-587 Hz bodies),
 * plus the semitone shape of the flourish.
 */
const REVEAL_ROOT_HZ: readonly number[] = [
  783.99, 880, 987.77, 1046.5, 1174.66,
];
const REVEAL_INTERVALS: readonly number[] = [0, 4, 7, 12, 16];
const REVEAL_STEP_SECONDS = 0.062;
const REVEAL_STEP_TIGHTENING = 0.006;
const REVEAL_FIRST_NOTE_OFFSET_SECONDS = 0.012;
const REVEAL_NOTE_PEAK = 0.115;
const REVEAL_NOTE_ATTACK_SECONDS = 0.002;
const REVEAL_NOTE_DECAY_SECONDS = 0.26;
/** Bell partial an octave up: the "chime" on top of every note. */
const REVEAL_NOTE_PARTIAL_RATIO = 2;
const REVEAL_NOTE_PARTIAL_PEAK = 0.04;
const REVEAL_NOTE_PARTIAL_DECAY_SECONDS = 0.18;

const REVEAL_SHIMMER_PEAK = 0.055;
const REVEAL_SHIMMER_DECAY_SECONDS = 0.3;
const REVEAL_SHIMMER_DURATION_SECONDS = 0.32;
/**
 * How long a reveal occupies the bus (its ring plus the arpeggio tail). A new
 * reveal that would start inside this window is skipped instead of stacking on
 * the previous one. At the 2120 ms minimum cycle this can never fire - it is the
 * O(1) safety net for a future faster pacing, a burst of queued rolls after the
 * app wakes, or a double `onSettled`.
 */
const REVEAL_TAIL_SECONDS = 0.44;

let audioContext: AudioContext | null = null;
let masterGain: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let pendingUnlock: Promise<boolean> | null = null;
let muted = false;
let lifecycleHooked = false;
/** Audio-clock time until which the previous reveal is still ringing. */
let revealBusyUntil = 0;
const liveVoices = new Set<Voice>();
/** Audio-clock timestamps of the ticks scheduled in the last second. */
const tickClock: number[] = [];

function nowMs(): number {
  if (
    typeof performance !== 'undefined' &&
    typeof performance.now === 'function'
  ) {
    return performance.now();
  }

  return Date.now();
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(max, Math.max(min, value));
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

function releaseVoice(voice: Voice): void {
  if (!liveVoices.delete(voice)) {
    return;
  }

  try {
    voice.source.onended = null;
  } catch {
    // Ignore: the node is already gone.
  }

  for (const node of voice.nodes) {
    try {
      node.disconnect();
    } catch {
      // Ignore: the node is already disconnected.
    }
  }
}

function stopVoice(voice: Voice): void {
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
  tickClock.length = 0;
  // The reveal window is measured on the audio clock, which restarts at 0 when
  // the context is replaced — never let a stale timestamp mute the next reveal.
  revealBusyUntil = 0;
}

/** Tracks a scheduled source and releases it the moment it ends. */
function trackVoice(source: AudioScheduledSourceNode, nodes: AudioNode[]): void {
  const voice: Voice = { source, nodes };
  liveVoices.add(voice);

  try {
    source.onended = () => releaseVoice(voice);
  } catch {
    // If `onended` cannot be attached, release on the next mute/teardown.
  }
}

function syncMuteGain(context: AudioContext): void {
  const gain = masterGain;
  if (!gain) {
    return;
  }

  try {
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(muted ? 0 : MASTER_VOLUME, now, 0.015);
  } catch {
    // A closed context cannot be ramped; it is replaced on the next gesture.
  }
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
    try {
      if (document.visibilityState === 'hidden') {
        stopAllVoices();
        return;
      }
    } catch {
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
      console.warn('Web Audio is unavailable; reel sound is disabled.', error);
      return null;
    }
  }

  if (!context) {
    return null;
  }

  try {
    const gain = context.createGain();
    gain.gain.value = muted ? 0 : MASTER_VOLUME;

    // Anti-mud guarantee: a static high-pass on the master bus, so no voice can
    // put low-frequency energy on a phone speaker. Everything this synth plays
    // sits above ~780 Hz, so the filter is transparent on its own material.
    let tail: AudioNode = gain;
    try {
      const highpass = context.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.Q.value = 0.7;
      highpass.frequency.value = MASTER_HIGHPASS_HZ;
      gain.connect(highpass);
      tail = highpass;
    } catch {
      // Older WebViews without BiquadFilter keep the direct bus; the per-voice
      // high-passes in the tick and reveal shapes still apply.
    }

    // The compressor is the peak safety net: a rare reveal adds ~13 overlapping
    // voices, so the master bus catches the peaks instead of clipping (that
    // clipping is the other half of what made the old sounds "fart").
    try {
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.15;
      tail.connect(compressor);
      tail = compressor;
    } catch {
      // Older WebViews without DynamicsCompressor fall back to the high-pass bus.
    }

    tail.connect(context.destination);
    masterGain = gain;
  } catch (error) {
    console.warn('Could not build the Web Audio graph.', error);
    return null;
  }

  audioContext = context;
  revealBusyUntil = 0;
  enablePlaybackAudioSession();
  installLifecycleHooks();

  context.onstatechange = () => {
    // Suspended/interrupted contexts stop advancing currentTime; drop pending
    // voices instead of letting them fire late once audio comes back.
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
      try {
        window.clearTimeout(timer);
      } catch {
        // Ignore: the timeout already fired.
      }
      resolve(value);
    };

    timer = window.setTimeout(() => finish(false), timeoutMs);
    promise.then(finish, () => finish(false));
  });
}

function getRunningContext(): AudioContext | null {
  try {
    return audioContext && audioContext.state === 'running'
      ? audioContext
      : null;
  } catch {
    return null;
  }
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

/**
 * One white-noise buffer per context, generated lazily on the first click and
 * reused by every transient. 0.6 s at 48 kHz is ~115 KB of float samples —
 * built once, never per tick.
 */
function getNoiseBuffer(context: AudioContext): AudioBuffer | null {
  if (noiseBuffer) {
    return noiseBuffer;
  }

  try {
    const sampleRate = context.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * NOISE_BUFFER_SECONDS));
    const buffer = context.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    for (let index = 0; index < length; index += 1) {
      data[index] = Math.random() * 2 - 1;
    }

    noiseBuffer = buffer;
    return buffer;
  } catch (error) {
    console.warn('Could not build the noise buffer; clicks fall back.', error);
    return null;
  }
}

function canCreateVoice(): boolean {
  return masterGain !== null && liveVoices.size < MAX_LIVE_VOICES;
}

/** Builds, schedules and tracks one short oscillator blip. O(1) per voice. */
function createTone(
  context: AudioContext,
  when: number,
  shape: ToneShape,
  destination?: AudioNode,
): void {
  const output = destination ?? masterGain;
  if (!output || !canCreateVoice()) {
    return;
  }

  let source: OscillatorNode | null = null;
  let gain: GainNode | null = null;

  try {
    source = context.createOscillator();
    gain = context.createGain();

    source.type = shape.type;
    source.frequency.setValueAtTime(
      Math.max(20, shape.startHz),
      when,
    );
    source.frequency.exponentialRampToValueAtTime(
      Math.max(20, shape.endHz),
      when + shape.decaySeconds * 0.7,
    );

    // Exponential ramps must never target 0; 0.0001 is effectively silent.
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, shape.peak),
      when + shape.attackSeconds,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, when + shape.decaySeconds);

    source.connect(gain);
    gain.connect(output);
    source.start(when);
    source.stop(when + shape.decaySeconds + 0.01);

    trackVoice(source, [source, gain]);
  } catch (error) {
    console.warn('Could not schedule an audio tone.', error);
    try {
      source?.disconnect();
      gain?.disconnect();
    } catch {
      // Ignore: the nodes never joined the graph.
    }
  }
}

/**
 * Builds one filtered noise transient. The filter sweep is what turns a flat
 * hiss into a mechanical click (bandpass, falling) or an unbox shimmer
 * (highpass, opening up). Returns silently when the buffer is unavailable.
 */
function createClick(
  context: AudioContext,
  when: number,
  shape: ClickShape,
  destination?: AudioNode,
): void {
  const output = destination ?? masterGain;
  if (!output || !canCreateVoice()) {
    return;
  }

  const buffer = getNoiseBuffer(context);
  if (!buffer) {
    return;
  }

  let source: AudioBufferSourceNode | null = null;
  let filter: BiquadFilterNode | null = null;
  let highpass: BiquadFilterNode | null = null;
  let gain: GainNode | null = null;

  try {
    source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = false;

    filter = context.createBiquadFilter();
    filter.type = shape.filterType;
    filter.Q.value = shape.q;
    filter.frequency.setValueAtTime(
      Math.max(40, shape.filterStartHz),
      when,
    );
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, shape.filterEndHz),
      when + shape.decaySeconds,
    );

    if (shape.highpassHz) {
      highpass = context.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.Q.value = 0.7;
      highpass.frequency.setValueAtTime(
        Math.max(40, shape.highpassHz),
        when,
      );
    }

    gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, shape.peak),
      when + shape.attackSeconds,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, when + shape.decaySeconds);

    source.connect(filter);
    if (highpass) {
      filter.connect(highpass);
      highpass.connect(gain);
    } else {
      filter.connect(gain);
    }
    gain.connect(output);
    source.start(when, 0, shape.durationSeconds);
    source.stop(when + shape.durationSeconds + 0.005);

    trackVoice(
      source,
      highpass ? [source, filter, highpass, gain] : [source, filter, gain],
    );
  } catch (error) {
    console.warn('Could not schedule an audio click.', error);
    try {
      source?.disconnect();
      filter?.disconnect();
      highpass?.disconnect();
      gain?.disconnect();
    } catch {
      // Ignore: the nodes never joined the graph.
    }
  }
}

/**
 * One divider crossing: the metallic pin strike.
 *
 * Two ultra-short layers, both finished inside ~15 ms so the tightest pair of
 * crossings (~14.9 ms apart at the 2 s reel) still reads as two separate hits:
 * 1. noise through a high-Q bandpass (swept down) + static 1.6 kHz high-pass —
 *    the bright, resonant "tick" of a latch biting;
 * 2. an inharmonic partial at 1.51× — the ring of struck metal.
 *
 * There is deliberately no third, low layer: the old 190 → 260 Hz sine "thunk"
 * was the muddy, distorted part. A case tick is a treble event, so this voice
 * has no energy below ~1.3 kHz and the master high-pass removes anything that
 * could still creep in.
 *
 * The strike pitch climbs with the reel's progress, so a spin *rises* as it
 * decelerates.
 */
function scheduleTick(
  context: AudioContext,
  when: number,
  progress: number,
  destination?: AudioNode,
): void {
  const clamped = clamp(progress, 0, 1);
  const metalHz = TICK_METAL_BASE_HZ + clamped * TICK_METAL_RANGE_HZ;

  createClick(
    context,
    when,
    {
      durationSeconds: TICK_STRIKE_DURATION_SECONDS,
      peak: TICK_STRIKE_PEAK,
      attackSeconds: TICK_STRIKE_ATTACK_SECONDS,
      decaySeconds: TICK_STRIKE_DECAY_SECONDS,
      filterType: 'bandpass',
      // A downward sweep inside the transient is what turns a hiss into a hit.
      filterStartHz: metalHz * 1.35,
      filterEndHz: metalHz * 0.82,
      q: TICK_STRIKE_Q,
      highpassHz: TICK_STRIKE_HIGHPASS_HZ,
    },
    destination,
  );

  createTone(
    context,
    when,
    {
      type: 'triangle',
      startHz: metalHz * TICK_PING_RATIO,
      // Only a hair of downward glide: enough to sound struck, not detuned.
      endHz: metalHz * TICK_PING_RATIO * 0.93,
      peak: TICK_PING_PEAK,
      attackSeconds: TICK_PING_ATTACK_SECONDS,
      decaySeconds: TICK_PING_DECAY_SECONDS,
    },
    destination,
  );
}

/** Hard ceiling on ticks per second, whatever cadence the player reaches. */
function takeTickBudget(
  clock: number[],
  context: AudioContext,
  limit: number,
): boolean {
  const cutoff = context.currentTime - TICK_BURST_WINDOW_SECONDS;

  while (clock.length > 0 && clock[0] < cutoff) {
    clock.shift();
  }

  return clock.length < limit;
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

  scheduleTick(
    context,
    context.currentTime + SCHEDULE_LEAD_SECONDS,
    progress,
  );
}

/**
 * Reveal flourish: the case lid releasing.
 *
 * `tierIndex` is the rarity ladder position (Earth 0 … Cosmic 4): the metal ring
 * climbs with it and the bell arpeggio gains a note per tier. Manual and AUTO
 * play the identical shape — the shared ~2 s cycle leaves the whole tail room to
 * ring, so a reward chime is never cut short and never stacks on the previous
 * one (`revealBusyUntil` is the O(1) safety net that enforces it).
 *
 * Every layer is a *higher-mid/high* partial: a high-pass clack, the 1× + 2.76×
 * bell pair, and an arpeggio rooted 784-1,175 Hz with an octave sparkle on top.
 * There is no sub and no thump, so the landing can never boom or distort.
 */
export function playReveal(tierIndex: number): void {
  const context = getRunningContext();
  if (!context || muted) {
    return;
  }

  const tier = clamp(Math.floor(tierIndex), 0, REVEAL_ROOT_HZ.length - 1);
  const when = context.currentTime + SCHEDULE_LEAD_SECONDS;

  // Only give way to a reveal that is literally still ringing. At the 2120 ms
  // minimum cycle this never triggers; it exists so future faster pacing (or a
  // wake-up burst) can never pile two chimes on top of each other.
  if (when < revealBusyUntil) {
    return;
  }
  revealBusyUntil = when + REVEAL_TAIL_SECONDS;

  const root = REVEAL_ROOT_HZ[tier];
  const ringHz =
    REVEAL_RING_BASE_HZ +
    (tier * REVEAL_RING_RANGE_HZ) / (REVEAL_ROOT_HZ.length - 1);

  // 1. Clack: the latch letting go — a bright high-pass snap, no low rumble.
  createClick(context, when, {
    durationSeconds: REVEAL_CLACK_DURATION_SECONDS,
    peak: REVEAL_CLACK_PEAK,
    attackSeconds: REVEAL_CLACK_ATTACK_SECONDS,
    decaySeconds: REVEAL_CLACK_DECAY_SECONDS,
    filterType: 'highpass',
    filterStartHz: 1_400,
    filterEndHz: 3_600,
    q: REVEAL_CLACK_Q,
  });

  // 2. Metal ring: two inharmonic partials (1× and 2.76×) — the "clink" that
  //    makes this read as an unlock rather than a UI beep.
  createTone(context, when, {
    type: 'sine',
    startHz: ringHz,
    endHz: ringHz * 1.004,
    peak: REVEAL_RING_PEAK,
    attackSeconds: REVEAL_RING_ATTACK_SECONDS,
    decaySeconds: REVEAL_RING_DECAY_SECONDS,
  });
  createTone(context, when, {
    type: 'sine',
    startHz: ringHz * REVEAL_BELL_RATIO,
    endHz: ringHz * REVEAL_BELL_RATIO * 1.003,
    peak: REVEAL_BELL_PEAK,
    attackSeconds: 0.001,
    decaySeconds: REVEAL_BELL_DECAY_SECONDS,
  });

  // 3. Bell arpeggio: one note on Earth, five on Cosmic (two voices per note).
  const noteCount = 1 + tier;
  const step = REVEAL_STEP_SECONDS - tier * REVEAL_STEP_TIGHTENING;

  for (let note = 0; note < noteCount; note += 1) {
    const at = when + REVEAL_FIRST_NOTE_OFFSET_SECONDS + note * step;
    const hz = root * 2 ** (REVEAL_INTERVALS[note] / 12);

    createTone(context, at, {
      type: 'triangle',
      startHz: hz,
      endHz: hz,
      peak: REVEAL_NOTE_PEAK,
      attackSeconds: REVEAL_NOTE_ATTACK_SECONDS,
      decaySeconds: REVEAL_NOTE_DECAY_SECONDS,
    });
    // Octave partial: the metallic chime on top of the bell body.
    createTone(context, at, {
      type: 'sine',
      startHz: hz * REVEAL_NOTE_PARTIAL_RATIO,
      endHz: hz * REVEAL_NOTE_PARTIAL_RATIO,
      peak: REVEAL_NOTE_PARTIAL_PEAK,
      attackSeconds: 0.002,
      decaySeconds: REVEAL_NOTE_PARTIAL_DECAY_SECONDS,
    });
  }

  // 4. Shimmer: rare tiers only, a high-pass that opens like a foil reveal.
  if (tier >= RARE_REVEAL_TIER_INDEX) {
    createClick(context, when + 0.02, {
      durationSeconds: REVEAL_SHIMMER_DURATION_SECONDS,
      peak: REVEAL_SHIMMER_PEAK,
      attackSeconds: 0.02,
      decaySeconds: REVEAL_SHIMMER_DECAY_SECONDS,
      filterType: 'highpass',
      filterStartHz: 5_200,
      filterEndHz: 9_200,
      q: 0.7,
    });
  }
}

/**
 * Schedules every divider crossing for one spin on the AudioContext clock.
 * Returns a disposer that mutes the whole spin at once (imports, tab changes,
 * unmounting mid-spin), leaving the scheduled sources to stop themselves on time
 * instead of panicking them out of the graph.
 *
 * One tick per crossing (`getReelTicks` pre-computes at most 31), and manual and
 * AUTO share this exact function, so an auto-spin sounds identical to a
 * hand-played one — the loop is paced by the gate, not by the audio.
 */
export function scheduleReelTicks(ticks: readonly ReelTick[]): () => void {
  if (muted || ticks.length === 0) {
    return () => {};
  }

  const requestedAt = nowMs();
  let cancelled = false;
  let bus: GainNode | null = null;

  const play = () => {
    if (cancelled) {
      return;
    }

    const context = getRunningContext();
    if (!context || !masterGain) {
      return;
    }

    try {
      bus = context.createGain();
      bus.gain.value = 1;
      bus.connect(masterGain);
    } catch {
      bus = null;
      return;
    }

    const contextNow = context.currentTime;
    // Unlocking can take a few frames on the first roll. Shift the schedule to
    // the audio clock so the clicks still line up with the CSS animation
    // instead of restarting from zero (or firing all at once).
    const elapsedSeconds = Math.max(0, (nowMs() - requestedAt) / 1000);
    const baseTime = contextNow - elapsedSeconds;
    const earliest = contextNow + SCHEDULE_LEAD_SECONDS;
    let lastScheduled = contextNow - TICK_MIN_SPACING_SECONDS;

    for (const tick of ticks) {
      const target = baseTime + tick.atMs / 1000;
      if (target < contextNow - SCHEDULE_LOOKBACK_SECONDS) {
        continue;
      }

      const when = Math.max(target, earliest);
      // Drop, never push. Pushing a late tick onto the next slot slides the rest
      // of the spin out of sync with the strip (and past its landing). The voices
      // are <= 15 ms and the crossings are >= 14.9 ms apart, so this only fires
      // on a genuine overlap.
      if (when - lastScheduled < TICK_MIN_SPACING_SECONDS) {
        continue;
      }

      if (!takeTickBudget(tickClock, context, TICK_BURST_LIMIT)) {
        break;
      }

      tickClock.push(when);
      lastScheduled = when;
      scheduleTick(context, when, tick.progress, bus);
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

    const output = bus;
    bus = null;
    if (!output) {
      return;
    }

    try {
      const context = output.context;
      const now = context.currentTime;
      output.gain.cancelScheduledValues(now);
      output.gain.setValueAtTime(0, now);
    } catch {
      // Ignore: a closed context is already silent.
    }

    try {
      output.disconnect();
    } catch {
      // Ignore: already disconnected.
    }
  };
}
