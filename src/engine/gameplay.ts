import { tiers } from '../data';
import { getEquippedRigBonuses } from '../data/recipes';
import {
  getMilestoneBonuses,
  unlockEligibleMilestones,
} from '../data/milestones';
import { advanceActiveBoosters, getActiveBoosterBonuses } from './boosters';
import { getBlueprintBonuses } from './blueprints';
import {
  addEnergy,
  getDuplicateEnergyValue,
  getEnergyContext,
  getTierRank,
} from './economy';
import { getStarlightBonuses } from './starlight';
import { setDuplicateCount } from './vault';
import { roll } from './rngEngine';
import type {
  RollOutcome,
  SaveState,
  TierId,
} from '../types';

const tierById = new Map(tiers.map((tier) => [tier.id, tier]));

export interface AppliedRoll {
  state: SaveState;
  outcome: RollOutcome;
  isNewDiscovery: boolean;
}

export function applyRollToSave(
  state: SaveState,
  now: number,
  random: () => number = Math.random,
  anomalyMultipliers: Partial<Record<TierId, number>> = {},
): AppliedRoll {
  const rigBonuses = getEquippedRigBonuses(state);
  const boosterBonuses = getActiveBoosterBonuses(state.activeBoosters, now);
  const blueprintBonuses = getBlueprintBonuses(state.unlockedBlueprints);
  const milestoneBonuses = getMilestoneBonuses(state);
  const starlightBonuses = getStarlightBonuses(state);
  const outcome = roll(
    {
      ...state,
      bonusLuckPercent:
        state.bonusLuckPercent +
        rigBonuses.bonusLuckPercent +
        boosterBonuses.bonusLuckPercent +
        blueprintBonuses.bonusLuckPercent +
        milestoneBonuses.bonusLuckPercent,
    },
    random,
    anomalyMultipliers,
    starlightBonuses.luckMultiplier,
  );
  const duplicateCount = state.inventory[outcome.item.id] ?? 0;
  const salvageThreshold =
    state.autoSalvageThreshold === 'off'
      ? 0
      : Number(state.autoSalvageThreshold);
  const itemTierRank = getTierRank(outcome.item.tierId);
  const baseOdds = tierById.get(outcome.item.tierId)?.baseOdds;
  if (baseOdds === undefined) {
    throw new Error(`Missing tier definition for "${outcome.item.tierId}".`);
  }

  const shouldSalvage =
    duplicateCount > 0 && salvageThreshold > 0 && baseOdds < salvageThreshold;
  const inventory = { ...state.inventory };
  const isNewDiscovery = !state.discoveredItems[outcome.item.id];
  const discoveredItems = !isNewDiscovery
    ? state.discoveredItems
    : { ...state.discoveredItems, [outcome.item.id]: true as const };
  const tierDiscoveryCounts = isNewDiscovery
    ? {
        ...state.tierDiscoveryCounts,
        [outcome.item.tierId]:
          state.tierDiscoveryCounts[outcome.item.tierId] + 1,
      }
    : state.tierDiscoveryCounts;
  const tier2Pity = itemTierRank >= 2 ? 0 : state.pityRollsSinceTier2Plus + 1;
  const tier3Pity = itemTierRank >= 3 ? 0 : state.pityRollsSinceTier3Plus + 1;

  if (!shouldSalvage) {
    inventory[outcome.item.id] = duplicateCount + 1;
  }

  const nextState: SaveState = {
    ...state,
    rollCount: outcome.rollCount,
    inventory,
    discoveredItems,
    tierDiscoveryCounts,
    duplicateCounts: shouldSalvage
      ? state.duplicateCounts
      : setDuplicateCount(
          state.duplicateCounts,
          outcome.item.id,
          duplicateCount + 1,
        ),
    unviewedItemIds: isNewDiscovery
      ? [...state.unviewedItemIds, outcome.item.id]
      : state.unviewedItemIds,
    energy: addEnergy(
      state.energy,
      shouldSalvage
        ? getDuplicateEnergyValue(
            outcome.item.tierId,
            getEnergyContext(state, now),
          )
        : 0,
    ),
    pityRollsSinceTier2Plus: tier2Pity,
    pityRollsSinceTier3Plus: tier3Pity,
    activeBoosters: advanceActiveBoosters(state.activeBoosters, now),
    lastRoll: {
      itemId: outcome.item.id,
      rollCount: outcome.rollCount,
      isSurge: outcome.isSurge,
    },
  };

  return {
    outcome,
    isNewDiscovery,
    state: unlockEligibleMilestones(nextState),
  };
}
