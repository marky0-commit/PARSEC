import type { BlueprintDefinition } from '../types';

/**
 * Permanent passive Blueprints. Each one consumes a fixed ingredient set plus
 * Energy and then lives in `SaveState.unlockedBlueprints` until a Big Crunch.
 * The bonuses are summed once per craft (see `engine/blueprints.ts`) so the
 * roll loop only ever reads a cached aggregate.
 */
export const blueprints: readonly BlueprintDefinition[] = [
  {
    id: 'signal-amplifier',
    name: 'Signal Amplifier',
    description:
      'A tuned receiver lattice that permanently adds +8% Luck to every roll.',
    requirements: { kind: 'tier', tierId: 'earth', count: 25 },
    energyCost: 100,
    bonus: { kind: 'luck', percent: 0.08 },
  },
  {
    id: 'chrono-drive',
    name: 'Chrono Drive',
    description:
      'Re-times the observation clock, permanently reducing roll cooldown by 12%.',
    requirements: { kind: 'tier', tierId: 'solar', count: 25 },
    energyCost: 400,
    bonus: { kind: 'rollSpeed', percent: 0.12 },
  },
  {
    id: 'duplicate-siphon',
    name: 'Duplicate Siphon',
    description:
      'Splits repeat finds on the way in, permanently adding +25% duplicate Energy.',
    requirements: { kind: 'tier', tierId: 'galaxy', count: 30 },
    energyCost: 500,
    bonus: { kind: 'duplicateEnergy', percent: 0.25 },
  },
  {
    id: 'stellar-tap',
    name: 'Stellar Tap',
    description:
      'Taps stellar plasma into the reserve, permanently adding +20% to all Energy gains.',
    requirements: {
      kind: 'specific',
      items: {
        'solar-europa-subsurface-ocean': 1,
        'solar-titan-methane-lakes': 1,
        'earth-quartz-crystal': 3,
      },
    },
    energyCost: 750,
    bonus: { kind: 'energyGain', percent: 0.2 },
  },
  {
    id: 'luck-lattice',
    name: 'Luck Lattice',
    description:
      'An extragalactic interference pattern that permanently adds +18% Luck.',
    requirements: { kind: 'tier', tierId: 'extragalactic', count: 8 },
    energyCost: 1_200,
    bonus: { kind: 'luck', percent: 0.18 },
  },
  {
    id: 'crunch-prism',
    name: 'Crunch Prism',
    description:
      'Focuses collapse light, permanently adding +25% Big Crunch Starlight.',
    requirements: { kind: 'tier', tierId: 'cosmic', count: 3 },
    energyCost: 2_000,
    bonus: { kind: 'starlight', percent: 0.25 },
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
