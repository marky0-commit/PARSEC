import { cosmicItems } from './tiers/cosmic';
import { earthItems } from './tiers/earth';
import { extragalacticItems } from './tiers/extragalactic';
import { galaxyItems } from './tiers/galaxy';
import { solarItems } from './tiers/solar';
import type { CosmicItem, TierBucket, TierDefinition, TierId } from '../types';

export const tiers: readonly TierDefinition[] = [
  {
    id: 'earth',
    name: 'Earth & Atmosphere',
    scaleLabel: 'Earth',
    baseOdds: 2,
    baseWeight: 1_000_000,
    luckExponent: 0,
  },
  {
    id: 'solar',
    name: 'Solar System',
    scaleLabel: 'Solar',
    baseOdds: 30,
    baseWeight: 50_000,
    luckExponent: 1,
  },
  {
    id: 'galaxy',
    name: 'Stars & Milky Way',
    scaleLabel: 'Galactic',
    baseOdds: 350,
    baseWeight: 4_000,
    luckExponent: 2,
  },
  {
    id: 'extragalactic',
    name: 'Deep Extragalactic',
    scaleLabel: 'Extragalactic',
    baseOdds: 5_000,
    baseWeight: 200,
    luckExponent: 3,
  },
  {
    id: 'cosmic',
    name: 'Cosmic Horizon',
    scaleLabel: 'Cosmic',
    baseOdds: 100_000,
    baseWeight: 10,
    luckExponent: 4,
  },
];

const itemsByTier: Readonly<Record<TierId, readonly CosmicItem[]>> = {
  earth: earthItems,
  solar: solarItems,
  galaxy: galaxyItems,
  extragalactic: extragalacticItems,
  cosmic: cosmicItems,
};

const itemMap = new Map<string, CosmicItem>();
const itemNames = new Set<string>();

export const tierBuckets: readonly TierBucket[] = tiers.map((tier) => {
  const items = itemsByTier[tier.id];
  if (items.length < 25) {
    throw new Error(`Tier "${tier.id}" must contain at least 25 starter items.`);
  }

  for (const item of items) {
    const normalizedName = item.name.trim().replace(/\s+/g, ' ').toLowerCase();
    if (itemMap.has(item.id)) {
      throw new Error(`Duplicate catalog item id "${item.id}".`);
    }
    if (itemNames.has(normalizedName)) {
      throw new Error(`Duplicate catalog item name "${item.name}".`);
    }
    itemNames.add(normalizedName);
    itemMap.set(item.id, item);
  }

  return { tier, items };
});

export const allItems: readonly CosmicItem[] = tierBuckets.flatMap(
  ({ items }) => items,
);

export function getItem(itemId: string): CosmicItem | undefined {
  return itemMap.get(itemId);
}

export { getEquippedRigBonuses, getRecipe, recipes } from './recipes';
export { anomalies } from './anomalies';
export { boosterRecipes, getBoosterRecipe } from './boosters';
export { blueprintIds, blueprints, getBlueprint } from './blueprints';
export { milestones, getMilestoneStatuses } from './milestones';
export { starlightUpgrades, getStarlightUpgrade } from './starlightUpgrades';
