import type {
  ActiveBooster,
  BoosterId,
  SaveState,
  SalvageThreshold,
  TierDiscoveryCounts,
  TierId,
} from '../types';
import { getItem, tiers } from '../data';
import { boosterRecipes } from '../data/boosters';
import { blueprintIds } from '../data/blueprints';
import { resolveLegacyItemId } from '../data/legacyItemIds';
import { milestones, unlockEligibleMilestones } from '../data/milestones';
import { starlightUpgrades } from '../data/starlightUpgrades';
import {
  buildDuplicateCounts,
  clampVaultCapacity,
  INITIAL_VAULT_CAPACITY,
  MAX_VAULT_CAPACITY,
} from './vault';
import {
  DEFAULT_VAULT_SORT_PREFERENCES,
  normalizeVaultSortPreferences,
} from './vaultSort';

const STORAGE_KEY = 'parsec.save.v1';
const SAVE_DEBOUNCE_MS = 1_500;
const BOOSTER_IDS: readonly BoosterId[] = boosterRecipes.map(
  (recipe) => recipe.id,
);
const BOOSTER_ID_SET = new Set<string>(BOOSTER_IDS);
const TIER_IDS: readonly TierId[] = tiers.map((tier) => tier.id);
const MILESTONE_IDS = new Set(milestones.map((milestone) => milestone.id));
/**
 * Legacy one-shot ids. These three upgrades used to be `starlightUpgradeIds`
 * entries; they are now leveled ladders, so the id list is accepted on load only
 * so old saves validate before `migrateLegacyStarlightUpgrades` folds each entry
 * into the matching rung.
 */
const LEGACY_STARLIGHT_UPGRADE_IDS = new Set([
  'starlight-lens',
  'nebular-reservoir',
  'cosmic-convergence',
]);
/**
 * Rung granted to a legacy one-shot purchase: Lens and Reservoir land on level 4
 * (×1.04^4 = ×1.1699 after the v1.0.0 rebalance) and Cosmic Convergence on
 * level 8, its cap (×1.03^8 = ×1.2668). A returning player is not reset to
 * level 1 and continues from that rung; the lowered per-level buffs mean a
 * legacy grant is worth less than before, which is intentional.
 */
const LEGACY_STARLIGHT_UPGRADE_LEVELS: Readonly<Record<string, number>> = {
  'starlight-lens': 4,
  'nebular-reservoir': 4,
  'cosmic-convergence': 8,
};
/** Every leveled Starlight upgrade: id -> how many rungs the data defines. */
const STARLIGHT_UPGRADE_MAX_LEVELS = new Map<string, number>(
  starlightUpgrades.map((upgrade) => [upgrade.id, upgrade.levels.length]),
);
let saveTimer: number | undefined;
let pendingState: SaveState | undefined;
let pendingErrorHandler: ((error: Error) => void) | undefined;

function createEmptyBoosterInventory(): Record<BoosterId, number> {
  return Object.fromEntries(
    BOOSTER_IDS.map((id) => [id, 0]),
  ) as Record<BoosterId, number>;
}

export function createInitialSaveState(): SaveState {
  return {
    schemaVersion: 1,
    rollCount: 0,
    bonusLuckPercent: 0,
    inventory: {},
    discoveredItems: {},
    energy: 0,
    autoSalvageThreshold: 'off',
    lastRoll: null,
    vaultCapacity: INITIAL_VAULT_CAPACITY,
    pityRollsSinceTier2Plus: 0,
    pityRollsSinceTier3Plus: 0,
    boosterInventory: createEmptyBoosterInventory(),
    activeBoosters: {},
    duplicateCounts: {},
    unlockedBlueprints: [],
    unviewedItemIds: [],
    vaultSortPreferences: { ...DEFAULT_VAULT_SORT_PREFERENCES },
    lastSavedTimestamp: Date.now(),
    tierDiscoveryCounts: {
      earth: 0,
      solar: 0,
      galaxy: 0,
      extragalactic: 0,
      cosmic: 0,
    },
    unlockedMilestoneIds: [],
    bigCrunchCount: 0,
    starlight: 0,
    totalStarlightEarned: 0,
    starlightUpgradeIds: [],
    starlightUpgradeLevels: {},
  };
}

