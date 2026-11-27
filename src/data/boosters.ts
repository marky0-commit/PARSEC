import type { BoosterRecipe } from '../types';

export const boosterRecipes: readonly BoosterRecipe[] = [
  {
    id: 'stellar-focus',
    name: 'Stellar Focus',
    description: 'Gain +100% Luck for the next 50 rolls.',
    tierIds: ['earth', 'solar', 'galaxy'],
    itemCount: 10,
    energyCost: 150,
    effect: {
      kind: 'luck',
      bonusLuckPercent: 1,
      durationRolls: 50,
    },
  },
  {
    id: 'solar-quickening',
    name: 'Solar Quickening',
    description: 'Gain +30% Roll Speed for 90 seconds.',
    tierIds: ['earth', 'solar', 'galaxy'],
    itemCount: 20,
    energyCost: 200,
    effect: {
      kind: 'rollSpeed',
      bonusRollSpeedPercent: 0.3,
      durationMs: 90_000,
    },
  },
  {
    id: 'energy-siphon',
    name: 'Energy Siphon',
    description:
      'Gain +100% Energy from duplicate conversion and salvage for 120 seconds.',
    tierIds: ['solar', 'galaxy', 'extragalactic'],
    itemCount: 15,
    energyCost: 300,
    effect: {
      kind: 'energy',
      bonusEnergyPercent: 1,
      durationMs: 120_000,
    },
  },
];

const boostersById: ReadonlyMap<string, BoosterRecipe> = new Map(
  boosterRecipes.map((booster) => [booster.id, booster]),
);

export function getBoosterRecipe(
  boosterId: string,
): BoosterRecipe | undefined {
  return boostersById.get(boosterId);
}
