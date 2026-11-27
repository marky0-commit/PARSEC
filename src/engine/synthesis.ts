import { tierBuckets } from '../data';
import type { RigRecipe, RigRecipeRequirements, TierId } from '../types';

export function getTierInventoryCount(
  inventory: Readonly<Record<string, number>>,
  tierId: TierId,
): number {
  const bucket = tierBuckets.find(({ tier }) => tier.id === tierId);
  if (!bucket) {
    return 0;
  }

  return bucket.items.reduce(
    (count, item) => count + (inventory[item.id] ?? 0),
    0,
  );
}

export function getTierPoolInventoryCount(
  inventory: Readonly<Record<string, number>>,
  tierIds: readonly TierId[],
): number {
  return tierIds.reduce(
    (count, tierId) => count + getTierInventoryCount(inventory, tierId),
    0,
  );
}

export function consumeTierPoolItems(
  inventory: Readonly<Record<string, number>>,
  tierIds: readonly TierId[],
  count: number,
): Record<string, number> | null {
  if (!Number.isSafeInteger(count) || count < 0) {
    return null;
  }
  if (count === 0) {
    return { ...inventory };
  }
  if (getTierPoolInventoryCount(inventory, tierIds) < count) {
    return null;
  }

  const nextInventory = { ...inventory };
  let remaining = count;

  for (const tierId of tierIds) {
    const bucket = tierBuckets.find(({ tier }) => tier.id === tierId);
    if (!bucket) {
      continue;
    }

    for (const item of bucket.items) {
      const available = nextInventory[item.id] ?? 0;
      if (available === 0) {
        continue;
      }

      const used = Math.min(available, remaining);
      const leftover = available - used;
      if (leftover === 0) {
        delete nextInventory[item.id];
      } else {
        nextInventory[item.id] = leftover;
      }
      remaining -= used;
      if (remaining === 0) {
        return nextInventory;
      }
    }
  }

  return null;
}

export function canMeetRequirements(
  inventory: Readonly<Record<string, number>>,
  requirements: RigRecipeRequirements,
): boolean {
  if (requirements.kind === 'specific') {
    return Object.entries(requirements.items).every(
      ([itemId, required]) => (inventory[itemId] ?? 0) >= required,
    );
  }

  return (
    getTierInventoryCount(inventory, requirements.tierId) >= requirements.count
  );
}

export function consumeRequirements(
  inventory: Readonly<Record<string, number>>,
  requirements: RigRecipeRequirements,
): Record<string, number> | null {
  if (!canMeetRequirements(inventory, requirements)) {
    return null;
  }

  const nextInventory = { ...inventory };

  function consume(itemId: string, count: number): void {
    const remaining = (nextInventory[itemId] ?? 0) - count;
    if (remaining > 0) {
      nextInventory[itemId] = remaining;
    } else {
      delete nextInventory[itemId];
    }
  }

  if (requirements.kind === 'specific') {
    for (const [itemId, count] of Object.entries(requirements.items)) {
      consume(itemId, count);
    }
    return nextInventory;
  }

  const { tierId, count } = requirements;
  let remaining = count;
  const bucket = tierBuckets.find(({ tier }) => tier.id === tierId);
  if (!bucket) {
    return null;
  }

  for (const item of bucket.items) {
    const available = nextInventory[item.id] ?? 0;
    if (available === 0) {
      continue;
    }

    const used = Math.min(available, remaining);
    consume(item.id, used);
    remaining -= used;
    if (remaining === 0) {
      break;
    }
  }

  return remaining === 0 ? nextInventory : null;
}

export function canCraftRecipe(
  inventory: Readonly<Record<string, number>>,
  recipe: RigRecipe,
): boolean {
  return canMeetRequirements(inventory, recipe.requirements);
}

export function consumeRecipeItems(
  inventory: Readonly<Record<string, number>>,
  recipe: RigRecipe,
): Record<string, number> | null {
  return consumeRequirements(inventory, recipe.requirements);
}