function isSalvageThreshold(value: unknown): value is SalvageThreshold {
  return value === 'off' || value === '10' || value === '100' || value === '1000';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isDiscoveredItems(value: unknown): value is Record<string, true> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((discovered) => discovered === true)
  );
}

function isBoosterId(value: string): value is BoosterId {
  return BOOSTER_ID_SET.has(value);
}

/**
 * Leveled-upgrade record: known ids only, and every level an integer inside
 * `0..maxLevel`. `0` is legal (it means "not bought yet"), so a reset can keep
 * the key without granting a rung.
 */
function isStarlightUpgradeLevels(
  value: unknown,
): value is Record<string, number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  return Object.entries(value).every(([upgradeId, level]) => {
    const maxLevel = STARLIGHT_UPGRADE_MAX_LEVELS.get(upgradeId);
    return (
      maxLevel !== undefined &&
      typeof level === 'number' &&
      Number.isSafeInteger(level) &&
      level >= 0 &&
      level <= maxLevel
    );
  });
}

function isBoosterInventory(
  value: unknown,
): value is Partial<Record<BoosterId, number>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  return Object.entries(value).every(
    ([id, count]) =>
      isBoosterId(id) &&
      typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count >= 0,
  );
}

function isActiveBoosterEntry(id: string, value: unknown): boolean {
  if (
    !isBoosterId(id) ||
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    return false;
  }

  const recipe = boosterRecipes.find((candidate) => candidate.id === id);
  if (!recipe) {
    return false;
  }

  const active = value as Partial<ActiveBooster>;
  if (recipe.effect.kind === 'luck') {
    return (
      'kind' in active &&
      active.kind === 'rolls' &&
      'remainingRolls' in active &&
      Number.isSafeInteger(active.remainingRolls) &&
      (active.remainingRolls ?? 0) > 0 &&
      (active.remainingRolls ?? 0) <= recipe.effect.durationRolls
    );
  }

  return (
    'kind' in active &&
    active.kind === 'timed' &&
    'expiresAt' in active &&
    Number.isSafeInteger(active.expiresAt) &&
    (active.expiresAt ?? -1) >= 0
  );
}

function isActiveBoosters(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  // Shape mismatches are dropped in `normalizeActiveBoosters` instead of
  // invalidating the whole save; unknown booster ids stay fatal.
  return Object.entries(value).every(
    ([id, active]) =>
      isBoosterId(id) &&
      typeof active === 'object' &&
      active !== null &&
      !Array.isArray(active),
  );
}

function isTierDiscoveryCounts(value: unknown): value is TierDiscoveryCounts {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const counts = value as Partial<TierDiscoveryCounts>;
  return TIER_IDS.every(
    (tierId) =>
      Number.isSafeInteger(counts[tierId]) &&
      (counts[tierId] ?? -1) >= 0,
  );
}

function isUniqueStringArray(value: unknown): value is string[] {
  return isStringArray(value) && new Set(value).size === value.length;
}

function isKnownIdArray(value: unknown, ids: ReadonlySet<string>): value is string[] {
  return isUniqueStringArray(value) && value.every((id) => ids.has(id));
}

