import { applyRollToSave } from './gameplay';
import { getRollCooldownMs } from './rollSpeed';
import { removeExpiredTimedBoosters } from './boosters';
import type { OfflineProgressSummary, SaveState } from '../types';

const MAX_OFFLINE_TIME_MS = 4 * 60 * 60 * 1_000;
const OFFLINE_SPEED_RATIO = 0.25;

export interface OfflineProgressResult {
  state: SaveState;
  summary: OfflineProgressSummary | null;
}

export function applyOfflineProgress(
  savedState: SaveState,
  now = Date.now(),
  random: () => number = Math.random,
): OfflineProgressResult {
  const elapsedMs = Math.max(0, now - savedState.lastSavedTimestamp);
  const creditedTimeMs = Math.min(elapsedMs, MAX_OFFLINE_TIME_MS);
  const stateAtLoad: SaveState = {
    ...savedState,
    lastSavedTimestamp: now,
    activeBoosters: removeExpiredTimedBoosters(savedState.activeBoosters, now),
  };
  const cooldownMs = getRollCooldownMs(stateAtLoad, now);
  const rollsToGrant = Math.floor(
    (creditedTimeMs * OFFLINE_SPEED_RATIO) / cooldownMs,
  );

  if (rollsToGrant === 0) {
    return { state: stateAtLoad, summary: null };
  }

  let state = stateAtLoad;
  let newDiscoveries = 0;
  let energyEarned = 0;

  for (let index = 0; index < rollsToGrant; index += 1) {
    const previousEnergy = state.energy;
    const { state: nextState, isNewDiscovery } = applyRollToSave(
      state,
      now,
      random,
    );
    if (isNewDiscovery) {
      newDiscoveries += 1;
    }
    energyEarned += nextState.energy - previousEnergy;
    state = nextState;
  }

  return {
    state,
    summary: {
      creditedTimeMs,
      rollsEarned: rollsToGrant,
      newDiscoveries,
      energyEarned,
    },
  };
}
