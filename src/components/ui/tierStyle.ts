import type { CSSProperties } from 'react';
import { getTierPalette } from '../../data/rarity';
import type { TierId } from '../../types';

/**
 * Exposes the rarity palette as CSS custom properties so plain CSS can style
 * accent lines, typography and glows without duplicating hex values.
 */
export function getTierStyle(tierId: TierId): CSSProperties {
  const palette = getTierPalette(tierId);

  return {
    '--tier-accent': palette.accent,
    '--tier-text': palette.text,
    '--tier-glow': palette.glow ?? 'transparent',
  } as CSSProperties;
}
