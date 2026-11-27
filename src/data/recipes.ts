import type { RigRecipe, SaveState } from '../types';

export const recipes: readonly RigRecipe[] = [
  {
    id: 'quartz-conduit',
    name: 'Quartz Conduit',
    description: 'A focused mineral lattice that modestly improves luck.',
    slot: 'conduit',
    requirements: {
      kind: 'specific',
      items: {
        'earth-quartz-crystal': 2,
        'earth-bismuth-crystal': 1,
      },
    },
    bonusLuckPercent: 0.05,
    rollCooldownReductionMs: 100,
  },
  {
    id: 'solar-wind-conduit',
    name: 'Solar Wind Conduit',
    description: 'A tier-forged channel that increases luck and roll speed.',
    slot: 'conduit',
    requirements: {
      kind: 'tier',
      tierId: 'solar',
      count: 5,
    },
    bonusLuckPercent: 0.1,
    rollCooldownReductionMs: 200,
  },
  {
    id: 'europa-lens',
    name: 'Europa Lens',
    description: 'A paired icy-world study that sharpens cosmic perception.',
    slot: 'lens',
    requirements: {
      kind: 'specific',
      items: {
        'solar-europa-subsurface-ocean': 1,
        'solar-titan-methane-lakes': 1,
      },
    },
    bonusLuckPercent: 0.12,
    rollCooldownReductionMs: 100,
  },
  {
    id: 'stellar-survey-lens',
    name: 'Stellar Survey Lens',
    description: 'A tier-forged optic calibrated to stars and stellar remnants.',
    slot: 'lens',
    requirements: {
      kind: 'tier',
      tierId: 'galaxy',
      count: 3,
    },
    bonusLuckPercent: 0.15,
    rollCooldownReductionMs: 300,
  },
];

const recipesById = new Map(recipes.map((recipe) => [recipe.id, recipe]));

export function getRecipe(recipeId: string): RigRecipe | undefined {
  return recipesById.get(recipeId);
}

export function getEquippedRigBonuses(
  state: Pick<SaveState, 'equippedConduitId' | 'equippedLensId'>,
): Pick<RigRecipe, 'bonusLuckPercent' | 'rollCooldownReductionMs'> {
  const conduit = state.equippedConduitId
    ? getRecipe(state.equippedConduitId)
    : undefined;
  const lens = state.equippedLensId
    ? getRecipe(state.equippedLensId)
    : undefined;

  return {
    bonusLuckPercent:
      (conduit?.bonusLuckPercent ?? 0) + (lens?.bonusLuckPercent ?? 0),
    rollCooldownReductionMs:
      (conduit?.rollCooldownReductionMs ?? 0) +
      (lens?.rollCooldownReductionMs ?? 0),
  };
}
