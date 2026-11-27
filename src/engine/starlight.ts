import { getItem, tiers } from '../data';
import { getStarlightUpgrade, starlightUpgrades } from '../data/starlightUpgrades';
import {
  getHighestDiscoveredTierRank,
  unlockEligibleMilestones,
} from '../data/milestones';
import { getBlueprintBonuses } from './blueprints';
import { REEL_MAX_SPEED_MULTIPLIER } from './reel';
import type {
  BigCrunchPreview,
  SaveState,
  StarlightBonuses,
  TierId,
} from '../types';

const tierValue: Readonly<Record<TierId, number>> = {
  earth: 1,
  solar: 2,
  galaxy: 3,
  extragalactic: 4,
  cosmic: 5,
};

/** Tier rank that unlocks the Crunch (Cosmic Horizon). */
const BIG_CRUNCH_UNLOCK_TIER_RANK = 5;

/**
 * A Crunch must pay at least this much Starlight. Below it the payout is `0` and
 * `performBigCrunch` refuses to fire, so an empty run can never be cashed in.
 */
export const BIG_CRUNCH_MIN_STARLIGHT = 1;

/**
 * Starlight a Crunch pays for one run's sacrifice value:
 * `floor(sacrificeValue × highestTierRank / 100 × starlightMultiplier)`.
 *
 * There is deliberately **no floor of 1**: since Tier 5 discovery persists across
 * Crunches, `max(1, …)` used to mint 1 Starlight from a vault holding `0 items ·
 * 0 Energy`, which made Big Crunch an infinite prestige loop. A run is now worth
 * exactly what it sacrifices — nothing sacrificed, nothing earned. Non-finite or
 * sub-threshold results clamp to `0` instead of rounding up.
 */
function getStarlightGained(
  sacrificeValue: number,
  highestTierRank: number,
  starlightMultiplier: number,
): number {
  if (!(sacrificeValue > 0) || !(highestTierRank > 0)) {
    return 0;
  }

  const raw = (sacrificeValue * highestTierRank * starlightMultiplier) / 100;
  if (!Number.isFinite(raw) || raw < BIG_CRUNCH_MIN_STARLIGHT) {
    return 0;
  }

  return Math.floor(raw);
}

/**
 * Smallest sacrifice value whose payout reaches `BIG_CRUNCH_MIN_STARLIGHT` at the
 * current rank and multiplier. The closed form is exact for the linear formula;
 * the short step-up loop only absorbs floating-point rounding, and the function
 * is monotonic, so it terminates within a step or two.
 */
function getRequiredSacrificeValue(
  highestTierRank: number,
  starlightMultiplier: number,
): number {
  if (!(highestTierRank > 0) || !(starlightMultiplier > 0)) {
    return 0;
  }

  let required = Math.max(
    1,
    Math.ceil(
      (BIG_CRUNCH_MIN_STARLIGHT * 100) / (highestTierRank * starlightMultiplier),
    ),
  );

  while (
    required < Number.MAX_SAFE_INTEGER &&
    getStarlightGained(required, highestTierRank, starlightMultiplier) <
      BIG_CRUNCH_MIN_STARLIGHT
  ) {
    required += 1;
  }

  return required;
}

/**
 * Owned rung of a leveled Starlight upgrade, clamped to the definition. Unknown
 * ids, non-integer values and out-of-range levels all read as `0`, so a damaged
 * or hand-edited save can never report a level the ladder does not define.
 */
export function getStarlightUpgradeLevel(
  state: Pick<SaveState, 'starlightUpgradeLevels'>,
  upgradeId: string,
): number {
  const upgrade = getStarlightUpgrade(upgradeId);
  if (!upgrade) {
    return 0;
  }

  const level = state.starlightUpgradeLevels[upgradeId];
  if (!Number.isSafeInteger(level) || level < 0) {
    return 0;
  }

  return Math.min(level, upgrade.levels.length);
}

/**
 * Reel speed multiplier owned by the save: `1` for every pre-Overdrive save,
 * then `2`/`3`/`4` as the endgame ladder is bought. Every ladder is scanned and
 * the highest owned rung wins, so a damage-edited multiplier-only upgrade can
 * never add to the reel speed. The result is clamped to
 * `REEL_MAX_SPEED_MULTIPLIER` (4) — the v1.0.0 cap — no matter what data or save
 * claims otherwise.
 */
