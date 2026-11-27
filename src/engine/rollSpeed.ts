import { getMilestoneBonuses } from '../data/milestones';
import { getActiveBoosterBonuses } from './boosters';
import { getRollSpeedMultiplier } from './starlight';
import {
  getReelDurationMs,
  REEL_BASE_DURATION_MS,
  REEL_SETTLE_BEAT_MS,
} from './reel';
import type { SaveState } from '../types';

/**
 * Roll cadence model.
 *
 * The cooldown is the *gate*: no roll may start until it expires, and it is
 * measured from the start of the previous spin. One cycle is
 *
 *   gate = reel + read beat     (base)
 *   gate = reel + settle beat   (floor, whatever bonuses are stacked)
 *
 * v1.0.0 baseline (reel 2000 ms): 2320 ms unupgraded, 2120 ms with any bonus —
 * a deliberately suspenseful ~2 s build-up, then a clean gap in which the reveal
 * chime rings out before the next spin. AUTO waits for the very same gate, so an
 * auto-spin is paced exactly like a hand-played one.
 *
 * The endgame Starlight Overdrive upgrade shortens the reel itself
 * (`getReelDurationMs(2 | 3 | 4)`), and *both* the base and the floor re-derive
 * from that duration:
 *
 *   | Speed | Reel  | Base gate | Floor | Cycle at the floor |
 *   | 1x    | 2000  | 2320      | 2120  | 2.12 s             |
 *   | 2x    | 1000  | 1160      | 1120  | 1.12 s             |
 *   | 3x    | 667   | 787       | 787   | 0.79 s             |
 *   | 4x    | 500   | 620       | 620   | 0.62 s             |
 *
 * The read beat scales with the reel (`BASE_ROLL_READ_BEAT_MS` at 1x, never less
 * than the settle beat), so the post-landing pause never dwarfs a fast spin. At
 * 3x/4x the floor *is* the base gate: the reel plus the settle beat is already
 * the fastest legal cycle, which is the documented rule — the Overdrive ladder is
 * the only lever left at that point, and no bonus can push a roll faster than its
 * own strip.
 *
 * The clamp happens *inside* this function so the live loop, the countdown bar,
 * the SEC/ROLL readout and offline progress can never disagree.
 */
export const BASE_ROLL_READ_BEAT_MS = 320;
export const BASE_ROLL_COOLDOWN_MS =
  REEL_BASE_DURATION_MS + BASE_ROLL_READ_BEAT_MS;
export const MIN_ROLL_COOLDOWN_MS =
  REEL_BASE_DURATION_MS + REEL_SETTLE_BEAT_MS;

export interface RollTiming {
  /** Strip length for the current speed multiplier (2000 / 1000 / 667 / 500 ms). */
  reelMs: number;
  /** Gate for the current speed multiplier — identical for manual and AUTO. */
  cooldownMs: number;
  /** 1 (baseline) … 4 (Starlight Overdrive level 3). */
  speedMultiplier: number;
}

/**
 * O(1): three booster entries, a short milestone list and the owned Starlight
 * levels. Never walks the item catalog, so it is safe to call once per render /
 * per offline-progress load.
 *
 * This is the single roll-cycle source for the whole app: the pacing loop, the
 * countdown bar, the SEC/ROLL readout, the reel and offline progress all read
 * it, so the rate you see is the rate you get.
 */
export function getRollTiming(
  state: SaveState | null,
  now = Date.now(),
): RollTiming {
  if (!state) {
    return {
      reelMs: REEL_BASE_DURATION_MS,
      cooldownMs: BASE_ROLL_COOLDOWN_MS,
      speedMultiplier: 1,
    };
  }

  const speedMultiplier = getRollSpeedMultiplier(state);
  const reelMs = getReelDurationMs(speedMultiplier);
  // Proportional to the reel so the beat never outstays a fast spin, floored at
  // the settle beat so the base gate can never fall below the floor.
  const readBeatMs = Math.max(
    REEL_SETTLE_BEAT_MS,
    Math.round(
      BASE_ROLL_READ_BEAT_MS * (reelMs / REEL_BASE_DURATION_MS),
    ),
  );
  const baseGateMs = reelMs + readBeatMs;
  const minGateMs = reelMs + REEL_SETTLE_BEAT_MS;

  const boosterBonuses = getActiveBoosterBonuses(state.activeBoosters, now);
  const milestoneBonuses = getMilestoneBonuses(state);

  return {
    reelMs,
    cooldownMs: Math.max(
      minGateMs,
      Math.round(
        baseGateMs /
          (1 +
            boosterBonuses.bonusRollSpeedPercent +
            milestoneBonuses.bonusRollSpeedPercent),
      ),
    ),
    speedMultiplier,
  };
}

export function getRollCooldownMs(
  state: SaveState | null,
  now = Date.now(),
): number {
  return getRollTiming(state, now).cooldownMs;
}


