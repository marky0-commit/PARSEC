import type {
  StarlightLeveledUpgrade,
  StarlightUpgradeLevel,
} from '../types';

interface LevelSeed {
  /** Starlight spent from the bank to reach this level. */
  cost: number;
  /** Lifetime Starlight gate; defaults to the cost, the v1.0.0 convention. */
  unlockAtTotalStarlight?: number;
  /** Big Crunch gate; defaults to 0 (no Crunch requirement). */
  requiredBigCrunches?: number;
  /** Multiplicative Luck bonus of this rung (0.06 = ×1.06). */
  luckMultiplierBonus?: number;
  /** Multiplicative Energy-gain bonus of this rung (0.06 = ×1.06). */
  energyGainMultiplierBonus?: number;
  /** Absolute reel multiplier of this rung (1 = 2 s baseline). */
  rollSpeedMultiplier?: number;
}

/**
 * Builds one validated rung. Costs and gates are money, so they must be safe
 * integers; bonuses must be finite and non-negative, and the reel rung stays at
 * or above the v1.0.0 baseline. A malformed seed throws at module load instead of
 * producing a purchasable `NaN` rung.
 */
function level(seed: LevelSeed): StarlightUpgradeLevel {
  const rung: StarlightUpgradeLevel = {
    cost: seed.cost,
    unlockAtTotalStarlight: seed.unlockAtTotalStarlight ?? seed.cost,
    requiredBigCrunches: seed.requiredBigCrunches ?? 0,
    luckMultiplierBonus: seed.luckMultiplierBonus ?? 0,
    energyGainMultiplierBonus: seed.energyGainMultiplierBonus ?? 0,
    rollSpeedMultiplier: seed.rollSpeedMultiplier ?? 1,
  };

  if (!Number.isSafeInteger(rung.cost) || rung.cost < 1) {
    throw new Error('Starlight level cost must be a positive integer.');
  }
  if (
    !Number.isSafeInteger(rung.unlockAtTotalStarlight) ||
    rung.unlockAtTotalStarlight < 0
  ) {
    throw new Error('Starlight level lifetime gate must be a safe integer.');
  }
  if (
    !Number.isSafeInteger(rung.requiredBigCrunches) ||
    rung.requiredBigCrunches < 0
  ) {
    throw new Error('Starlight level Big Crunch gate must be a safe integer.');
  }
  for (const bonus of [
    rung.luckMultiplierBonus,
    rung.energyGainMultiplierBonus,
  ]) {
    if (!Number.isFinite(bonus) || bonus < 0 || bonus > 10) {
      throw new Error('Starlight level percentage bonus is out of range.');
    }
  }
  if (
    !Number.isFinite(rung.rollSpeedMultiplier) ||
    rung.rollSpeedMultiplier < 1
  ) {
    throw new Error('Starlight level reel multiplier must be at least 1.');
  }

  return rung;
}