export function getRollSpeedMultiplier(
  state: Pick<SaveState, 'starlightUpgradeLevels'>,
): number {
  let multiplier = 1;

  for (const upgrade of starlightUpgrades) {
    const level = getStarlightUpgradeLevel(state, upgrade.id);
    for (let index = 0; index < level; index += 1) {
      multiplier = Math.max(
        multiplier,
        upgrade.levels[index].rollSpeedMultiplier,
      );
    }
  }

  return Math.min(multiplier, REEL_MAX_SPEED_MULTIPLIER);
}

/**
 * Aggregates every owned Starlight ladder on top of the lifetime curve.
 *
 *   luck   = (1 + 0.02 × lifetimeStarlight) × Π(1 + rung.luckMultiplierBonus)
 *   energy = (1 + 0.02 × lifetimeStarlight) × Π(1 + rung.energyGainMultiplierBonus)
 *
 * Rungs are multiplicative, so 6 Lens rungs read ×1.06^6 (not +36%). The reel
 * multiplier comes from `getRollSpeedMultiplier` and is capped at 4×.
 */
export function getStarlightBonuses(
  state: Pick<SaveState, 'totalStarlightEarned' | 'starlightUpgradeLevels'>,
): StarlightBonuses {
  const lifetimeMultiplier = 1 + state.totalStarlightEarned * 0.02;
  let luckMultiplier = lifetimeMultiplier;
  let energyGainMultiplier = lifetimeMultiplier;

  for (const upgrade of starlightUpgrades) {
    const level = getStarlightUpgradeLevel(state, upgrade.id);
    for (let index = 0; index < level; index += 1) {
      const rung = upgrade.levels[index];
      luckMultiplier *= 1 + rung.luckMultiplierBonus;
      energyGainMultiplier *= 1 + rung.energyGainMultiplierBonus;
    }
  }

  return {
    luckMultiplier,
    energyGainMultiplier,
    rollSpeedMultiplier: getRollSpeedMultiplier(state),
  };
}

export function calculateBigCrunchPreview(
  state: Pick<
    SaveState,
    'energy' | 'inventory' | 'tierDiscoveryCounts' | 'unlockedBlueprints'
  >,
): BigCrunchPreview {
  const highestTierRank = getHighestDiscoveredTierRank(
    state.tierDiscoveryCounts,
  );
  const itemCountByTier = {
    earth: 0,
    solar: 0,
    galaxy: 0,
    extragalactic: 0,
    cosmic: 0,
  } satisfies Record<TierId, number>;

  for (const [itemId, count] of Object.entries(state.inventory)) {
    const tierId =
      getItem(itemId)?.tierId ??
      tiers.find((tier) => itemId.startsWith(`${tier.id}-`))?.id;
    if (tierId) {
      itemCountByTier[tierId] += count;
    }
  }

  const itemCountSacrificed = Object.values(itemCountByTier).reduce(
    (total, count) => total + count,
    0,
  );
  const weightedItemValue = tiers.reduce(
    (total, tier) =>
      total + itemCountByTier[tier.id] * tierValue[tier.id],
    0,
  );
  const starlightMultiplier =
    1 + getBlueprintBonuses(state.unlockedBlueprints).starlightPercent;
  const sacrificeValue = state.energy + weightedItemValue;
  const starlightGained = getStarlightGained(
    sacrificeValue,
    highestTierRank,
    starlightMultiplier,
  );
  const requiredSacrificeValue = getRequiredSacrificeValue(
    highestTierRank,
    starlightMultiplier,
  );
  // One predicate for the button, the handler and the engine guard: a Crunch
  // needs the Tier 5 unlock *and* at least `BIG_CRUNCH_MIN_STARLIGHT` on the
  // table, so an empty vault can never be cashed in for free Starlight.
  const unlocked = highestTierRank >= BIG_CRUNCH_UNLOCK_TIER_RANK;
  const eligible = unlocked && starlightGained >= BIG_CRUNCH_MIN_STARLIGHT;

  return {
    highestTierRank,
    energySacrificed: state.energy,
    itemCountSacrificed,
    weightedItemValue,
    sacrificeValue,
    starlightGained,
    requiredSacrificeValue,
    unlocked,
    eligible,
  };
}