function isValidSaveState(value: unknown): value is SaveState {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const state = value as Partial<SaveState>;
  const unlockedMilestonesValid =
    state.unlockedMilestoneIds === undefined ||
    isKnownIdArray(state.unlockedMilestoneIds, MILESTONE_IDS);
  if (
    !unlockedMilestonesValid ||
    state.schemaVersion !== 1 ||
    !Number.isSafeInteger(state.rollCount) ||
    (state.rollCount ?? -1) < 0 ||
    typeof state.bonusLuckPercent !== 'number' ||
    !Number.isFinite(state.bonusLuckPercent) ||
    state.bonusLuckPercent < 0 ||
    state.bonusLuckPercent > 1_000 ||
    !Number.isSafeInteger(state.energy) ||
    (state.energy ?? -1) < 0 ||
    !isSalvageThreshold(state.autoSalvageThreshold) ||
    typeof state.inventory !== 'object' ||
    state.inventory === null ||
    Array.isArray(state.inventory) ||
    (state.discoveredItems !== undefined &&
      !isDiscoveredItems(state.discoveredItems)) ||
    (state.vaultCapacity !== undefined &&
      (!Number.isSafeInteger(state.vaultCapacity) ||
        (state.vaultCapacity ?? 0) < 1 ||
        (state.vaultCapacity ?? 0) > MAX_VAULT_CAPACITY)) ||
    (state.pityRollsSinceTier2Plus !== undefined &&
      (!Number.isSafeInteger(state.pityRollsSinceTier2Plus) ||
        (state.pityRollsSinceTier2Plus ?? -1) < 0 ||
        (state.pityRollsSinceTier2Plus ?? 25) >= 25)) ||
    (state.pityRollsSinceTier3Plus !== undefined &&
      (!Number.isSafeInteger(state.pityRollsSinceTier3Plus) ||
        (state.pityRollsSinceTier3Plus ?? -1) < 0 ||
        (state.pityRollsSinceTier3Plus ?? 150) >= 150)) ||
    (state.boosterInventory !== undefined &&
      !isBoosterInventory(state.boosterInventory)) ||
    (state.activeBoosters !== undefined &&
      !isActiveBoosters(state.activeBoosters)) ||
    // Shape only: a save written by the retired Rig Blueprint catalog is
    // filtered to the live ids in `normalizeSaveState` instead of failing the
    // whole load.
    (state.unlockedBlueprints !== undefined &&
      !isUniqueStringArray(state.unlockedBlueprints)) ||
    (state.unviewedItemIds !== undefined &&
      !isStringArray(state.unviewedItemIds)) ||
    (state.lastSavedTimestamp !== undefined &&
      (!Number.isSafeInteger(state.lastSavedTimestamp) ||
        (state.lastSavedTimestamp ?? -1) < 0)) ||
    (state.tierDiscoveryCounts !== undefined &&
      !isTierDiscoveryCounts(state.tierDiscoveryCounts)) ||
    (state.bigCrunchCount !== undefined &&
      (!Number.isSafeInteger(state.bigCrunchCount) ||
        (state.bigCrunchCount ?? -1) < 0)) ||
    (state.starlight !== undefined &&
      (!Number.isSafeInteger(state.starlight) ||
        (state.starlight ?? -1) < 0)) ||
    (state.totalStarlightEarned !== undefined &&
      (!Number.isSafeInteger(state.totalStarlightEarned) ||
        (state.totalStarlightEarned ?? -1) < 0 ||
        (state.totalStarlightEarned ?? 0) < (state.starlight ?? 0))) ||
    (state.starlightUpgradeIds !== undefined &&
      !isKnownIdArray(state.starlightUpgradeIds, LEGACY_STARLIGHT_UPGRADE_IDS)) ||
    (state.starlightUpgradeLevels !== undefined &&
      !isStarlightUpgradeLevels(state.starlightUpgradeLevels))
  ) {
    return false;
  }

  for (const count of Object.values(state.inventory)) {
    if (!Number.isSafeInteger(count) || count < 0) {
      return false;
    }
  }

  if (state.lastRoll !== null) {
    const lastRoll = state.lastRoll;
    if (
      typeof lastRoll !== 'object' ||
      lastRoll === undefined ||
      typeof lastRoll.itemId !== 'string' ||
      !Number.isSafeInteger(lastRoll.rollCount) ||
      lastRoll.rollCount < 1 ||
      typeof lastRoll.isSurge !== 'boolean'
    ) {
      return false;
    }
  }

  return true;
}

function parseSaveState(serialized: string): SaveState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error('The save backup is not valid JSON.');
  }

  if (!isValidSaveState(parsed)) {
    throw new Error('The save backup has an unsupported or invalid format.');
  }

  return parsed;
}

function deriveTierDiscoveryCounts(
  discoveredItems: Readonly<Record<string, true>>,
): TierDiscoveryCounts {
  const counts: TierDiscoveryCounts = {
    earth: 0,
    solar: 0,
    galaxy: 0,
    extragalactic: 0,
    cosmic: 0,
  };

  for (const itemId of Object.keys(discoveredItems)) {
    const item = getItem(itemId);
    if (item) {
      counts[item.tierId] += 1;
    }
  }

  return counts;
}

/**
 * Older saves shipped before Section 2 are missing `duplicateCounts`,
 * `unlockedBlueprints`, `unviewedItemIds`, `vaultSortPreferences` and the
 * Energy Siphon booster key. Each one is backfilled here with a safe default so
 * a pre-Section-2 save keeps loading without a schema bump.
 */
