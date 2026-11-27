import type { SaveState } from '../types';
import { formatCompactNumber } from '../engine/format';

interface TopHudProps {
  state: SaveState;
  discoveredCount: number;
  onOpenStats: () => void;
}

export function TopHud({ state, discoveredCount, onOpenStats }: TopHudProps) {
  return (
    <header className="top-hud">
      <a className="brand" href="#" aria-label="PARSEC home">
        <span className="brand-mark" aria-hidden="true">
          <img src="/brand-mark.png" alt="" draggable={false} />
        </span>
        <span>PARSEC</span>
      </a>
      <div className="hud-stats" aria-label="Collection statistics">
        <div className="hud-stat">
          <span className="hud-label">ROLLS</span>
          <strong>{formatCompactNumber(state.rollCount)}</strong>
        </div>
        <div className="hud-stat">
          <span className="hud-label">DISCOVERED</span>
          <strong>{formatCompactNumber(discoveredCount)}</strong>
        </div>
        <div className="hud-stat energy-stat">
          <span className="hud-label">ENERGY</span>
          <strong>{formatCompactNumber(state.energy)}</strong>
        </div>
      </div>
      <button
        className="stats-open-button"
        type="button"
        onClick={onOpenStats}
        aria-label="Open Stats and Settings"
      >
        STATS
      </button>
    </header>
  );
}