export function performBigCrunch(state: SaveState): SaveState {
  const preview = calculateBigCrunchPreview(state);
  if (!preview.unlocked) {
    throw new Error(
      'Big Crunch unlocks after discovering a Tier 5 Cosmic Horizon item.',
    );
  }
  if (!preview.eligible) {
    // Hard guard, not just a disabled button: the payout is 0 here, so firing
    // would burn the vault for nothing — or, before the reward formula was
    // floored, mint a free Starlight per click on an empty save.
    throw new Error(
      `Big Crunch needs at least ${BIG_CRUNCH_MIN_STARLIGHT} Starlight of progress: sacrifice at least ${preview.requiredSacrificeValue} Energy plus item value in one run (this run sacrifices ${preview.sacrificeValue}).`,
    );
  }

  // Starlight is validated as a safe integer on load, so both counters share the
  // Energy ceiling instead of drifting past 2^53 − 1 over a very long run.
  const starlight = Math.min(
    Number.MAX_SAFE_INTEGER,
    state.starlight + preview.starlightGained,
  );
  const totalStarlightEarned = Math.min(
    Number.MAX_SAFE_INTEGER,
    state.totalStarlightEarned + preview.starlightGained,
  );

  const rebornState: SaveState = {
    ...state,
    inventory: {},
    duplicateCounts: {},
    energy: 0,
    // Passive Blueprints are per-run: the Crunch wipes them so every new run
    // re-earns Flux Harvester → Singularity Horizon Matrix with Energy.
    unlockedBlueprints: [],
    bigCrunchCount: state.bigCrunchCount + 1,
    starlight,
    totalStarlightEarned,
  };

  return unlockEligibleMilestones(rebornState);
}

/**
 * Buys the next rung of any leveled Starlight upgrade. Every ladder (the three
 * multiplier tracks and Overdrive) shares this one path:
 *
 * 1. unknown id → throw
 * 2. already at the last rung → "maximum level"
 * 3. Big Crunch gate (Overdrive only; 0 for the multiplier tracks)
 * 4. lifetime-Starlight gate
 * 5. Starlight bank
 *
 * Rungs are bought strictly in order, and this is the only writer of
 * `starlightUpgradeLevels`, so a stored level can never skip a rung or exceed the
 * data's length.
 */
export function purchaseStarlightUpgrade(
  state: SaveState,
  upgradeId: string,
): SaveState {
  const upgrade = getStarlightUpgrade(upgradeId);
  if (!upgrade) {
    throw new Error(`Unknown Starlight upgrade "${upgradeId}".`);
  }

  const ownedLevel = getStarlightUpgradeLevel(state, upgradeId);
  const nextLevel = upgrade.levels[ownedLevel];
  if (!nextLevel) {
    throw new Error(`${upgrade.name} is already at its maximum level.`);
  }
  if (state.bigCrunchCount < nextLevel.requiredBigCrunches) {
    throw new Error(
      `${upgrade.name} level ${ownedLevel + 1} unlocks after ${
        nextLevel.requiredBigCrunches
      } Big Crunches.`,
    );
  }
  if (state.totalStarlightEarned < nextLevel.unlockAtTotalStarlight) {
    throw new Error(
      `${upgrade.name} level ${ownedLevel + 1} unlocks after earning ${
        nextLevel.unlockAtTotalStarlight
      } total Starlight.`,
    );
  }
  if (state.starlight < nextLevel.cost) {
    throw new Error(
      `${upgrade.name} level ${ownedLevel + 1} costs ${
        nextLevel.cost
      } Starlight.`,
    );
  }

  return {
    ...state,
    starlight: state.starlight - nextLevel.cost,
    starlightUpgradeLevels: {
      ...state.starlightUpgradeLevels,
      [upgradeId]: ownedLevel + 1,
    },
  };
}
