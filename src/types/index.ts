export type TierId =
  | 'earth'
  | 'solar'
  | 'galaxy'
  | 'extragalactic'
  | 'cosmic';

export type HexColor = `#${string}`;

export type SalvageThreshold = 'off' | '10' | '100' | '1000';
export type BoosterId = 'stellar-focus' | 'solar-quickening' | 'energy-siphon';

export type BoosterEffect =
  | {
      kind: 'luck';
      bonusLuckPercent: number;
      durationRolls: number;
    }
  | {
      kind: 'rollSpeed';
      bonusRollSpeedPercent: number;
      durationMs: number;
    }
  | {
      kind: 'energy';
      bonusEnergyPercent: number;
      durationMs: number;
    };

export type ActiveBooster =
  | { kind: 'rolls'; remainingRolls: number }
  | { kind: 'timed'; expiresAt: number };

export interface BoosterRecipe {
  id: BoosterId;
  name: string;
  description: string;
  tierIds: readonly TierId[];
  itemCount: number;
  /** Instant exchange price. Crafting from Tier 1–3 items stays free. */
  energyCost: number;
  effect: BoosterEffect;
}

/**
 * One permanent passive bonus per Blueprint. Blueprints are unlocked once with
 * Energy, stored in `unlockedBlueprints`, and aggregated into a cached
 * multiplier bundle so no per-tick loop ever walks the catalog.
 */
export type BlueprintBonus =
  | { kind: 'luck'; percent: number }
  | { kind: 'energyGain'; percent: number }
  | { kind: 'starlight'; percent: number };

/** Progression band the Blueprint is priced for (UI + docs only). */
export type BlueprintStage = 'early' | 'mid' | 'late' | 'endgame';

export interface BlueprintDefinition {
  id: string;
  name: string;
  description: string;
  stage: BlueprintStage;
  /** Energy is the only gate — no Vault items are ever consumed. */
  energyCost: number;
  bonuses: readonly BlueprintBonus[];
}

export interface BlueprintBonuses {
  bonusLuckPercent: number;
  energyGainPercent: number;
  starlightPercent: number;
}

export type VaultSortMode = 'rarity' | 'amount' | 'recent' | 'name';
export type SortDirection = 'asc' | 'desc';
export type VaultQuickFilter = 'all' | 'duplicates' | 'new';

export interface VaultSortPreferences {
  mode: VaultSortMode;
  direction: SortDirection;
  quickFilter: VaultQuickFilter;
  tierFilter: TierId | 'all';
}

export interface OfflineProgressSummary {
  creditedTimeMs: number;
  rollsEarned: number;
  newDiscoveries: number;
  energyEarned: number;
}

export interface TierDiscoveryCounts extends Record<TierId, number> {}

export type MilestoneRequirement =
  | { kind: 'rolls'; target: number }
  | { kind: 'tierDiscoveries'; tierId: TierId; target: number }
  | { kind: 'bigCrunches'; target: number }
  | { kind: 'codexPercent'; percent: number };

export interface MilestoneReward {
  bonusLuckPercent: number;
  bonusRollSpeedPercent: number;
  vaultSlots: number;
}

export interface MilestoneDefinition {
  id: string;
  name: string;
  description: string;
  requirement: MilestoneRequirement;
  reward: MilestoneReward;
}

export interface MilestoneStatus extends MilestoneDefinition {
  progress: number;
  target: number;
  unlocked: boolean;
}

/**
 * One rung of a leveled Starlight upgrade. Rungs are bought strictly in order,
 * so `levels[n]` is only reachable with `n` levels already owned.
 *
 * A rung may hold any mix of the two multiplicative percentage bonuses and an
 * absolute reel speed multiplier:
 * - Starlight Lens / Nebular Reservoir / Cosmic Convergence set the percentage
 *   fields and leave `rollSpeedMultiplier` at `1` (the baseline).
 * - Starlight Overdrive sets `rollSpeedMultiplier` (2, 3, 4) and leaves both
 *   percentage bonuses at `0`.
 */
export interface StarlightUpgradeLevel {
  /** Starlight spent from the bank to reach this level. */
  cost: number;
  /** Lifetime Starlight that must have been earned before buying it. */
  unlockAtTotalStarlight: number;
  /** Big Crunches that must be completed before buying it (`0` = none). */
  requiredBigCrunches: number;
  /** Multiplicative Luck bonus of this rung (`0.06` = ×1.06). */
  luckMultiplierBonus: number;
  /** Multiplicative Energy-gain bonus of this rung (`0.06` = ×1.06). */
  energyGainMultiplierBonus: number;
  /** Reel speed multiplier this rung holds (1 = the 2 s v1.0.0 baseline). */
  rollSpeedMultiplier: number;
}

