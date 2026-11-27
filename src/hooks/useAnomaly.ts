import { useEffect, useRef, useState } from 'react';
import { anomalies } from '../data';
import type { AnomalyDefinition } from '../types';

export const ANOMALY_INTERVAL_MS = 5 * 60 * 1_000;
export const ANOMALY_DURATION_MS = 60 * 1_000;

export interface AnomalySnapshot {
  activeAnomaly: AnomalyDefinition | null;
  millisecondsUntilNext: number;
  millisecondsRemaining: number;
}

export function getAnomalySnapshot(
  startedAt: number,
  now: number,
): AnomalySnapshot {
  const elapsed = Math.max(0, now - startedAt);
  const cycle = Math.floor(elapsed / ANOMALY_INTERVAL_MS);
  const cycleElapsed = elapsed % ANOMALY_INTERVAL_MS;
  const isActive = cycle > 0 && cycleElapsed < ANOMALY_DURATION_MS;
  const anomalyIndex = isActive
    ? (cycle - 1) % anomalies.length
    : -1;

  return {
    activeAnomaly: anomalyIndex >= 0 ? anomalies[anomalyIndex] : null,
    millisecondsUntilNext: ANOMALY_INTERVAL_MS - cycleElapsed,
    millisecondsRemaining: isActive
      ? ANOMALY_DURATION_MS - cycleElapsed
      : 0,
  };
}

export function useAnomalyCycle(): AnomalySnapshot {
  const startedAt = useRef(Date.now());
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  return getAnomalySnapshot(startedAt.current, now);
}
