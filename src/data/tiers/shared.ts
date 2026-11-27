import type { CosmicItem, HexColor, TierId } from '../../types';

export type TierItemSeed = readonly [
  name: string,
  scale: string,
  description: string,
  weightOrColor?: number | HexColor,
  color?: HexColor,
  id?: string,
];

export function createTierItems(
  tierId: TierId,
  seeds: readonly TierItemSeed[],
): CosmicItem[] {
  return seeds.map(
    ([name, scale, description, weightOrColor = 1, explicitColor, stableId]) => {
      const color =
        typeof weightOrColor === 'string' ? weightOrColor : explicitColor;
      if (color !== undefined && !/^#[\da-f]{6}$/i.test(color)) {
        throw new Error(`Invalid hex color "${color}" for item "${name}".`);
      }

      return {
        id:
          stableId ??
          `${tierId}-${name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')}`,
        tierId,
        name,
        scale,
        description,
        ...(color ? { color } : {}),
        weight: typeof weightOrColor === 'number' ? weightOrColor : 1,
      };
    },
  );
}
