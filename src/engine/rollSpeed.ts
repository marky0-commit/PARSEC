import { getEquippedRigBonuses } from '../data/recipes';
import { getMilestoneBonuses } from '../data/milestones';
import { getActiveBoosterBonuses } from './boosters';
import { getBlueprintBonuses } from './blueprints';
import type { SaveState } from '../types';

/**
 * Roll cadence model.
 *
 * The cooldown is the *gate*: no roll may start until it expires. It is tuned so
 * one cycle = reel + read beat, i.e. the strip always lands well before the
 * button reopens (see `REEL_SETTLE_BEAT_MS` in `reel.ts`), which is what makes
 * the loop read as a rhythm instead of a stutter.
 *
 *   1250 ms  no upgrades   −  780 ms reel  −  470 ms read beat
 *    750 ms  rig only     −  630 ms reel  −  120 ms read beat
 *    463 ms  full stack   −  343 ms reel  −  120 ms read beat
 *
 * 1250 ms is 48 rolls/min at base: snappy enough to feel responsive, slow
 * enough that the reel (62% of the cycle) is always seen in full. The 440 ms
 * floor is a safety net that sits just under the full stack (rig −500 ms, then
 * ÷1.62 from the Solar Quickening booster + Chrono Drive blueprint + milestone
 * rewards = 463 ms), so no bonus is ever silently wasted.
 */
export const BASE_ROLL_COOLDOWN_MS = 1_250;
export const MIN_ROLL_COOLDOWN_MS = 440;

/**
 * O(1): two recipe lookups, three booster entries, a cached blueprint aggregate
 * and a short milestone list. Never walks the item catalog, so it is safe to
 * call once per render / per offline-progress load.
 */
export function getRollCooldownMs(
  state: SaveState | null,
  now = Date.now(),
): number {
  if (!state) {
    return BASE_ROLL_COOLDOWN_MS;
  }

  const rigBonuses = getEquippedRigBonuses(state);
  const boosterBonuses = getActiveBoosterBonuses(state.activeBoosters, now);
  const blueprintBonuses = getBlueprintBonuses(state.unlockedBlueprints);
  const milestoneBonuses = getMilestoneBonuses(state);
  const rigCooldown = Math.max(
    MIN_ROLL_COOLDOWN_MS,
    BASE_ROLL_COOLDOWN_MS - rigBonuses.rollCooldownReductionMs,
  );

  return Math.max(
    MIN_ROLL_COOLDOWN_MS,
    Math.round(
      rigCooldown /
        (1 +
          boosterBonuses.bonusRollSpeedPercent +
          blueprintBonuses.bonusRollSpeedPercent +
          milestoneBonuses.bonusRollSpeedPercent),
    ),
  );
}