function normalizeBoosterInventory(
  value: unknown,
): Record<BoosterId, number> {
  const source =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const inventory = createEmptyBoosterInventory();

  for (const id of BOOSTER_IDS) {
    const count = source[id];
    if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) {
      inventory[id] = count;
    }
  }

  return inventory;
}

function normalizeActiveBoosters(
  value: unknown,
): SaveState['activeBoosters'] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }

  const activeBoosters: Partial<Record<BoosterId, ActiveBooster>> = {};
  for (const [id, active] of Object.entries(value)) {
    if (isActiveBoosterEntry(id, active) && isBoosterId(id)) {
      activeBoosters[id] = active as ActiveBooster;
    }
  }

  return activeBoosters;
}

function normalizeUnviewedItemIds(
  value: unknown,
  discoveredItems: Readonly<Record<string, true>>,
): string[] {
  if (!isStringArray(value)) {
    return [];
  }

  const seen = new Set<string>();
  const unviewed: string[] = [];
  for (const itemId of value) {
    if (discoveredItems[itemId] !== true || seen.has(itemId)) {
      continue;
    }
    seen.add(itemId);
    unviewed.push(itemId);
  }

  return unviewed;
}

/**
 * Folds retired catalog ids (dated earthquake and storm records) into the items
 * that replaced them. Runs once per load or import — never inside a roll, tick,
 * or frame loop — so discovered sets, Vault stacks, the duplicate mirror, and
 * NEW badges survive the catalog swap without a schema bump.
 */
function remapLegacyItemIds<T>(
  record: Readonly<Record<string, T>>,
  merge: (existing: T | undefined, incoming: T) => T,
): Record<string, T> {
  let remapped: Record<string, T> | undefined;

  for (const [itemId, value] of Object.entries(record)) {
    const resolvedId = resolveLegacyItemId(itemId);
    if (resolvedId === itemId) {
      continue;
    }

    remapped ??= { ...record };
    delete remapped[itemId];
    remapped[resolvedId] = merge(remapped[resolvedId], value);
  }

  return remapped ?? (record as Record<string, T>);
}

/**
 * Folds the pre-leveled one-shot purchases into their ladders at the rung that
 * preserves their old value (see `LEGACY_STARLIGHT_UPGRADE_LEVELS`). A stored
 * level at or above the granted rung is kept untouched, and the legacy list is
 * cleared so `starlightUpgradeLevels` is the only source of truth from here on.
 */
function migrateLegacyStarlightUpgrades(
  parsed: Pick<SaveState, 'starlightUpgradeIds' | 'starlightUpgradeLevels'>,
): Pick<SaveState, 'starlightUpgradeIds' | 'starlightUpgradeLevels'> {
  const levels: Record<string, number> = {
    ...(parsed.starlightUpgradeLevels ?? {}),
  };

  for (const upgradeId of parsed.starlightUpgradeIds ?? []) {
    const maxLevel = STARLIGHT_UPGRADE_MAX_LEVELS.get(upgradeId);
    const grantedLevel = LEGACY_STARLIGHT_UPGRADE_LEVELS[upgradeId];
    if (maxLevel === undefined || grantedLevel === undefined) {
      continue;
    }

    const current = levels[upgradeId];
    if (!Number.isSafeInteger(current) || current < grantedLevel) {
      levels[upgradeId] = Math.min(grantedLevel, maxLevel);
    }
  }

  return { starlightUpgradeIds: [], starlightUpgradeLevels: levels };
}

/**
 * Fields written by the retired Conduit / Lens rig system. Old saves and
 * backups still carry them, so they are accepted by the validator and then
 * dropped here: the blueprints that replaced them are Energy-only, and no
 * crafted/equipped recipe id has any meaning in v1.0.0.
 */
type LegacyRigFields = {
  craftedRecipeIds?: unknown;
  equippedConduitId?: unknown;
  equippedLensId?: unknown;
};

function stripLegacyRigFields(parsed: SaveState & LegacyRigFields): SaveState {
  const {
    craftedRecipeIds: _craftedRecipeIds,
    equippedConduitId: _equippedConduitId,
    equippedLensId: _equippedLensId,
    ...state
  } = parsed;
  return state;
}

