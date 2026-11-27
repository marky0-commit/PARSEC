/**
 * Vault storage maths.
 *
 * A Vault slot holds one distinct item stack, so capacity only ever grows.
 * Expansions are endless: each one is priced with a polynomial curve and grants
 * more slots as the Vault deepens, clamped to `Number.MAX_SAFE_INTEGER` so the
 * persisted count can never leave the safe-integer range and start rounding.
 *
 * `SaveState.vaultCapacity` stays the single source of truth (no new save
 * field), so old saves load untouched. The purchase level is derived from it by
 * removing the milestone slot grants and inverting the cumulative slot curve —
 * an O(log n) binary search, never a per-tick walk.
 */
export const INITIAL_VAULT_CAPACITY = 200;
/** Slots granted by the first expansion and by every step of the first tier. */
export const VAULT_EXPANSION_SIZE = 25;
/** Expansions per slot tier: 25 slots each, then 50, then 75, then 100 … */
export const VAULT_EXPANSION_TIER_SIZE = 20;
export const VAULT_EXPANSION_BASE_COST = 25;
/** `cost = floor(25 × (level + 1) ^ 1.35)` — smooth, no hard knee. */
export const VAULT_EXPANSION_COST_EXPONENT = 1.35;
/** Hard ceiling: `vaultCapacity` is a safe integer, so up to 2^53 − 1 slots. */
export const MAX_VAULT_CAPACITY = Number.MAX_SAFE_INTEGER;

export interface VaultExpansion {
  /** 0-based number of expansions already bought. */
  level: number;
  /** Slots the next expansion grants. */
  slots: number;
  /** Energy the next expansion costs. */
  cost: number;
}

/** Total slots bought by `level` expansions (sizes ramp in blocks of 20). */
function getPurchasedSlotTotal(level: number): number {
  if (!Number.isSafeInteger(level) || level <= 0) {
    return 0;
  }

  const tiers = Math.floor(level / VAULT_EXPANSION_TIER_SIZE);
  const remainder = level % VAULT_EXPANSION_TIER_SIZE;

  // sum(1 + floor(i / 20)) for i in [0, level) = level + 10·t·(t−1) + r·t
  return (
    VAULT_EXPANSION_SIZE * (level + 10 * tiers * (tiers - 1) + remainder * tiers)
  );
}

/**
 * Keeps a persisted (or imported) capacity inside the range the engine can add
 * to without losing integer precision.
 */
export function clampVaultCapacity(vaultCapacity: number): number {
  if (!Number.isFinite(vaultCapacity)) {
    return INITIAL_VAULT_CAPACITY;
  }

  const floored = Math.floor(vaultCapacity);
  if (floored <= INITIAL_VAULT_CAPACITY) {
    return INITIAL_VAULT_CAPACITY;
  }
  return Math.min(floored, MAX_VAULT_CAPACITY);
}

/**
 * How many expansions a capacity represents. Milestone slot grants are free
 * capacity, not purchases, so they are removed before inverting the curve.
 */
export function getVaultExpansionLevel(
  vaultCapacity: number,
  milestoneSlots = 0,
): number {
  if (!Number.isFinite(vaultCapacity)) {
    return 0;
  }

  const spendable =
    Math.floor(vaultCapacity) -
    INITIAL_VAULT_CAPACITY -
    Math.max(0, Math.floor(milestoneSlots));
  if (spendable < VAULT_EXPANSION_SIZE) {
    return 0;
  }

  // Doubling bound, then a binary search: O(log level), no catalog walk.
  let low = 0;
  let high = VAULT_EXPANSION_TIER_SIZE;
  while (high < 1_000_000_000 && getPurchasedSlotTotal(high) <= spendable) {
    high *= 2;
  }

  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2);
    if (getPurchasedSlotTotal(mid) <= spendable) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  return low;
}

/** Slots a single expansion adds at `level` (0-based). */
export function getVaultExpansionSize(level: number): number {
  const safeLevel = Number.isSafeInteger(level) && level > 0 ? level : 0;
  const tier = Math.floor(safeLevel / VAULT_EXPANSION_TIER_SIZE);
  return VAULT_EXPANSION_SIZE * (1 + tier);
}

/**
 * Energy price of the next expansion, or `null` when the curve would leave the
 * safe-integer range (the UI disables the button).
 */
export function getVaultExpansionCost(level: number): number | null {
  if (!Number.isSafeInteger(level) || level < 0) {
    return null;
  }

  const raw =
    VAULT_EXPANSION_BASE_COST *
    Math.pow(level + 1, VAULT_EXPANSION_COST_EXPONENT);
  const cost = Math.floor(raw);
  if (!Number.isFinite(raw) || !Number.isSafeInteger(cost) || cost < 1) {
    return null;
  }

  return cost;
}

/**
 * One call for the Vault UI and the purchase reducer, so the price, the slot
 * count and the affordability check can never disagree. `null` means the Vault
 * cannot grow any further (safe-integer ceiling reached).
 */
export function getVaultExpansion(
  vaultCapacity: number,
  milestoneSlots = 0,
): VaultExpansion | null {
  const level = getVaultExpansionLevel(vaultCapacity, milestoneSlots);
  const cost = getVaultExpansionCost(level);
  if (cost === null) {
    return null;
  }

  const slots = getVaultExpansionSize(level);
  const nextCapacity = Math.floor(vaultCapacity) + slots;
  if (
    !Number.isSafeInteger(nextCapacity) ||
    nextCapacity > MAX_VAULT_CAPACITY ||
    nextCapacity <= vaultCapacity
  ) {
    return null;
  }

  return { level, slots, cost };
}

/**
 * Copies that can be converted while keeping the base copy — the "duplicate"
 * definition used by the roll auto-salvage, the DUPLICATES filter and the
 * `duplicateCounts` mirror.
 */
export function getConvertibleDuplicates(owned: number): number {
  return owned > 1 ? owned - 1 : 0;
}

/**
 * Every owned copy, base copy included. Single-copy salvage converts this whole
 * amount and drops the stack, which is what frees its Vault slot.
 */
export function getConvertibleCopies(owned: number): number {
  return Number.isSafeInteger(owned) && owned > 0 ? owned : 0;
}

/**
 * Rebuilds the `duplicateCounts` mirror from an inventory map. Only called on
 * bulk mutations (craft, import, load) — never inside a tick or frame loop.
 */
export function buildDuplicateCounts(
  inventory: Readonly<Record<string, number>>,
): Record<string, number> {
  const duplicates: Record<string, number> = {};

  for (const [itemId, owned] of Object.entries(inventory)) {
    const convertible = getConvertibleDuplicates(owned);
    if (convertible > 0) {
      duplicates[itemId] = convertible;
    }
  }

  return duplicates;
}

/**
 * O(1)-ish incremental update used by the roll loop: copies the mirror once and
 * touches a single key, so the cost tracks duplicate stacks — not the catalog.
 */
export function setDuplicateCount(
  duplicateCounts: Readonly<Record<string, number>>,
  itemId: string,
  owned: number,
): Record<string, number> {
  const convertible = getConvertibleDuplicates(owned);
  const current = duplicateCounts[itemId];

  if (convertible === (current ?? 0)) {
    return duplicateCounts as Record<string, number>;
  }

  const next = { ...duplicateCounts };
  if (convertible > 0) {
    next[itemId] = convertible;
  } else {
    delete next[itemId];
  }

  return next;
}
