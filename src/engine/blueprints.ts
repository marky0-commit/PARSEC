import { getBlueprint } from '../data/blueprints';
import { formatCompactNumber } from './format';
import { consumeRequirements } from './synthesis';
import { buildDuplicateCounts } from './vault';
import type { BlueprintBonuses, SaveState } from '../types';

const EMPTY_BLUEPRINT_BONUSES: BlueprintBonuses = {
  bonusLuckPercent: 0,
  bonusRollSpeedPercent: 0,
  energyGainPercent: 0,
  duplicateEnergyPercent: 0,
  starlightPercent: 0,
};

/**
 * Cache keyed by the unlocked Blueprint id set. A completed Blueprint changes
 * the key, so the aggregate is only recomputed when one is crafted (or cleared
 * by Big Crunch) — never during a roll, tick or frame.
 */
const bonusCache = new Map<string, BlueprintBonuses>();
const MAX_CACHE_ENTRIES = 128;

export function getBlueprintBonuses(
  unlockedBlueprints: readonly string[],
): BlueprintBonuses {
  if (unlockedBlueprints.length === 0) {
    return EMPTY_BLUEPRINT_BONUSES;
  }

  const key = [...unlockedBlueprints].sort().join('|');
  const cached = bonusCache.get(key);
  if (cached) {
    return cached;
  }

  const bonuses: BlueprintBonuses = { ...EMPTY_BLUEPRINT_BONUSES };

  for (const blueprintId of unlockedBlueprints) {
    const blueprint = getBlueprint(blueprintId);
    if (!blueprint) {
      continue;
    }

    switch (blueprint.bonus.kind) {
      case 'luck':
        bonuses.bonusLuckPercent += blueprint.bonus.percent;
        break;
      case 'rollSpeed':
        bonuses.bonusRollSpeedPercent += blueprint.bonus.percent;
        break;
      case 'energyGain':
        bonuses.energyGainPercent += blueprint.bonus.percent;
        break;
      case 'duplicateEnergy':
        bonuses.duplicateEnergyPercent += blueprint.bonus.percent;
        break;
      case 'starlight':
        bonuses.starlightPercent += blueprint.bonus.percent;
        break;
    }
  }

  if (bonusCache.size >= MAX_CACHE_ENTRIES) {
    bonusCache.clear();
  }
  bonusCache.set(key, bonuses);

  return bonuses;
}

/**
 * Crafts a Blueprint exactly once. Ingredients and Energy are consumed, and the
 * `duplicateCounts` mirror is rebuilt because ingredient stacks shrink.
 */
export function craftBlueprint(
  state: SaveState,
  blueprintId: string,
): SaveState {
  const blueprint = getBlueprint(blueprintId);
  if (!blueprint) {
    throw new Error(`Unknown Blueprint "${blueprintId}".`);
  }
  if (state.unlockedBlueprints.includes(blueprintId)) {
    throw new Error(`${blueprint.name} has already been unlocked.`);
  }
  if (state.energy < blueprint.energyCost) {
    throw new Error(
      `${blueprint.name} requires ${formatCompactNumber(blueprint.energyCost)} Energy.`,
    );
  }

  const inventory = consumeRequirements(state.inventory, blueprint.requirements);
  if (!inventory) {
    throw new Error(`Not enough items to unlock ${blueprint.name}.`);
  }

  return {
    ...state,
    inventory,
    duplicateCounts: buildDuplicateCounts(inventory),
    energy: state.energy - blueprint.energyCost,
    unlockedBlueprints: [...state.unlockedBlueprints, blueprintId],
  };
}
