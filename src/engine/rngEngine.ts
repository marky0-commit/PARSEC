import { tierBuckets } from '../data';
import type { CosmicItem, RollOutcome, SaveState, TierId } from '../types';

interface AliasTable<T> {
  values: readonly T[];
  probabilities: number[];
  aliases: number[];
}

interface ItemBucket {
  tierId: TierId;
  items: readonly CosmicItem[];
  aliasTable: AliasTable<CosmicItem>;
}

function buildAliasTable<T>(
  values: readonly T[],
  weights: readonly number[],
): AliasTable<T> {
  if (values.length === 0 || values.length !== weights.length) {
    throw new Error('Alias table values and weights must have the same non-zero length.');
  }

  const weightTotal = weights.reduce((sum, weight) => {
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new Error('Alias table weights must be finite and greater than zero.');
    }
    return sum + weight;
  }, 0);

  const scaled = weights.map((weight) => (weight * values.length) / weightTotal);
  const small: number[] = [];
  const large: number[] = [];
  const probabilities = new Array<number>(values.length);
  const aliases = new Array<number>(values.length);

  scaled.forEach((value, index) => {
    (value < 1 ? small : large).push(index);
  });

  while (small.length > 0 && large.length > 0) {
    const less = small.pop()!;
    const more = large.pop()!;
    probabilities[less] = scaled[less];
    aliases[less] = more;
    scaled[more] = scaled[more] + scaled[less] - 1;
    (scaled[more] < 1 ? small : large).push(more);
  }

  for (const index of [...small, ...large]) {
    probabilities[index] = 1;
    aliases[index] = index;
  }

  return { values, probabilities, aliases };
}

function sampleAlias<T>(table: AliasTable<T>, random: () => number): T {
  const column = Math.floor(random() * table.values.length);
  return table.values[random() < table.probabilities[column] ? column : table.aliases[column]];
}

const itemBuckets: readonly ItemBucket[] = tierBuckets.map(({ tier, items }) => ({
  tierId: tier.id,
  items,
  aliasTable: buildAliasTable(
    items,
    items.map((item) => item.weight),
  ),
}));

export function roll(
  save: Pick<SaveState, 'rollCount' | 'bonusLuckPercent'> &
    Partial<
      Pick<
        SaveState,
        'pityRollsSinceTier2Plus' | 'pityRollsSinceTier3Plus'
      >
    >,
  random: () => number = Math.random,
  anomalyMultipliers: Partial<Record<TierId, number>> = {},
  persistentLuckMultiplier = 1,
): RollOutcome {
  if (!Number.isFinite(persistentLuckMultiplier) || persistentLuckMultiplier <= 0) {
    throw new Error('Persistent Luck multiplier must be finite and greater than zero.');
  }
  const nextRollCount = save.rollCount + 1;
  const isSurge = nextRollCount % 10 === 0;
  const totalLuck =
    (1 + save.bonusLuckPercent) *
    (isSurge ? 2 : 1) *
    persistentLuckMultiplier;
  const minimumTierIndex =
    (save.pityRollsSinceTier3Plus ?? 0) >= 149
      ? 2
      : (save.pityRollsSinceTier2Plus ?? 0) >= 24
        ? 1
        : 0;
  const eligibleTierBuckets = tierBuckets.filter(
    (_, index) => index >= minimumTierIndex,
  );
  const adjustedTierWeights = eligibleTierBuckets.map(({ tier }) => {
    const anomalyMultiplier = anomalyMultipliers[tier.id] ?? 1;
    if (!Number.isFinite(anomalyMultiplier) || anomalyMultiplier <= 0) {
      throw new Error(`Invalid anomaly multiplier for tier "${tier.id}".`);
    }

    return (
      tier.baseWeight *
      totalLuck ** tier.luckExponent *
      anomalyMultiplier
    );
  });
  const tierTable = buildAliasTable(
    eligibleTierBuckets,
    adjustedTierWeights,
  );
  const selectedTier = sampleAlias(tierTable, random);
  const itemBucket = itemBuckets.find((bucket) => bucket.tierId === selectedTier.tier.id);

  if (!itemBucket) {
    throw new Error(`Missing item bucket for tier "${selectedTier.tier.id}".`);
  }

  return {
    item: sampleAlias(itemBucket.aliasTable, random),
    rollCount: nextRollCount,
    isSurge,
    totalLuck,
  };
}
