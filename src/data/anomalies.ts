import type { AnomalyDefinition } from '../types';

export const anomalies: readonly AnomalyDefinition[] = [
  {
    id: 'geomagnetic-storm',
    name: 'Geomagnetic Storm',
    description:
      'A solar-wind disturbance intensifies activity in Earth’s magnetosphere.',
    tierId: 'earth',
    multiplier: 2,
  },
  {
    id: 'solar-maximum',
    name: 'Solar Maximum',
    description:
      'The Sun’s magnetic cycle reaches a period of elevated activity.',
    tierId: 'solar',
    multiplier: 2,
  },
  {
    id: 'supernova-shockwave',
    name: 'Supernova Shockwave',
    description:
      'An expanding stellar blast wave sweeps through the interstellar medium.',
    tierId: 'galaxy',
    multiplier: 2,
  },
  {
    id: 'gravitational-lensing',
    name: 'Gravitational Lensing',
    description:
      'Massive foreground objects bend and magnify light from distant sources.',
    tierId: 'extragalactic',
    multiplier: 2,
  },
];
