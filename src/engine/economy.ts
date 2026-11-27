import { getItem } from '../data';
import { getActiveBoosterBonuses } from './boosters';
import { getBlueprintBonuses } from './blueprints';
import { getStarlightBonuses } from './starlight';
import {
  buildDuplicateCounts,
  getConvertibleDuplicates,
  setDuplicateCount,
} from './vault';
import type { SaveState, TierId } from '../types';

const tierIndexById: Readonly<Record<TierId, number>> = {
  earth: 0,
  solar: 1,
  galaxy: 2,
  extragalactic: 3,
  cosmic: 4,
};

/** 1-based rarity rank of a tier, used by the duplicate Energy formula. */
export function getTierRank(tierId: TierId): number {
  return tierIndexById[tierId] + 1;
}

export interface EnergyContext {
  /** Lifetime / Starlight energy multiplier (already multiplicative). */
  starlightMultiplier: number;
  /** Additive percent from Blueprints and active Energy-Siphon boosters. */
  bonusPercent: number;
}

/**
 * Everything the duplicate Energy formula needs, aggregated once per action.
 * Blueprint bonuses resolve through a cache keyed by the unlocked id set.
 */
export function getEnergyContext(
  state: SaveState,
  now = Date.now(),
): EnergyContext {
  const blueprintBonuses = getBlueprintBonuses(state.unlockedBlueprints);
  const boosterBonuses = getActiveBoosterBonuses(state.activeBoosters, now);

  return {
    starlightMultiplier: getStarlightBonuses(state).energyGainMultiplier,
    bonusPercent:
      blueprintBonuses.energyGainPercent +
      blueprintBonuses.duplicateEnergyPercent +
      boosterBonuses.bonusEnergyPercent,
  };
}

/**
 * Single-duplicate payout. Deliberately the one and only implementation: the
 * spin auto-salvage and the Vault conversion both call it so payouts match.
 */
export function getDuplicateEnergyValue(
  tierId: TierId,
  context: EnergyContext,
): number {
  return Math.max(
    1,
    Math.floor(
      getTierRank(tierId) *
        context.starlightMultiplier *
        (1 + context.bonusPercent),
    ),
  );
}

export interface DuplicateConversion {
  state: SaveState;
  converted: number;
  energy: number;
}

/**
 * Copies removed from the Vault by `salvageItemStack`, which may include the
 * base copy — the difference between "convert duplicates" and "salvage stack".
 */
export interface StackSalvage {
  state: SaveState;
  salvaged: number;
  energy: number;
}

/** Energy from converting `owned` copies of one stack, clamped to safe range. */
export function getStackEnergyValue(
  tierId: TierId,
  owned: number,
  context: EnergyContext,
): number {
  if (!Number.isSafeInteger(owned) || owned < 1) {
    return 0;
  }

  return Math.min(
    Number.MAX_SAFE_INTEGER,
    owned * getDuplicateEnergyValue(tierId, context),
  );
}

/**
 * Adds Energy without ever leaving the safe-integer range.
 *
 * Exported so the roll loop (`applyRollToSave`) shares the same ceiling as the
 * Vault conversions: `SaveState.energy` must always pass `isValidSaveState`,
 * otherwise a session that drifted past 2^53 − 1 would be unloadable.
 */
export function addEnergy(current: number, gain: number): number {
  return Math.min(Number.MAX_SAFE_INTEGER, current + gain);
}

/**
 * Converts `amount` duplicates of one stack into Energy. The base copy stays
 * locked, so at most `owned - 1` can be converted.
 */
export function convertDuplicateItems(
  state: SaveState,
  itemId: string,
  amount: number,
  now = Date.now(),
): DuplicateConversion {
  const item = getItem(itemId);
  if (!item) {
    throw new Error(`Unknown catalog item "${itemId}".`);
  }

  const owned = state.inventory[itemId] ?? 0;
  const available = getConvertibleDuplicates(owned);
  if (available < 1) {
    throw new Error(`${item.name} has no convertible duplicates.`);
  }
  if (!Number.isSafeInteger(amount) || amount < 1) {
    throw new Error('Convert at least one duplicate.');
  }

  const converted = Math.min(amount, available);
  const energy =
    converted * getDuplicateEnergyValue(item.tierId, getEnergyContext(state, now));
  const remainingOwned = owned - converted;

  return {
    converted,
    energy,
    state: {
      ...state,
      inventory: { ...state.inventory, [itemId]: remainingOwned },
      energy: addEnergy(state.energy, energy),
      duplicateCounts: setDuplicateCount(
        state.duplicateCounts,
        itemId,
        remainingOwned,
      ),
    },
  };
}

/**
 * Converts every convertible duplicate in the Vault in a single O(stacks) pass
 * and pays out with the same per-duplicate formula as the spin auto-salvage.
 */
export function convertAllDuplicates(
  state: SaveState,
  now = Date.now(),
): DuplicateConversion {
  const context = getEnergyContext(state, now);
  const inventory: Record<string, number> = {};
  let converted = 0;
  let energy = 0;

  for (const [itemId, owned] of Object.entries(state.inventory)) {
    const duplicates = getConvertibleDuplicates(owned);
    const item = duplicates > 0 ? getItem(itemId) : undefined;
    if (!item) {
      inventory[itemId] = owned;
      continue;
    }

    converted += duplicates;
    energy += duplicates * getDuplicateEnergyValue(item.tierId, context);
    inventory[itemId] = owned - duplicates;
  }

  if (converted === 0) {
    throw new Error('There are no convertible duplicates in the Vault.');
  }

  return {
    converted,
    energy,
    state: {
      ...state,
      inventory,
      energy: addEnergy(state.energy, energy),
      duplicateCounts: buildDuplicateCounts(inventory),
    },
  };
}

/**
 * Converts an entire stack — base copy included — into Energy and removes the
 * key from `inventory`, so its Vault slot is free on the next `buildVaultView`.
 *
 * Discovery history is deliberately untouched: `discoveredItems` and
 * `tierDiscoveryCounts` keep the item in the Codex forever, which is why a
 * salvaged item never "re-locks" or drops the catalog percentage. The stack is
 * also dropped from `unviewedItemIds` so a NEW badge can never point at a row
 * that no longer exists.
 */
export function salvageItemStack(
  state: SaveState,
  itemId: string,
  now = Date.now(),
): StackSalvage {
  const item = getItem(itemId);
  if (!item) {
    throw new Error(`Unknown catalog item "${itemId}".`);
  }

  const owned = state.inventory[itemId] ?? 0;
  if (!Number.isSafeInteger(owned) || owned < 1) {
    throw new Error(`${item.name} is no longer in the Vault.`);
  }

  const energy = getStackEnergyValue(
    item.tierId,
    owned,
    getEnergyContext(state, now),
  );
  const inventory = { ...state.inventory };
  delete inventory[itemId];

  const duplicateCounts = { ...state.duplicateCounts };
  delete duplicateCounts[itemId];

  return {
    salvaged: owned,
    energy,
    state: {
      ...state,
      inventory,
      duplicateCounts,
      energy: addEnergy(state.energy, energy),
      unviewedItemIds: state.unviewedItemIds.filter((id) => id !== itemId),
    },
  };
}
