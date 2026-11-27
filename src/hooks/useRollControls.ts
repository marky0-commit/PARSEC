import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { getReelDurationMs } from '../engine/reel';

export interface RollControlsOptions {
  onRoll: () => void;
  cooldownMs: number;
  autoRoll: boolean;
  fastRoll: boolean;
}

export interface RollControls {
  /** The gate is closed: a roll started and has not finished its cycle yet. */
  coolingDown: boolean;
  /** The reel strip is still moving (always a subset of `coolingDown`). */
  rolling: boolean;
  /** A tap arrived while cooling and is armed for the gate reopening. */
  queued: boolean;
  triggerRoll: () => void;
}

/** Slack so a scheduler tick never lands on the exact gate boundary. */
const TIMER_SLOP_MS = 8;

function clearHandle(handle: MutableRefObject<number | undefined>): void {
  if (handle.current !== undefined) {
    window.clearTimeout(handle.current);
    handle.current = undefined;
  }
}

/**
 * Roll pacing loop.
 *
 * - `cooldownMs` is still the single rate limit (see `engine/rollSpeed.ts`), so
 *   boosters/rigs/milestones and the offline-progress maths are unchanged.
 * - Taps are never swallowed: a tap while cooling arms a one-deep queue that
 *   fires the instant the gate reopens. Mashing therefore cannot beat the
 *   cooldown, but every tap gets an immediate visual acknowledgement.
 * - The reel duration comes from `getReelDurationMs`, which guarantees the strip
 *   lands before the gate reopens, so `rolling` is always false again by then.
 * - Auto-roll waits for the real remaining gate instead of firing on a blind
 *   interval, so a throttled/late timer can never skip an iteration, and it
 *   pauses while the app is hidden instead of bursting rolls on return.
 * - Strictly O(1): three timers, three refs, no arrays and no per-frame work.
 */
export function useRollControls({
  onRoll,
  cooldownMs,
  autoRoll,
  fastRoll,
}: RollControlsOptions): RollControls {
  const [coolingDown, setCoolingDown] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [queued, setQueued] = useState(false);

  const rollRef = useRef(onRoll);
  const cooldownMsRef = useRef(cooldownMs);
  const autoRollRef = useRef(autoRoll);
  const fastRollRef = useRef(fastRoll);
  const coolingRef = useRef(false);
  const queuedRef = useRef(false);
  const lastRollAtRef = useRef(0);
  const reelTimer = useRef<number | undefined>(undefined);
  const cooldownTimer = useRef<number | undefined>(undefined);
  const autoTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    rollRef.current = onRoll;
  }, [onRoll]);

  cooldownMsRef.current = cooldownMs;
  autoRollRef.current = autoRoll;
  fastRollRef.current = fastRoll;

  const beginRoll = useCallback((): void => {
    if (coolingRef.current) {
      return;
    }

    // Close the gate synchronously *before* committing the roll, so a re-entrant
    // tap (double event, held Enter key) can only ever arm the queue.
    coolingRef.current = true;
    lastRollAtRef.current = Date.now();
    queuedRef.current = false;
    setQueued(false);
    setCoolingDown(true);

    const reelMs = getReelDurationMs({
      autoRoll: autoRollRef.current,
      fastRoll: fastRollRef.current,
      cooldownMs: cooldownMsRef.current,
    });

    clearHandle(reelTimer);
    if (reelMs > 0) {
      setRolling(true);
      reelTimer.current = window.setTimeout(() => {
        reelTimer.current = undefined;
        setRolling(false);
      }, reelMs);
    }

    rollRef.current();

    clearHandle(cooldownTimer);
    cooldownTimer.current = window.setTimeout(() => {
      cooldownTimer.current = undefined;
      coolingRef.current = false;
      setCoolingDown(false);

      if (queuedRef.current) {
        queuedRef.current = false;
        setQueued(false);
        beginRoll();
      }
    }, cooldownMsRef.current);
  }, []);

  const triggerRoll = useCallback(() => {
    if (coolingRef.current) {
      if (!queuedRef.current) {
        queuedRef.current = true;
        setQueued(true);
      }
      return;
    }

    beginRoll();
  }, [beginRoll]);

  const scheduleAutoTick = useCallback((): void => {
    clearHandle(autoTimer);

    if (!autoRollRef.current || document.visibilityState === 'hidden') {
      return;
    }

    const remaining = lastRollAtRef.current + cooldownMsRef.current - Date.now();
    if (remaining > 0) {
      autoTimer.current = window.setTimeout(
        scheduleAutoTick,
        remaining + TIMER_SLOP_MS,
      );
      return;
    }

    beginRoll();
    // Re-arm from the roll that just started (not from "now"), so a late timer
    // re-syncs with the gate instead of drifting or dropping an iteration.
    const nextIn = Math.max(
      TIMER_SLOP_MS,
      lastRollAtRef.current + cooldownMsRef.current - Date.now(),
    );
    autoTimer.current = window.setTimeout(
      scheduleAutoTick,
      nextIn + TIMER_SLOP_MS,
    );
  }, [beginRoll]);

  useEffect(() => {
    if (!autoRoll) {
      clearHandle(autoTimer);
      return;
    }

    if (!coolingRef.current) {
      beginRoll();
    }
    scheduleAutoTick();

    return () => clearHandle(autoTimer);
  }, [autoRoll, beginRoll, scheduleAutoTick]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        // Background WebViews throttle timers; firing the backlog on return
        // would look like a burst. Freeze the cadence and the queue instead.
        clearHandle(autoTimer);
        if (queuedRef.current) {
          queuedRef.current = false;
          setQueued(false);
        }
        return;
      }

      if (autoRollRef.current) {
        scheduleAutoTick();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () =>
      document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [scheduleAutoTick]);

  useEffect(
    () => () => {
      clearHandle(reelTimer);
      clearHandle(cooldownTimer);
      clearHandle(autoTimer);
    },
    [],
  );

  return { coolingDown, rolling, queued, triggerRoll };
}