/**
 * A leveled Starlight upgrade. `levels` is ordered: index 0 is level 1. The
 * purchase path in `engine/starlight.ts` is the only writer of the owned level,
 * and `SaveState.starlightUpgradeLevels` only ever stores integer levels inside
 * `0..levels.length`.
 */
export interface StarlightLeveledUpgrade {
  kind: 'leveled';
  id: string;
  name: string;
  description: string;
  levels: readonly StarlightUpgradeLevel[];
}

export type StarlightUpgrade = StarlightLeveledUpgrade;

export interface StarlightBonuses {
  luckMultiplier: number;
  energyGainMultiplier: number;
  /** 1 = the 2 s baseline reel; 2-4 come from the endgame Overdrive upgrade. */
  rollSpeedMultiplier: number;
}

export interface BigCrunchPreview {
  highestTierRank: number;
  energySacrificed: number;
  itemCountSacrificed: number;
  weightedItemValue: number;
  /**
   * What the Crunch actually consumes: Energy plus the tier-weighted item value.
   * The payout is derived from this, so an empty vault is worth exactly 0.
   */
  sacrificeValue: number;
  starlightGained: number;
  /**
   * Smallest `sacrificeValue` that pays at least 1 Starlight at the current
   * highest tier rank and Starlight multiplier. Shown as the Crunch requirement.
   */
  requiredSacrificeValue: number;
  /** Tier 5 (Cosmic Horizon) discovered — the Crunch itself is unlocked. */
  unlocked: boolean;
  /** Unlocked *and* worth at least 1 Starlight: the only state that may fire. */
  eligible: boolean;
}

export interface CosmicItem {
  id: string;
  tierId: TierId;
  name: string;
  scale: string;
  description: string;
  color?: HexColor;
  weight: number;
}

export interface TierDefinition {
  id: TierId;
  name: string;
  scaleLabel: string;
  baseOdds: number;
  baseWeight: number;
  luckExponent: number;
}

export interface AnomalyDefinition {
  id: string;
  name: string;
  description: string;
  tierId: TierId;
  multiplier: number;
}

export interface TierBucket {
  tier: TierDefinition;
  items: readonly CosmicItem[];
}

export interface RollRecord {
  itemId: string;
  rollCount: number;
  isSurge: boolean;
}

export interface SaveState {
  schemaVersion: 1;
  rollCount: number;
  bonusLuckPercent: number;
  inventory: Record<string, number>;
  discoveredItems: Record<string, true>;
  energy: number;
  autoSalvageThreshold: SalvageThreshold;
  lastRoll: RollRecord | null;
  vaultCapacity: number;
  pityRollsSinceTier2Plus: number;
  pityRollsSinceTier3Plus: number;
  boosterInventory: Record<BoosterId, number>;
  activeBoosters: Partial<Record<BoosterId, ActiveBooster>>;
  /** Mirror of `owned - 1` per item id, maintained on inventory mutations. */
  duplicateCounts: Record<string, number>;
  unlockedBlueprints: string[];
  /** Discoveries rolled since the Vault was last opened (NEW quick filter). */
  unviewedItemIds: string[];
  vaultSortPreferences: VaultSortPreferences;
  lastSavedTimestamp: number;
  tierDiscoveryCounts: TierDiscoveryCounts;
  unlockedMilestoneIds: string[];
  bigCrunchCount: number;
  starlight: number;
  totalStarlightEarned: number;
  /**
   * Legacy one-shot purchases: Starlight Lens, Nebular Reservoir and Cosmic
   * Convergence before they became leveled ladders. `normalizeSaveState` folds
   * each entry into level 1 of the matching ladder and empties this list, so new
   * saves never write it. Kept in the type so old backups still validate.
   */
  starlightUpgradeIds: string[];
  /**
   * Owned level per leveled upgrade id (`0`/absent = not bought). The only
   * source of truth for every Starlight ladder, Overdrive included.
   */
  starlightUpgradeLevels: Record<string, number>;
}

export interface RollOutcome {
  item: CosmicItem;
  rollCount: number;
  isSurge: boolean;
  totalLuck: number;
}
