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
 * One permanent passive bonus per Blueprint. Blueprints are crafted once,
 * stored in `unlockedBlueprints`, and aggregated into a cached multiplier
 * bundle so no per-tick loop ever walks the catalog.
 */
export type BlueprintBonus =
  | { kind: 'luck'; percent: number }
  | { kind: 'rollSpeed'; percent: number }
  | { kind: 'energyGain'; percent: number }
  | { kind: 'duplicateEnergy'; percent: number }
  | { kind: 'starlight'; percent: number };

export interface BlueprintDefinition {
  id: string;
  name: string;
  description: string;
  requirements: RigRecipeRequirements;
  energyCost: number;
  bonus: BlueprintBonus;
}

export interface BlueprintBonuses {
  bonusLuckPercent: number;
  bonusRollSpeedPercent: number;
  energyGainPercent: number;
  duplicateEnergyPercent: number;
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

export interface StarlightUpgrade {
  id: string;
  name: string;
  description: string;
  cost: number;
  unlockAtTotalStarlight: number;
  luckMultiplierBonus: number;
  energyGainMultiplierBonus: number;
}

export interface StarlightBonuses {
  luckMultiplier: number;
  energyGainMultiplier: number;
}

export interface BigCrunchPreview {
  highestTierRank: number;
  energySacrificed: number;
  itemCountSacrificed: number;
  weightedItemValue: number;
  starlightGained: number;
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

export type RigRecipeRequirements =
  | {
      kind: 'specific';
      items: Readonly<Record<string, number>>;
    }
  | {
      kind: 'tier';
      tierId: TierId;
      count: number;
    };

export interface RigRecipe {
  id: string;
  name: string;
  description: string;
  slot: 'conduit' | 'lens';
  requirements: RigRecipeRequirements;
  bonusLuckPercent: number;
  rollCooldownReductionMs: number;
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
  craftedRecipeIds: string[];
  equippedConduitId: string | null;
  equippedLensId: string | null;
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
  starlightUpgradeIds: string[];
}

export interface RollOutcome {
  item: CosmicItem;
  rollCount: number;
  isSurge: boolean;
  totalLuck: number;
}
