import type { StarlightUpgrade } from '../types';

export const starlightUpgrades: readonly StarlightUpgrade[] = [
  {
    id: 'starlight-lens',
    name: 'Starlight Lens',
    description: 'Permanently increases multiplicative Luck by 25%.',
    cost: 10,
    unlockAtTotalStarlight: 10,
    luckMultiplierBonus: 0.25,
    energyGainMultiplierBonus: 0,
  },
  {
    id: 'nebular-reservoir',
    name: 'Nebular Reservoir',
    description: 'Permanently increases Energy gain by 25%.',
    cost: 25,
    unlockAtTotalStarlight: 25,
    luckMultiplierBonus: 0,
    energyGainMultiplierBonus: 0.25,
  },
  {
    id: 'cosmic-convergence',
    name: 'Cosmic Convergence',
    description: 'Permanently increases multiplicative Luck and Energy gain by 50%.',
    cost: 60,
    unlockAtTotalStarlight: 60,
    luckMultiplierBonus: 0.5,
    energyGainMultiplierBonus: 0.5,
  },
];

const upgradesById: ReadonlyMap<string, StarlightUpgrade> = new Map(
  starlightUpgrades.map((upgrade) => [upgrade.id, upgrade]),
);

export function getStarlightUpgrade(
  upgradeId: string,
): StarlightUpgrade | undefined {
  return upgradesById.get(upgradeId);
}