export const starlightUpgrades: readonly StarlightLeveledUpgrade[] = [
  /**
   * Core multiplier ladders. Every rung multiplies the lifetime-Starlight
   * multiplier, so a six-level Lens is ×1.06^6 = ×1.4185 Luck — deliberately
   * modest next to the lifetime curve (`1 + 0.02 × lifetime`), which is the main
   * long-run source of power.
   */
  {
    kind: 'leveled',
    id: 'starlight-lens',
    name: 'Starlight Lens',
    description:
      'Refracts Starlight into a sharper observation lattice: +6% multiplicative Luck per level, up to +42% at level 6.',
    levels: [
      level({ cost: 10, luckMultiplierBonus: 0.06 }),
      level({ cost: 22, luckMultiplierBonus: 0.06 }),
      level({ cost: 48, luckMultiplierBonus: 0.06 }),
      level({ cost: 105, luckMultiplierBonus: 0.06 }),
      level({ cost: 230, luckMultiplierBonus: 0.06 }),
      level({ cost: 500, luckMultiplierBonus: 0.06 }),
    ],
  },
  {
    kind: 'leveled',
    id: 'nebular-reservoir',
    name: 'Nebular Reservoir',
    description:
      'Condenses nebular gas into spendable Energy: +6% multiplicative Energy gain per level, up to +42% at level 6.',
    levels: [
      level({ cost: 12, energyGainMultiplierBonus: 0.06 }),
      level({ cost: 26, energyGainMultiplierBonus: 0.06 }),
      level({ cost: 58, energyGainMultiplierBonus: 0.06 }),
      level({ cost: 128, energyGainMultiplierBonus: 0.06 }),
      level({ cost: 280, energyGainMultiplierBonus: 0.06 }),
      level({ cost: 620, energyGainMultiplierBonus: 0.06 }),
    ],
  },
  /**
   * Deliberately expensive: the first rung costs 60 Starlight for +5% to both
   * stats (six times the Lens' price for a smaller single-stat bonus), and each
   * following rung costs ~3.2× the last. At the cap (level 8) it is ×1.4775 to
   * both Luck and Energy gain, so it outscales a single maxed Lens overall while
   * never being the cheap first purchase it used to be.
   */
  {
    kind: 'leveled',
    id: 'cosmic-convergence',
    name: 'Cosmic Convergence',
    description:
      'Bends Luck and Energy gain together: +5% multiplicative to both per level, up to +48% each at level 8. Each rung costs about 3.2× the previous one.',
    levels: [
      level({
        cost: 60,
        luckMultiplierBonus: 0.05,
        energyGainMultiplierBonus: 0.05,
      }),
      level({
        cost: 195,
        luckMultiplierBonus: 0.05,
        energyGainMultiplierBonus: 0.05,
      }),
      level({
        cost: 630,
        luckMultiplierBonus: 0.05,
        energyGainMultiplierBonus: 0.05,
      }),
      level({
        cost: 2_050,
        luckMultiplierBonus: 0.05,
        energyGainMultiplierBonus: 0.05,
      }),
      level({
        cost: 6_650,
        luckMultiplierBonus: 0.05,
        energyGainMultiplierBonus: 0.05,
      }),
      level({
        cost: 21_600,
        luckMultiplierBonus: 0.05,
        energyGainMultiplierBonus: 0.05,
      }),
      level({
        cost: 70_000,
        luckMultiplierBonus: 0.05,
        energyGainMultiplierBonus: 0.05,
      }),
      level({
        cost: 227_000,
        luckMultiplierBonus: 0.05,
        energyGainMultiplierBonus: 0.05,
      }),
    ],
  },
  /**
   * Endgame roll-speed ladder. Levels are bought in order and each one shortens
   * the *reel itself* (`REEL_BASE_DURATION_MS / rollSpeedMultiplier`), which the
   * gate and its floor both derive from — so manual and AUTO stay identical by
   * construction, and the tick list is re-thinned per spin so clicks never pile
   * into a buzz. Gated on Big Crunches as well as lifetime Starlight, so it can
   * never be bought inside the first run.
   */
  {
    kind: 'leveled',
    id: 'starlight-overdrive',
    name: 'Starlight Overdrive',
    description:
      'Compresses the spin: every roll — hand-played or AUTO — runs at 2×, 3× then 4× reel speed. Ticks are re-spaced per spin, never sped up in pitch.',
    levels: [
      level({
        cost: 200,
        unlockAtTotalStarlight: 200,
        requiredBigCrunches: 2,
        rollSpeedMultiplier: 2,
      }),
      level({
        cost: 900,
        unlockAtTotalStarlight: 1_000,
        requiredBigCrunches: 3,
        rollSpeedMultiplier: 3,
      }),
      level({
        cost: 3_500,
        unlockAtTotalStarlight: 4_000,
        requiredBigCrunches: 5,
        rollSpeedMultiplier: 4,
      }),
    ],
  },
];

const upgradesById: ReadonlyMap<string, StarlightLeveledUpgrade> = new Map(
  starlightUpgrades.map((upgrade) => [upgrade.id, upgrade]),
);

export function getStarlightUpgrade(
  upgradeId: string,
): StarlightLeveledUpgrade | undefined {
  return upgradesById.get(upgradeId);
}

