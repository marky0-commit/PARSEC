import { allItems, tiers } from '../data';
import {
  getDuplicateEnergyValue,
  getEnergyContext,
  getStackEnergyValue,
  getTierRank,
} from './economy';
import { getConvertibleCopies, getConvertibleDuplicates } from './vault';
import type {
  CosmicItem,
  SaveState,
  SortDirection,
  VaultQuickFilter,
  VaultSortMode,
  VaultSortPreferences,
} from '../types';

export interface VaultEntry {
  item: CosmicItem;
  owned: number;
  duplicates: number;
  /** Energy paid if every convertible duplicate in this stack is converted. */
  duplicateEnergy: number;
  /** Energy paid if the whole stack (base copy included) is salvaged. */
  stackEnergy: number;
  tierRank: number;
  /** Position in the discovery order (higher = discovered more recently). */
  discoveryRank: number;
  isNew: boolean;
  catalogIndex: number;
}

export interface VaultView {
  entries: VaultEntry[];
  /** Distinct stacks stored in the Vault (Vault capacity usage). */
  totalStacks: number;
  /** Sum of every owned count, across all stacks. */
  totalOwned: number;
  /** Convertible duplicates across the whole Vault (Convert All preview). */
  totalDuplicates: number;
  totalDuplicateEnergy: number;
}

export const DEFAULT_VAULT_SORT_PREFERENCES: VaultSortPreferences = {
  mode: 'rarity',
  direction: 'desc',
  quickFilter: 'all',
  tierFilter: 'all',
};

const SORT_MODES: readonly VaultSortMode[] = [
  'rarity',
  'amount',
  'recent',
  'name',
];
const DIRECTIONS: readonly SortDirection[] = ['asc', 'desc'];
const QUICK_FILTERS: readonly VaultQuickFilter[] = [
  'all',
  'duplicates',
  'new',
];
const tierNamesById: ReadonlyMap<string, string> = new Map(
  tiers.map((tier) => [tier.id, tier.name]),
);

/** Rarity, amount and recency read best high-first; names read A→Z first. */
export function getDefaultSortDirection(mode: VaultSortMode): SortDirection {
  return mode === 'name' ? 'asc' : 'desc';
}

function compareByMode(
  a: VaultEntry,
  b: VaultEntry,
  mode: VaultSortMode,
): number {
  switch (mode) {
    case 'rarity':
      return a.tierRank - b.tierRank;
    case 'amount':
      return a.owned - b.owned || a.duplicates - b.duplicates;
    case 'recent':
      return a.discoveryRank - b.discoveryRank;
    case 'name':
      return a.item.name.localeCompare(b.item.name);
  }
}

/**
 * Builds the sorted + filtered Vault view in a single O(items) pass plus one
 * O(visible log visible) sort. It is only called when the Vault opens or its
 * controls / inventory change — never from a per-tick or per-frame loop.
 */
export function buildVaultView(
  state: SaveState,
  preferences: VaultSortPreferences,
  search: string,
  now = Date.now(),
): VaultView {
  const energyContext = getEnergyContext(state, now);

  // `discoveredItems` preserves insertion order, so key order is discovery
  // order and needs no extra persisted timestamp field.
  const discoveryRanks = new Map<string, number>();
  let rank = 0;
  for (const itemId of Object.keys(state.discoveredItems)) {
    discoveryRanks.set(itemId, rank);
    rank += 1;
  }

  const unviewedIds = new Set(state.unviewedItemIds);
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const entries: VaultEntry[] = [];
  let totalOwned = 0;
  let totalDuplicates = 0;
  let totalDuplicateEnergy = 0;

  allItems.forEach((item, catalogIndex) => {
    const owned = state.inventory[item.id] ?? 0;
    if (owned <= 0) {
      return;
    }

    const duplicates = getConvertibleDuplicates(owned);
    const duplicateEnergy =
      duplicates > 0
        ? duplicates * getDuplicateEnergyValue(item.tierId, energyContext)
        : 0;

    totalOwned += owned;
    totalDuplicates += duplicates;
    totalDuplicateEnergy += duplicateEnergy;

    entries.push({
      item,
      owned,
      duplicates,
      duplicateEnergy,
      stackEnergy: getStackEnergyValue(
        item.tierId,
        getConvertibleCopies(owned),
        energyContext,
      ),
      tierRank: getTierRank(item.tierId),
      discoveryRank: discoveryRanks.get(item.id) ?? -1,
      isNew: unviewedIds.has(item.id),
      catalogIndex,
    });
  });

  const filtered = entries.filter((entry) => {
    if (preferences.quickFilter === 'duplicates' && entry.duplicates === 0) {
      return false;
    }
    if (preferences.quickFilter === 'new' && !entry.isNew) {
      return false;
    }
    if (
      preferences.tierFilter !== 'all' &&
      entry.item.tierId !== preferences.tierFilter
    ) {
      return false;
    }
    if (!normalizedSearch) {
      return true;
    }

    const tierName = tierNamesById.get(entry.item.tierId) ?? '';
    return `${entry.item.name} ${entry.item.scale} ${entry.item.description} ${tierName}`
      .toLocaleLowerCase()
      .includes(normalizedSearch);
  });

  const directionMultiplier = preferences.direction === 'desc' ? -1 : 1;
  filtered.sort((a, b) => {
    const primary = compareByMode(a, b, preferences.mode);
    if (primary !== 0) {
      return primary * directionMultiplier;
    }

    // Stable catalog-order tiebreak keeps stacks from jumping between frames.
    return a.catalogIndex - b.catalogIndex;
  });

  return {
    entries: filtered,
    totalStacks: entries.length,
    totalOwned,
    totalDuplicates,
    totalDuplicateEnergy,
  };
}

/**
 * Defensive normaliser for the persisted sort bar. Cosmetic preferences never
 * invalidate a save — anything unrecognised falls back to the default.
 */
export function normalizeVaultSortPreferences(
  value: unknown,
): VaultSortPreferences {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return DEFAULT_VAULT_SORT_PREFERENCES;
  }

  const candidate = value as Partial<VaultSortPreferences>;
  const mode = SORT_MODES.includes(candidate.mode as VaultSortMode)
    ? (candidate.mode as VaultSortMode)
    : DEFAULT_VAULT_SORT_PREFERENCES.mode;
  const direction = DIRECTIONS.includes(candidate.direction as SortDirection)
    ? (candidate.direction as SortDirection)
    : getDefaultSortDirection(mode);
  const quickFilter = QUICK_FILTERS.includes(
    candidate.quickFilter as VaultQuickFilter,
  )
    ? (candidate.quickFilter as VaultQuickFilter)
    : DEFAULT_VAULT_SORT_PREFERENCES.quickFilter;
  const tierFilter =
    candidate.tierFilter === 'all' ||
    (typeof candidate.tierFilter === 'string' &&
      tierNamesById.has(candidate.tierFilter))
      ? (candidate.tierFilter as VaultSortPreferences['tierFilter'])
      : DEFAULT_VAULT_SORT_PREFERENCES.tierFilter;

  return { mode, direction, quickFilter, tierFilter };
}
