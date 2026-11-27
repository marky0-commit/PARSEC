import { boosterRecipes } from '../data/boosters';
import type {
  ActiveBooster,
  BoosterEffect,
  BoosterId,
  SaveState,
} from '../types';

export interface ActiveBoosterBonuses {
  bonusLuckPercent: number;
  bonusRollSpeedPercent: number;
  bonusEnergyPercent: number;
}

const EMPTY_BOOSTER_BONUSES: ActiveBoosterBonuses = {
  bonusLuckPercent: 0,
  bonusRollSpeedPercent: 0,
  bonusEnergyPercent: 0,
};

/** Roll-count boosters expire on use; every other kind runs on a timestamp. */
export function isTimedEffect(effect: BoosterEffect): boolean {
  return effect.kind !== 'luck';
}

export function isBoosterActive(
  effect: BoosterEffect,
  active: ActiveBooster | undefined,
  now: number,
): boolean {
  if (!active) {
    return false;
  }

  return isTimedEffect(effect)
    ? active.kind === 'timed' && active.expiresAt > now
    : active.kind === 'rolls' && active.remainingRolls > 0;
}

/**
 * O(number of booster types) — the catalog is tiny and stored as fixed keys, so
 * this stays a constant-time lookup per active effect on every roll/tick.
 */
export function getActiveBoosterBonuses(
  activeBoosters: SaveState['activeBoosters'],
  now: number,
): ActiveBoosterBonuses {
  const bonuses: ActiveBoosterBonuses = { ...EMPTY_BOOSTER_BONUSES };

  for (const recipe of boosterRecipes) {
    const active = activeBoosters[recipe.id];
    if (!active) {
      continue;
    }

    switch (recipe.effect.kind) {
      case 'luck':
        if (active.kind === 'rolls' && active.remainingRolls > 0) {
          bonuses.bonusLuckPercent += recipe.effect.bonusLuckPercent;
        }
        break;
      case 'rollSpeed':
        if (active.kind === 'timed' && active.expiresAt > now) {
          bonuses.bonusRollSpeedPercent +=
            recipe.effect.bonusRollSpeedPercent;
        }
        break;
      case 'energy':
        if (active.kind === 'timed' && active.expiresAt > now) {
          bonuses.bonusEnergyPercent += recipe.effect.bonusEnergyPercent;
        }
        break;
    }
  }

  return bonuses;
}

export function advanceActiveBoosters(
  activeBoosters: SaveState['activeBoosters'],
  now: number,
): SaveState['activeBoosters'] {
  const next: Partial<Record<BoosterId, ActiveBooster>> = {};

  for (const recipe of boosterRecipes) {
    const active = activeBoosters[recipe.id];
    if (!active) {
      continue;
    }

    if (isTimedEffect(recipe.effect)) {
      if (active.kind === 'timed' && active.expiresAt > now) {
        next[recipe.id] = active;
      }
      continue;
    }

    if (active.kind === 'rolls' && active.remainingRolls > 1) {
      next[recipe.id] = {
        kind: 'rolls',
        remainingRolls: active.remainingRolls - 1,
      };
    }
  }

  return next;
}

export function removeExpiredTimedBoosters(
  activeBoosters: SaveState['activeBoosters'],
  now: number,
): SaveState['activeBoosters'] {
  const next: Partial<Record<BoosterId, ActiveBooster>> = {};

  for (const recipe of boosterRecipes) {
    const active = activeBoosters[recipe.id];
    if (!active) {
      continue;
    }

    if (
      !isTimedEffect(recipe.effect) ||
      (active.kind === 'timed' && active.expiresAt > now)
    ) {
      next[recipe.id] = active;
    }
  }

  return next;
}

/** Earliest timed expiry, or `null` when no timed booster is running. */
export function getNextBoosterExpiry(
  activeBoosters: SaveState['activeBoosters'],
  now: number,
): number | null {
  let earliest: number | null = null;

  for (const recipe of boosterRecipes) {
    if (!isTimedEffect(recipe.effect)) {
      continue;
    }

    const active = activeBoosters[recipe.id];
    if (active?.kind !== 'timed' || active.expiresAt <= now) {
      continue;
    }

    earliest =
      earliest === null ? active.expiresAt : Math.min(earliest, active.expiresAt);
  }

  return earliest;
}
