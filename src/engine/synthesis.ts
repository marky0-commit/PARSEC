import { tierBuckets } from '../data';
import type { TierId } from '../types';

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
