import { blueprints, getItem, recipes, tiers } from '../data';
import { getTierInventoryCount } from './synthesis';
import type { RigRecipeRequirements, SaveState } from '../types';

/**
 * Recipe awareness for single-copy salvage.
 *
 * Salvage is always allowed — the player owns their collection — but a stack can
 * be the last copy of an ingredient a permanent recipe has not consumed yet, so
 * the Vault confirmation lists exactly which Synthsis / Blueprint goals the
 * stack still feeds. Besides the named ingredients this also covers the
 * tier-wildcard requirements ("any 25 Earth items"), which would silently lose
 * their cheapest filler.
 *
 * Read-only and O(recipes + blueprints); never called from a tick.
 */
export interface ItemRecipeUsage {
  /** Incomplete recipes that name this item as a specific ingredient. */
  named: { label: string; required: number }[];
  /** Incomplete tier-wildcard goals whose pool would drop below the target. */
  tierPools: { label: string; required: number }[];
}

interface PendingRecipe {
  label: string;
  requirements: RigRecipeRequirements;
  completed: boolean;
}

function getPendingRecipes(state: SaveState): PendingRecipe[] {
  const crafted = new Set(state.craftedRecipeIds);
  const unlocked = new Set(state.unlockedBlueprints);

  return [
    ...recipes.map((recipe) => ({
      label: `${recipe.name} (Rig recipe)`,
      requirements: recipe.requirements,
      completed: crafted.has(recipe.id),
    })),
    ...blueprints.map((blueprint) => ({
      label: `${blueprint.name} (Blueprint)`,
      requirements: blueprint.requirements,
      completed: unlocked.has(blueprint.id),
    })),
  ];
}

function getTierName(tierId: string): string {
  return tiers.find((tier) => tier.id === tierId)?.name ?? tierId;
}

export function getItemRecipeUsage(
  itemId: string,
  state: SaveState,
): ItemRecipeUsage {
  const usage: ItemRecipeUsage = { named: [], tierPools: [] };
  const item = getItem(itemId);
  const owned = state.inventory[itemId] ?? 0;
  if (!item || owned < 1) {
    return usage;
  }

  for (const entry of getPendingRecipes(state)) {
    if (entry.completed) {
      continue;
    }

    const { requirements } = entry;
    if (requirements.kind === 'specific') {
      const required = requirements.items[itemId];
      if (required !== undefined) {
        usage.named.push({ label: entry.label, required });
      }
      continue;
    }

    if (requirements.tierId !== item.tierId) {
      continue;
    }

    const poolAfterSalvage =
      getTierInventoryCount(state.inventory, requirements.tierId) - owned;
    if (poolAfterSalvage < requirements.count) {
      usage.tierPools.push({ label: entry.label, required: requirements.count });
    }
  }

  return usage;
}

/**
 * Human-readable confirmation copy. An empty array means the stack is not part
 * of any outstanding recipe, so the Vault only warns about the slot itself.
 */
export function getItemSalvageWarnings(
  itemId: string,
  state: SaveState,
): string[] {
  const item = getItem(itemId);
  if (!item) {
    return [];
  }

  const usage = getItemRecipeUsage(itemId, state);
  const tierName = getTierName(item.tierId);
  return [
    ...usage.named.map(
      ({ label, required }) =>
        `${label} still needs ${required} × ${item.name}.`,
    ),
    ...usage.tierPools.map(
      ({ label, required }) =>
        `${label} needs any ${required} ${tierName} items; this stack counts toward that pool.`,
    ),
  ];
}
