import type { HexColor, TierId } from '../types';

/**
 * Presentation-only rarity palette keyed by the existing scale tiers.
 * `accent` drives borders/pointer lines and the high-rarity aura tint, `text`
 * drives high-contrast typography (plus the aura ring and motes), and `glow` is
 * the optional text-shadow / mote glow color for higher rarities.
 *
 * This is deliberately kept out of the RNG/data catalog so roll results and
 * save data never depend on visual tuning.
 */
export interface TierPalette {
  accent: HexColor;
  text: HexColor;
  glow: HexColor | null;
}

export const TIER_PALETTE: Readonly<Record<TierId, TierPalette>> = {
  earth: {
    accent: '#5f9e76',
    text: '#b8e3c6',
    glow: null,
  },
  solar: {
    accent: '#5b93d8',
    text: '#a9d0ff',
    glow: null,
  },
  galaxy: {
    accent: '#957bdd',
    text: '#d0bcff',
    glow: '#7a54d0',
  },
  extragalactic: {
    accent: '#6d9be5',
    text: '#b6d2ff',
    glow: '#3f7bd0',
  },
  cosmic: {
    accent: '#e1be7b',
    text: '#f6e2b4',
    glow: '#c08f34',
  },
};

export function getTierPalette(tierId: TierId): TierPalette {
  return TIER_PALETTE[tierId];
}

/**
 * Rarity-ladder index where the "high rarity" juice starts (Galaxy and above by
 * default: animated rarity aura, reveal overlay, screen shake and haptic).
 * Retune the whole celebration threshold from this single value.
 */
export const RARE_REVEAL_TIER_INDEX = 2;
