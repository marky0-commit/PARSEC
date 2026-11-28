import type { BlueprintDefinition } from '../types';

/**
 * Eight permanent passive Blueprints, unlocked once per run with **Energy only**.
 *
 * v1.0.0 balance ladder — no Vault item ever gates a Blueprint. Costs climb
 * steeply while each stat payoff stays deliberately small, so the passives are
 * a slow Energy sink rather than a replacement for the Starlight ladders:
 * - Flux Harvester (early, 1,200 E) pays +6% Energy gain.
 * - Probability Stabilizer (mid, 6,000 E) pays +5% Luck.
 * - Cryo-Signal Relay (mid, 25,000 E) pays +7% Energy gain.
 * - Resonance Condenser (late, 85,000 E) pays +3% Luck and +3% Energy gain.
 * - Deep-Field Interferometer (late, 275,000 E) pays +6% Luck.
 * - Singularity Horizon Matrix (endgame, 750,000 E) pays +4% Big Crunch
 *   Starlight and still faces the zero-progress Crunch guard.
 * - Eventide Collector (endgame, 2,200,000 E) pays +4% Luck and +4% Energy.
 * - Omega Collapse Manifold (endgame, 6,500,000 E) pays +5% Big Crunch
 *   Starlight, also behind the zero-progress Crunch guard.
 *
 * Aggregate for all eight: +18% Luck, +20% Energy, +9% Crunch Starlight, for
 * 9,842,200 Energy. Nothing here touches the reel or the roll gate. Unlocks
 * live in `SaveState.unlockedBlueprints` and are cleared by a Big Crunch, so
 * the passives are permanent only for the current run.
 *
 * The bonuses are summed once per unlock set (see `engine/blueprints.ts`) so
 * the roll loop only ever reads a cached aggregate.
 */
export const blueprints: readonly BlueprintDefinition[] = [
  {
    id: 'flux-harvester',
    name: 'Flux Harvester',
    description:
      'Draws a little more out of every salvage, adding +6% Energy from duplicate conversion and auto-salvage for this run.',
    stage: 'early',
    energyCost: 1_200,
    bonuses: [{ kind: 'energyGain', percent: 0.06 }],
  },
  {
    id: 'probability-stabilizer',
    name: 'Probability Stabilizer',
    description:
      'Holds the observation band steady, adding +5% Luck to every roll for this run.',
    stage: 'mid',
    energyCost: 6_000,
    bonuses: [{ kind: 'luck', percent: 0.05 }],
  },
  {
    id: 'cryo-signal-relay',
    name: 'Cryo-Signal Relay',
    description:
      'Chills the signal chain into a cleaner feed, adding +7% Energy gain for this run.',
    stage: 'mid',
    energyCost: 25_000,
    bonuses: [{ kind: 'energyGain', percent: 0.07 }],
  },
  {
    id: 'resonance-condenser',
    name: 'Resonance Condenser',
    description:
      'Condenses duplicate signal into both stats, adding +3% Luck and +3% Energy gain for this run — weaker than a maxed Starlight ladder by design.',
    stage: 'late',
    energyCost: 85_000,
    bonuses: [
      { kind: 'luck', percent: 0.03 },
      { kind: 'energyGain', percent: 0.03 },
    ],
  },
  {
    id: 'deep-field-interferometer',
    name: 'Deep-Field Interferometer',
    description:
      'Resolves faint background structure, adding +6% Luck to every roll for this run.',
    stage: 'late',
    energyCost: 275_000,
    bonuses: [{ kind: 'luck', percent: 0.06 }],
  },
  {
    id: 'singularity-horizon-matrix',
    name: 'Singularity Horizon Matrix',
    description:
      'Sharpens the collapse, adding +4% Big Crunch Starlight for this run. A run that sacrifices nothing still pays 0.',
    stage: 'endgame',
    energyCost: 750_000,
    bonuses: [{ kind: 'starlight', percent: 0.04 }],
  },
  {
    id: 'eventide-collector',
    name: 'Eventide Collector',
    description:
      'Sweeps the dusk band for residual signal, adding +4% Luck and +4% Energy gain for this run.',
    stage: 'endgame',
    energyCost: 2_200_000,
    bonuses: [
      { kind: 'luck', percent: 0.04 },
      { kind: 'energyGain', percent: 0.04 },
    ],
  },
  {
    id: 'omega-collapse-manifold',
    name: 'Omega Collapse Manifold',
    description:
      'Bends the final collapse, adding +5% Big Crunch Starlight for this run. A run that sacrifices nothing still pays 0.',
    stage: 'endgame',
    energyCost: 6_500_000,
    bonuses: [{ kind: 'starlight', percent: 0.05 }],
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
