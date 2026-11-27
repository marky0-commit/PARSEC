import { getBlueprint } from '../data/blueprints';
import { formatCompactNumber } from './format';
import type { BlueprintBonuses, SaveState } from '../types';

const EMPTY_BLUEPRINT_BONUSES: BlueprintBonuses = {
  bonusLuckPercent: 0,
  energyGainPercent: 0,
  starlightPercent: 0,
};

/**
 * Cache keyed by the unlocked Blueprint id set. A completed Blueprint changes
 * the key, so the aggregate is only recomputed when one is unlocked (or cleared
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

    for (const bonus of blueprint.bonuses) {
      switch (bonus.kind) {
        case 'luck':
          bonuses.bonusLuckPercent += bonus.percent;
          break;
        case 'energyGain':
          bonuses.energyGainPercent += bonus.percent;
          break;
        case 'starlight':
          bonuses.starlightPercent += bonus.percent;
          break;
      }
    }
  }

  if (bonusCache.size >= MAX_CACHE_ENTRIES) {
    bonusCache.clear();
  }
  bonusCache.set(key, bonuses);

  return bonuses;
}

/**
 * Unlocks a Blueprint exactly once, paid for with Energy alone.
 *
 * There is deliberately no ingredient step: no common or tier-wildcard item can
 * gate a passive, so a high-Luck endgame run can never be blocked by a missing
 * Earth drop. The price is re-validated here rather than trusted from the data
 * file — a non-integer or negative cost, a non-safe Energy balance or a
 * duplicate unlock all throw before any state is written, so a failed unlock is
 * atomic. The unlock list is cleared by `performBigCrunch`, never by anything
 * else.
 */
export function unlockBlueprint(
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
  if (
    !Number.isSafeInteger(blueprint.energyCost) ||
    blueprint.energyCost <= 0
  ) {
    throw new Error(`${blueprint.name} has an invalid Energy cost.`);
  }
  if (
    !Number.isSafeInteger(state.energy) ||
    state.energy < blueprint.energyCost
  ) {
    throw new Error(
      `${blueprint.name} requires ${formatCompactNumber(blueprint.energyCost)} Energy.`,
    );
  }

  return {
    ...state,
    energy: state.energy - blueprint.energyCost,
    unlockedBlueprints: [...state.unlockedBlueprints, blueprintId],
  };
}
