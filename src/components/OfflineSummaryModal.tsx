import type { OfflineProgressSummary } from '../types';
import { formatCompactNumber } from '../engine/format';

interface OfflineSummaryModalProps {
  summary: OfflineProgressSummary;
  onDismiss: () => void;
}

function formatDuration(durationMs: number): string {
  const totalMinutes = Math.floor(durationMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${Math.max(1, minutes)}m`;
}

export function OfflineSummaryModal({
  summary,
  onDismiss,
}: OfflineSummaryModalProps) {
  return (
    <div className="offline-summary-backdrop">
      <section
        className="offline-summary-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="offline-summary-title"
      >
        <p className="offline-summary-eyebrow">OBSERVATIONS COMPLETE</p>
        <h2 id="offline-summary-title">While you were away</h2>
        <p className="offline-summary-duration">
          Up to {formatDuration(summary.creditedTimeMs)} at 25% speed
        </p>
        <dl className="offline-summary-stats">
          <div>
            <dt>OBSERVATIONS</dt>
            <dd>{formatCompactNumber(summary.rollsEarned)}</dd>
          </div>
          <div>
            <dt>NEW DISCOVERIES</dt>
            <dd>{formatCompactNumber(summary.newDiscoveries)}</dd>
          </div>
          <div>
            <dt>ENERGY EARNED</dt>
            <dd>{formatCompactNumber(summary.energyEarned)}</dd>
          </div>
        </dl>
        <button
          className="offline-summary-dismiss"
          type="button"
          onClick={onDismiss}
          autoFocus
        >
          CONTINUE
        </button>
      </section>
    </div>
  );
}
