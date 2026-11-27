import type { TierId } from '../../types';

interface RevealOverlayProps {
  tierId: TierId;
}

export function RevealOverlay({ tierId }: RevealOverlayProps) {
  return (
    <div
      className="reveal-overlay"
      data-tier={tierId}
      aria-hidden="true"
    />
  );
}
