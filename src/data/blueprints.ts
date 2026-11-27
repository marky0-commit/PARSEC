import type { BlueprintDefinition } from '../types';

/**
 * Four permanent passive Blueprints, unlocked once per run with **Energy only**.
 *
 * v1.0.0 balance ladder — no Vault item ever gates a Blueprint:
 * - Flux Harvester (early, 250 E) pays +12% Energy gain, the smallest useful
 *   push while duplicate conversions are still cheap.
 * - Probability Stabilizer (mid, 1,250 E) pays +10% Luck.
 * - Resonance Condenser (late, 5,000 E) pays +5% Luck and +5% Energy, kept
 *   deliberately below a single maxed Starlight ladder.
 * - Singularity Horizon Matrix (endgame, 20,000 E) pays +8% Big Crunch
 *   Starlight and still faces the zero-progress Crunch guard.
 *
 * Aggregate for all four: +15% Luck, +17% Energy, +8% Crunch Starlight, for
 * 26,500 Energy. Nothing here touches the reel or the roll gate. Unlocks live
 * in `SaveState.unlockedBlueprints` and are cleared by a Big Crunch, so the
 * passives are permanent only for the current run.
 *
 * The bonuses are summed once per unlock set (see `engine/blueprints.ts`) so
 * the roll loop only ever reads a cached aggregate.
 */
export const blueprints: readonly BlueprintDefinition[] = [
  {
    id: 'flux-harvester',
    name: 'Flux Harvester',
    description:
      'Draws a little more out of every salvage, adding +12% Energy from duplicate conversion and auto-salvage for this run.',
    stage: 'early',
    energyCost: 250,
    bonuses: [{ kind: 'energyGain', percent: 0.12 }],
  },
  {
    id: 'probability-stabilizer',
    name: 'Probability Stabilizer',
    description:
      'Holds the observation band steady, adding +10% Luck to every roll for this run.',
    stage: 'mid',
    energyCost: 1_250,
    bonuses: [{ kind: 'luck', percent: 0.1 }],
  },
  {
    id: 'resonance-condenser',
    name: 'Resonance Condenser',
    description:
      'Condenses duplicate signal into both stats, adding +5% Luck and +5% Energy gain for this run — weaker than a maxed Starlight ladder by design.',
    stage: 'late',
    energyCost: 5_000,
    bonuses: [
      { kind: 'luck', percent: 0.05 },
      { kind: 'energyGain', percent: 0.05 },
    ],
  },
  {
    id: 'singularity-horizon-matrix',
    name: 'Singularity Horizon Matrix',
    description:
      'Sharpens the collapse, adding +8% Big Crunch Starlight for this run. A run that sacrifices nothing still pays 0.',
    stage: 'endgame',
    energyCost: 20_000,
    bonuses: [{ kind: 'starlight', percent: 0.08 }],
  },
];

const blueprintsById: ReadonlyMap<string, BlueprintDefinition> = new Map(
  blueprints.map((blueprint) => [blueprint.id, blueprint]),
);

export const blueprintIds: ReadonlySet<string> = new Set(
  blueprints.map((blueprint) => blueprint.id),
);

export function getBlueprint(
  blueprintId: string,
): BlueprintDefinition | undefined {
  return blueprintsById.get(blueprintId);
}
