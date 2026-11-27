import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { allItems, tiers } from '../data';
import {
  APP_NAME,
  APP_VERSION,
  CREATOR_HANDLE,
  CREATOR_NAME,
} from '../data/appInfo';
import { formatCompactNumber } from '../engine/format';
import { serializeSaveBackup } from '../engine/storage';
import type { MilestoneStatus, SaveState } from '../types';

interface StatsSettingsModalProps {
  state: SaveState;
  milestones: readonly MilestoneStatus[];
  sessionStartedAt: number;
  sessionStartRollCount: number;
  importError: string | null;
  onImport: (serialized: string) => void;
  onClearImportError: () => void;
  onOpenAbout: () => void;
  onClose: () => void;
}

function getRarestFind(state: SaveState) {
  return allItems.reduce<(typeof allItems)[number] | undefined>(
    (rarest, item) => {
      if (!state.discoveredItems[item.id]) {
        return rarest;
      }

      const tier = tiers.find((candidate) => candidate.id === item.tierId);
      const currentRarestTier = rarest
        ? tiers.find((candidate) => candidate.id === rarest.tierId)
        : undefined;
      const score = tier ? tier.baseOdds / item.weight : 0;
      const rarestScore =
        rarest && currentRarestTier
          ? currentRarestTier.baseOdds / rarest.weight
          : -1;

      return score > rarestScore ? item : rarest;
    },
    undefined,
  );
}

function formatMilestoneReward(milestone: MilestoneStatus): string {
  const rewards: string[] = [];
  if (milestone.reward.bonusLuckPercent > 0) {
    rewards.push(
      `+${Math.round(milestone.reward.bonusLuckPercent * 100)}% Luck`,
    );
  }
  if (milestone.reward.bonusRollSpeedPercent > 0) {
    rewards.push(
      `+${Math.round(milestone.reward.bonusRollSpeedPercent * 100)}% Roll Speed`,
    );
  }
  if (milestone.reward.vaultSlots > 0) {
    rewards.push(`+${milestone.reward.vaultSlots} Vault slots`);
  }
  return rewards.join(' · ');
}

export function StatsSettingsModal({
  state,
  milestones,
  sessionStartedAt,
  sessionStartRollCount,
  importError,
  onImport,
  onClearImportError,
  onOpenAbout,
  onClose,
}: StatsSettingsModalProps) {
  const [now, setNow] = useState(Date.now());
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const rarestFind = getRarestFind(state);
  const elapsedSeconds = Math.max((now - sessionStartedAt) / 1_000, 1);
  const rollsPerSecond = Math.max(
    0,
    (state.rollCount - sessionStartRollCount) / elapsedSeconds,
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  function handleExport() {
    const file = new Blob([serializeSaveBackup(state)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = `parsec-save-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function handleImport(
    event: ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) {
      return;
    }

    setFileError(null);
    onClearImportError();
    try {
      onImport(await file.text());
    } catch (error) {
      setFileError(
        error instanceof Error ? error.message : 'Could not read the backup file.',
      );
    }
  }

  return (
    <div className="stats-modal-backdrop">
      <section
        className="stats-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stats-modal-title"
      >
        <header className="stats-modal-header">
          <div>
            <p className="synthesis-eyebrow">LOCAL PROGRESS</p>
            <h2 id="stats-modal-title">Stats &amp; Settings</h2>
          </div>
          <button
            className="stats-modal-close"
            type="button"
            onClick={onClose}
            aria-label="Close Stats and Settings"
          >
            ×
          </button>
        </header>

        <div className="stats-grid">
          <div>
            <span>ROLLS / SEC</span>
            <strong>{rollsPerSecond.toFixed(2)}</strong>
          </div>
          <div>
            <span>RAREST FIND</span>
            <strong>{rarestFind?.name ?? '—'}</strong>
          </div>
          <div>
            <span>TOTAL ROLLS</span>
            <strong>{formatCompactNumber(state.rollCount)}</strong>
          </div>
          <div>
            <span>BIG CRUNCHES</span>
            <strong>{formatCompactNumber(state.bigCrunchCount)}</strong>
          </div>
          <div>
            <span>STARLIGHT</span>
            <strong>✦ {formatCompactNumber(state.starlight)}</strong>
          </div>
        </div>

        <section className="milestone-section">
          <div className="stats-section-heading">
            <h3>Milestones</h3>
            <span>
              {milestones.filter((milestone) => milestone.unlocked).length} /{' '}
              {milestones.length} UNLOCKED
            </span>
          </div>
          <ul className="milestone-list">
            {milestones.map((milestone) => (
              <li
                className={`milestone-entry${milestone.unlocked ? ' milestone-entry-unlocked' : ''}`}
                key={milestone.id}
              >
                <div>
                  <strong>{milestone.name}</strong>
                  <span>{formatMilestoneReward(milestone)}</span>
                </div>
                <span className="milestone-progress">
                  {milestone.unlocked
                    ? 'UNLOCKED'
                    : `${formatCompactNumber(Math.min(milestone.progress, milestone.target))} / ${formatCompactNumber(milestone.target)}`}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="backup-section">
          <div className="stats-section-heading">
            <h3>Save Backup</h3>
            <span>STORED ON THIS DEVICE</span>
          </div>
          <p>Export a JSON copy or import a validated PARSEC save file.</p>
          <div className="backup-actions">
            <button
              className="backup-button"
              type="button"
              onClick={handleExport}
            >
              EXPORT JSON
            </button>
            <button
              className="backup-button"
              type="button"
              onClick={() => fileInput.current?.click()}
            >
              IMPORT JSON
            </button>
            <input
              ref={fileInput}
              className="visually-hidden"
              type="file"
              accept=".json,application/json"
              onChange={(event) => void handleImport(event)}
              aria-label="Choose a PARSEC JSON save backup"
            />
          </div>
          {(importError || fileError) && (
            <p className="backup-error" role="alert">
              {importError ?? fileError}
            </p>
          )}
        </section>

        <section className="backup-section about-section">
          <div className="stats-section-heading">
            <h3>About</h3>
            <span>
              {APP_NAME} · v{APP_VERSION}
            </span>
          </div>
          <p>
            Created &amp; developed by {CREATOR_NAME} ({CREATOR_HANDLE}).
          </p>
          <div className="backup-actions">
            <button
              className="backup-button about-open-button"
              type="button"
              onClick={onOpenAbout}
            >
              ABOUT &amp; CREDITS
            </button>
          </div>
        </section>
      </section>
    </div>
  );
}
