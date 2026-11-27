import { allItems, tiers } from './index';
import type {
  MilestoneDefinition,
  MilestoneStatus,
  SaveState,
} from '../types';
import { clampVaultCapacity } from '../engine/vault';

export const milestones: readonly MilestoneDefinition[] = [
  {
    id: 'rolls-100',
    name: 'Century of Observations',
    description: 'Complete 100 total rolls.',
    requirement: { kind: 'rolls', target: 100 },
    reward: {
      bonusLuckPercent: 0.03,
      bonusRollSpeedPercent: 0,
      vaultSlots: 0,
    },
  },
  {
    id: 'rolls-1000',
    name: 'Persistent Observer',
    description: 'Complete 1,000 total rolls.',
    requirement: { kind: 'rolls', target: 1_000 },
    reward: {
      bonusLuckPercent: 0.05,
      bonusRollSpeedPercent: 0,
      vaultSlots: 0,
    },
  },
  {
    id: 'solar-10',
    name: 'Solar Cartographer',
    description: 'Discover 10 distinct Solar System items.',
    requirement: { kind: 'tierDiscoveries', tierId: 'solar', target: 10 },
    reward: {
      bonusLuckPercent: 0,
      bonusRollSpeedPercent: 0.05,
      vaultSlots: 0,
    },
  },
  {
    id: 'galaxy-5',
    name: 'Galactic Surveyor',
    description: 'Discover 5 distinct Stars & Milky Way items.',
    requirement: { kind: 'tierDiscoveries', tierId: 'galaxy', target: 5 },
    reward: {
      bonusLuckPercent: 0,
      bonusRollSpeedPercent: 0,
      vaultSlots: 25,
    },
  },
  {
    id: 'cosmic-1',
    name: 'Cosmic Horizon',
    description: 'Discover a Cosmic Horizon item.',
    requirement: { kind: 'tierDiscoveries', tierId: 'cosmic', target: 1 },
    reward: {
      bonusLuckPercent: 0.05,
      bonusRollSpeedPercent: 0,
      vaultSlots: 0,
    },
  },
  {
    id: 'big-crunch-1',
    name: 'First Rebirth',
    description: 'Complete your first Big Crunch.',
    requirement: { kind: 'bigCrunches', target: 1 },
    reward: {
      bonusLuckPercent: 0,
      bonusRollSpeedPercent: 0.05,
      vaultSlots: 0,
    },
  },
  {
    id: 'codex-25',
    name: 'Quarter Catalogued',
    description: 'Complete 25% of the Codex.',
    requirement: { kind: 'codexPercent', percent: 25 },
    reward: {
      bonusLuckPercent: 0.03,
      bonusRollSpeedPercent: 0,
      vaultSlots: 0,
    },
  },
  {
    id: 'codex-50',
    name: 'Half Catalogued',
    description: 'Complete 50% of the Codex.',
    requirement: { kind: 'codexPercent', percent: 50 },
    reward: {
      bonusLuckPercent: 0,
      bonusRollSpeedPercent: 0,
      vaultSlots: 25,
    },
  },
  {
    id: 'codex-100',
    name: 'Complete Catalog',
    description: 'Discover every item in the Codex.',
    requirement: { kind: 'codexPercent', percent: 100 },
    reward: {
      bonusLuckPercent: 0,
      bonusRollSpeedPercent: 0.1,
      vaultSlots: 50,
    },
  },
];

const milestonesById = new Map(
  milestones.map((milestone) => [milestone.id, milestone]),
);

function getCodexCount(state: SaveState): number {
  return tiers.reduce(
    (total, tier) => total + state.tierDiscoveryCounts[tier.id],
    0,
  );
}

function getProgress(
  state: SaveState,
  milestone: MilestoneDefinition,
): { progress: number; target: number } {
  const { requirement } = milestone;
  if (requirement.kind === 'rolls') {
    return { progress: state.rollCount, target: requirement.target };
  }
  if (requirement.kind === 'tierDiscoveries') {
    return {
      progress: state.tierDiscoveryCounts[requirement.tierId],
      target: requirement.target,
    };
  }
  if (requirement.kind === 'bigCrunches') {
    return { progress: state.bigCrunchCount, target: requirement.target };
  }

  return {
    progress: getCodexCount(state),
    target: Math.ceil((allItems.length * requirement.percent) / 100),
  };
}

export function getMilestoneStatuses(
  state: SaveState,
): MilestoneStatus[] {
  const unlocked = new Set(state.unlockedMilestoneIds);
  return milestones.map((milestone) => ({
    ...milestone,
    ...getProgress(state, milestone),
    unlocked: unlocked.has(milestone.id),
  }));
}

export function unlockEligibleMilestones(state: SaveState): SaveState {
  const unlocked = new Set(state.unlockedMilestoneIds);
  const newlyUnlocked = getMilestoneStatuses(state).filter(
    (milestone) => !unlocked.has(milestone.id) && milestone.progress >= milestone.target,
  );
  if (newlyUnlocked.length === 0) {
    return state;
  }

  const unlockedMilestoneIds = [
    ...state.unlockedMilestoneIds,
    ...newlyUnlocked.map((milestone) => milestone.id),
  ];
  const vaultSlotsEarned = newlyUnlocked.reduce(
    (total, milestone) => total + milestone.reward.vaultSlots,
    0,
  );

  // Capacity is unbounded (up to the safe-integer ceiling now enforced by
  // `clampVaultCapacity`); milestone slots are free capacity on top of whatever
  // the player has already purchased.
  return {
    ...state,
    unlockedMilestoneIds,
    vaultCapacity: clampVaultCapacity(state.vaultCapacity + vaultSlotsEarned),
  };
}

export function getMilestoneBonuses(
  state: Pick<SaveState, 'unlockedMilestoneIds'>,
): { bonusLuckPercent: number; bonusRollSpeedPercent: number; vaultSlots: number } {
  return state.unlockedMilestoneIds.reduce(
    (bonuses, id) => {
      const milestone = milestonesById.get(id);
      if (!milestone) {
        return bonuses;
      }

      return {
        bonusLuckPercent:
          bonuses.bonusLuckPercent + milestone.reward.bonusLuckPercent,
        bonusRollSpeedPercent:
          bonuses.bonusRollSpeedPercent +
          milestone.reward.bonusRollSpeedPercent,
        vaultSlots: bonuses.vaultSlots + milestone.reward.vaultSlots,
      };
    },
    { bonusLuckPercent: 0, bonusRollSpeedPercent: 0, vaultSlots: 0 },
  );
}

/**
 * Free capacity granted by unlocked Milestones. `getVaultExpansionLevel`
 * subtracts this so milestone slots never advance the paid upgrade level.
 */
export function getMilestoneVaultSlots(
  state: Pick<SaveState, 'unlockedMilestoneIds'>,
): number {
  return getMilestoneBonuses(state).vaultSlots;
}

export function getHighestDiscoveredTierRank(
  tierDiscoveryCounts: SaveState['tierDiscoveryCounts'],
): number {
  for (let index = tiers.length - 1; index >= 0; index -= 1) {
    const tierId = tiers[index].id;
    if (tierDiscoveryCounts[tierId] > 0) {
      return index + 1;
    }
  }
  return 0;
}
