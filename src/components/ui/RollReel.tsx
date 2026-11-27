import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { scheduleReelTicks } from '../../engine/audio';
import {
  buildReelSlots,
  getReelLandingOffsetPx,
  getReelTicks,
  REEL_EASING,
  REEL_SLOT_WIDTH_PX,
} from '../../engine/reel';
import type { CosmicItem } from '../../types';
import { getTierStyle } from './tierStyle';

interface RollReelProps {
  winner: CosmicItem;
  rollCount: number;
  durationMs: number;
  onSettled: () => void;
}

/** Fallback start delay for environments where rAF is throttled or suspended. */
const START_FALLBACK_MS = 64;

/**
 * Presentation-only reel: the result is already committed in game state, this
 * strip just decelerates onto it and fires one tick per divider crossing.
 * Slots are fixed-width and the track is anchored at 50%, so landing needs no
 * layout measurement.
 *
 * Manual and AUTO render the identical strip for the identical `durationMs`
 * (`getReelDurationMs`), so the two paces can never drift apart and AUTO gets no
 * special audio shape.
 */
export function RollReel({
  winner,
  rollCount,
  durationMs,
  onSettled,
}: RollReelProps) {
  const [running, setRunning] = useState(false);
  const slots = useMemo(() => buildReelSlots(winner), [winner]);
  const onSettledRef = useRef(onSettled);

  onSettledRef.current = onSettled;

  useEffect(() => {
    let cancelled = false;
    let started = false;
    let paintFrame = 0;
    let startFallback = 0;
    let settleTimer = 0;
    let disposeTicks: (() => void) | null = null;

    setRunning(false);

    const ticks = getReelTicks(durationMs);

    // Flip the transform one paint after mount so the browser has the untransformed
    // strip to interpolate from, and start the settle timer on that same frame so
    // the result is revealed exactly when the strip lands.
    const start = () => {
      if (cancelled || started) {
        return;
      }

      started = true;
      setRunning(true);
      // Audio is scheduled on the AudioContext clock in the same frame the CSS
      // transition starts, so every click lands on its divider without per-tick
      // timers or per-frame work.
      disposeTicks = scheduleReelTicks(ticks);
      settleTimer = window.setTimeout(() => {
        onSettledRef.current();
      }, durationMs);
    };

    const startFrame = window.requestAnimationFrame(() => {
      paintFrame = window.requestAnimationFrame(start);
    });

    // rAF is throttled or suspended in background tabs, battery saver and some
    // Android WebViews. A roll must never hang without its reel, so a timer
    // starts the very same animation if the frames never arrive.
    startFallback = window.setTimeout(start, START_FALLBACK_MS);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(startFrame);
      if (paintFrame !== 0) {
        window.cancelAnimationFrame(paintFrame);
      }
      window.clearTimeout(startFallback);
      window.clearTimeout(settleTimer);
      disposeTicks?.();
    };
  }, [durationMs, rollCount, winner]);

  const trackStyle: CSSProperties = {
    transform: running
      ? `translate3d(-${getReelLandingOffsetPx()}px, 0, 0)`
      : 'translate3d(0, 0, 0)',
    transitionDuration: `${durationMs}ms`,
    transitionTimingFunction: REEL_EASING,
  };

  return (
    <div
      className="roll-reel"
      style={getTierStyle(winner.tierId)}
      aria-hidden="true"
    >
      <div
        className={`roll-reel-track${running ? ' roll-reel-track-running' : ''}`}
        style={trackStyle}
      >
        {slots.map((slot) => (
          <span
            key={slot.key}
            className={`roll-reel-slot${
              slot.isWinner ? ' roll-reel-slot-winner' : ''
            }`}
            style={{ width: REEL_SLOT_WIDTH_PX, ...getTierStyle(slot.item.tierId) }}
          >
            {slot.item.name}
          </span>
        ))}
      </div>
      <span className="roll-reel-pointer" />
    </div>
  );
}
