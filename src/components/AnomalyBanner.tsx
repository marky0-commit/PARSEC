import { useEffect } from 'react';
import { tiers } from '../data';
import { useAnomalyCycle } from '../hooks/useAnomaly';
import type { AnomalyDefinition } from '../types';

interface AnomalyBannerProps {
  onActiveAnomalyChange: (anomaly: AnomalyDefinition | null) => void;
}

function formatTime(milliseconds: number): string {
  const totalSeconds = Math.ceil(milliseconds / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function AnomalyBanner({
  onActiveAnomalyChange,
}: AnomalyBannerProps) {
  const snapshot = useAnomalyCycle();
  const { activeAnomaly } = snapshot;

  useEffect(() => {
    onActiveAnomalyChange(activeAnomaly);
  }, [activeAnomaly, onActiveAnomalyChange]);

  const tierName = activeAnomaly
    ? tiers.find((tier) => tier.id === activeAnomaly.tierId)?.name
    : undefined;

  return (
    <aside
      className={`anomaly-banner${activeAnomaly ? ' anomaly-banner-active' : ''}`}
      aria-label="Timed anomaly status"
    >
      {activeAnomaly ? (
        <>
          <span className="anomaly-indicator" aria-hidden="true" />
          <div className="anomaly-copy">
            <span className="anomaly-state">ANOMALY ACTIVE</span>
            <strong>{activeAnomaly.name}</strong>
            <p>{activeAnomaly.description}</p>
          </div>
          <div className="anomaly-boost">
            <strong>{activeAnomaly.multiplier}×</strong>
            <span>{tierName} weight</span>
            <small>{formatTime(snapshot.millisecondsRemaining)} left</small>
          </div>
        </>
      ) : (
        <>
          <span className="anomaly-indicator" aria-hidden="true" />
          <div className="anomaly-copy">
            <span className="anomaly-state">ANOMALY WINDOW</span>
            <strong>Quiet skies</strong>
            <p>A real astronomical event will alter one tier’s drop weight.</p>
          </div>
          <div className="anomaly-boost">
            <span>NEXT EVENT</span>
            <strong>{formatTime(snapshot.millisecondsUntilNext)}</strong>
          </div>
        </>
      )}
    </aside>
  );
}