function normalizeSaveState(
  parsed: SaveState,
  now: number,
): SaveState {
  const legacyFree = stripLegacyRigFields(parsed);
  const inventory = remapLegacyItemIds(
    parsed.inventory,
    (existing, incoming) => (existing ?? 0) + incoming,
  );
  const discoveredItems = remapLegacyItemIds<true>(
    parsed.discoveredItems ??
      Object.fromEntries(
        Object.entries(inventory)
          .filter(([, count]) => count > 0)
          .map(([itemId]) => [itemId, true] as const),
      ),
    () => true,
  );
  const starlightUpgradesState = migrateLegacyStarlightUpgrades(parsed);

  const normalized: SaveState = {
    ...legacyFree,
    inventory,
    discoveredItems,
    vaultCapacity: clampVaultCapacity(
      parsed.vaultCapacity ?? INITIAL_VAULT_CAPACITY,
    ),
    pityRollsSinceTier2Plus: parsed.pityRollsSinceTier2Plus ?? 0,
    pityRollsSinceTier3Plus: parsed.pityRollsSinceTier3Plus ?? 0,
    boosterInventory: normalizeBoosterInventory(parsed.boosterInventory),
    activeBoosters: normalizeActiveBoosters(parsed.activeBoosters),
    duplicateCounts: buildDuplicateCounts(inventory),
    // Retired Rig Blueprint ids are ignored rather than invalidating the save;
    // the eight Energy passives are the only ids v1.0.0 can write.
    unlockedBlueprints: (legacyFree.unlockedBlueprints ?? []).filter((id) =>
      blueprintIds.has(id),
    ),
    unviewedItemIds: normalizeUnviewedItemIds(
      parsed.unviewedItemIds?.map(resolveLegacyItemId),
      discoveredItems,
    ),
    lastRoll: parsed.lastRoll
      ? { ...parsed.lastRoll, itemId: resolveLegacyItemId(parsed.lastRoll.itemId) }
      : null,
    vaultSortPreferences: normalizeVaultSortPreferences(
      parsed.vaultSortPreferences,
    ),
    lastSavedTimestamp: parsed.lastSavedTimestamp ?? now,
    tierDiscoveryCounts: deriveTierDiscoveryCounts(discoveredItems),
    unlockedMilestoneIds: parsed.unlockedMilestoneIds ?? [],
    bigCrunchCount: parsed.bigCrunchCount ?? 0,
    starlight: parsed.starlight ?? 0,
    totalStarlightEarned:
      parsed.totalStarlightEarned ?? parsed.starlight ?? 0,
    starlightUpgradeIds: starlightUpgradesState.starlightUpgradeIds,
    starlightUpgradeLevels: starlightUpgradesState.starlightUpgradeLevels,
  };
  return unlockEligibleMilestones(normalized);
}

export function parseSaveBackup(
  serialized: string,
  now = Date.now(),
): SaveState {
  return normalizeSaveState(parseSaveState(serialized), now);
}

export function serializeSaveBackup(state: SaveState): string {
  return JSON.stringify(
    { ...state, lastSavedTimestamp: Date.now() },
    null,
    2,
  );
}

export function loadSaveState(): SaveState | null {
  const serialized = window.localStorage.getItem(STORAGE_KEY);
  if (serialized === null) {
    return null;
  }

  try {
    return parseSaveBackup(serialized);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith('The save backup')
    ) {
      throw new Error(
        error.message.replace('The save backup', 'The saved game'),
      );
    }
    throw error;
  }
}

function writeSave(state: SaveState): void {
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ ...state, lastSavedTimestamp: Date.now() }),
  );
}

function flushPendingSave(): void {
  if (!pendingState) {
    return;
  }

  const state = pendingState;
  const onError = pendingErrorHandler;
  pendingState = undefined;
  pendingErrorHandler = undefined;
  saveTimer = undefined;

  try {
    writeSave(state);
  } catch (error) {
    onError?.(error instanceof Error ? error : new Error(String(error)));
  }
}

export function scheduleSave(
  state: SaveState,
  onError: (error: Error) => void,
  immediate = false,
): void {
  pendingState = state;
  pendingErrorHandler = onError;

  if (saveTimer !== undefined) {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  if (immediate) {
    flushPendingSave();
    return;
  }
  saveTimer = window.setTimeout(flushPendingSave, SAVE_DEBOUNCE_MS);
}
