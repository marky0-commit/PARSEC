import { getItem, tiers } from '../data';
import { getStarlightUpgrade } from '../data/starlightUpgrades';
import {
  getHighestDiscoveredTierRank,
  unlockEligibleMilestones,
} from '../data/milestones';
import { getBlueprintBonuses } from './blueprints';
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

export function getStarlightBonuses(
  state: Pick<SaveState, 'totalStarlightEarned' | 'starlightUpgradeIds'>,
): StarlightBonuses {
  const bonuses = {
    luckMultiplier: 1 + state.totalStarlightEarned * 0.02,
    energyGainMultiplier: 1 + state.totalStarlightEarned * 0.02,
  };

  for (const upgradeId of state.starlightUpgradeIds) {
    const upgrade = getStarlightUpgrade(upgradeId);
    if (!upgrade) {
      continue;
    }

    bonuses.luckMultiplier *= 1 + upgrade.luckMultiplierBonus;
    bonuses.energyGainMultiplier *= 1 + upgrade.energyGainMultiplierBonus;
  }

  return bonuses;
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
  const starlightGained =
    highestTierRank === 0
      ? 0
      : Math.max(
          1,
          Math.floor(
            (((state.energy + weightedItemValue) * highestTierRank) / 100) *
              starlightMultiplier,
          ),
        );

  return {
    highestTierRank,
    energySacrificed: state.energy,
    itemCountSacrificed,
    weightedItemValue,
    starlightGained,
  };
}

export function performBigCrunch(state: SaveState): SaveState {
  const preview = calculateBigCrunchPreview(state);
  if (preview.highestTierRank < 5) {
    throw new Error(
      'Big Crunch unlocks after discovering a Tier 5 Cosmic Horizon item.',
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
    craftedRecipeIds: [],
    unlockedBlueprints: [],
    equippedConduitId: null,
    equippedLensId: null,
    bigCrunchCount: state.bigCrunchCount + 1,
    starlight,
    totalStarlightEarned,
  };

  return unlockEligibleMilestones(rebornState);
}

export function purchaseStarlightUpgrade(
  state: SaveState,
  upgradeId: string,
): SaveState {
  const upgrade = getStarlightUpgrade(upgradeId);
  if (!upgrade) {
    throw new Error(`Unknown Starlight upgrade "${upgradeId}".`);
  }
  if (state.starlightUpgradeIds.includes(upgradeId)) {
    throw new Error(`${upgrade.name} has already been purchased.`);
  }
  if (state.totalStarlightEarned < upgrade.unlockAtTotalStarlight) {
    throw new Error(
      `${upgrade.name} unlocks after earning ${upgrade.unlockAtTotalStarlight} total Starlight.`,
    );
  }
  if (state.starlight < upgrade.cost) {
    throw new Error(`${upgrade.name} costs ${upgrade.cost} Starlight.`);
  }

  return {
    ...state,
    starlight: state.starlight - upgrade.cost,
    starlightUpgradeIds: [...state.starlightUpgradeIds, upgradeId],
  };
}
