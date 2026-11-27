import { useEffect, useRef, useState, type RefObject } from 'react';
import { tiers } from '../data';
import { playReveal, unlockAudio } from '../engine/audio';
import { formatCompactNumber } from '../engine/format';
import type { CosmicItem, SaveState, TierId } from '../types';
import { RollReel } from './ui/RollReel';
import { getTierStyle } from './ui/tierStyle';

interface RollStageProps {
  state: SaveState;
  latestItem: CosmicItem | undefined;
  isNewDiscovery: boolean;
  cooldownMs: number;
  /** Strip length for the current reel speed (2000 / 1000 / 667 / 500 ms). */
  reelMs: number;
  /** 1 = v1.0.0 baseline; 2-4 come from the Starlight Overdrive endgame ladder. */
  rollSpeedMultiplier: number;
  coolingDown: boolean;
  rolling: boolean;
  queued: boolean;
  autoRoll: boolean;
  soundMuted: boolean;
  /**
   * Exposes the reveal card so the rarity aura can centre its layer stack on the
   * rolled result instead of on the viewport.
   */
  revealRef?: RefObject<HTMLElement>;
  onRoll: () => void;
  onAutoRollChange: (enabled: boolean) => void;
  onToggleSound: () => void;
  onSalvageThresholdChange: (threshold: SaveState['autoSalvageThreshold']) => void;
  onSettled: (rollCount: number, tierId: TierId) => void;
}

interface RevealedRoll {
  item: CosmicItem;
  rollCount: number;
  isSurge: boolean;
}

interface ActiveSpin extends RevealedRoll {
  durationMs: number;
}

type RollPhase = 'ready' | 'rolling' | 'queued' | 'charging';

const PHASE_LABELS: Record<RollPhase, string> = {
  ready: 'ROLL',
  rolling: 'ROLLING',
  queued: 'QUEUED',
  charging: 'CHARGING',
};

const salvageOptions = [
  { value: 'off', label: 'Off' },
  { value: '10', label: '< 1 in 10' },
  { value: '100', label: '< 1 in 100' },
  { value: '1000', label: '< 1 in 1,000' },
] as const;

function getRollKey(state: SaveState): string | null {
  return state.lastRoll
    ? `${state.lastRoll.rollCount}:${state.lastRoll.itemId}`
    : null;
}

export function RollStage({
  state,
  latestItem,
  isNewDiscovery,
  cooldownMs,
  reelMs,
  rollSpeedMultiplier,
  coolingDown,
  rolling,
  queued,
  autoRoll,
  soundMuted,
  revealRef,
  onRoll,
  onAutoRollChange,
  onToggleSound,
  onSalvageThresholdChange,
  onSettled,
}: RollStageProps) {
  const [revealed, setRevealed] = useState<RevealedRoll | null>(() =>
    latestItem && state.lastRoll
      ? {
          item: latestItem,
          rollCount: state.lastRoll.rollCount,
          isSurge: state.lastRoll.isSurge,
        }
      : null,
  );
  const [spin, setSpin] = useState<ActiveSpin | null>(null);
  const handledRollKey = useRef<string | null>(getRollKey(state));
  const handledRollCount = useRef(state.rollCount);
  const onSettledRef = useRef(onSettled);

  onSettledRef.current = onSettled;

  // One reel, one gate: manual and AUTO both spin the same strip (`reelMs`, from
  // the shared `getRollTiming`) and then wait for the very same `cooldownMs`, so
  // the strip, the tick count and the countdown bar always agree on how long a
  // cycle takes — at 1x and at every Overdrive level.

  useEffect(() => {
    const nextKey = getRollKey(state);
    if (nextKey === handledRollKey.current) {
      return;
    }

    const previousRollCount = handledRollCount.current;
    handledRollKey.current = nextKey;
    handledRollCount.current = state.rollCount;

    if (!nextKey || !latestItem || !state.lastRoll) {
      // Imported/reset save without a last roll: drop any reveal state.
      setSpin(null);
      setRevealed(null);
      return;
    }

    const nextRevealed: RevealedRoll = {
      item: latestItem,
      rollCount: state.lastRoll.rollCount,
      isSurge: state.lastRoll.isSurge,
    };

    // Imports/backups can replace the save with a lower or equal roll count;
    // show the restored result without animating or firing reveal effects.
    if (state.rollCount <= previousRollCount || reelMs <= 0) {
      setSpin(null);
      setRevealed(nextRevealed);

      if (state.rollCount > previousRollCount) {
        onSettledRef.current(nextRevealed.rollCount, nextRevealed.item.tierId);
      }

      return;
    }

    setSpin({
      ...nextRevealed,
      durationMs: reelMs,
    });
  }, [
    cooldownMs,
    latestItem,
    reelMs,
    state,
    state.lastRoll,
    state.rollCount,
  ]);

  const displayedTier = revealed
    ? tiers.find((tier) => tier.id === revealed.item.tierId)
    : undefined;
  const showNewBadge =
    !spin &&
    isNewDiscovery &&
    revealed !== null &&
    revealed.rollCount === state.lastRoll?.rollCount;
  // The button always reports which beat of the cycle we are in, so the gate
  // reads as rhythm instead of an unexplained disabled state.
  const phase: RollPhase = queued
    ? 'queued'
    : rolling
      ? 'rolling'
      : coolingDown
        ? 'charging'
        : 'ready';
  const showsUpcomingCount = phase === 'ready' || phase === 'queued';

  function handleRoll() {
    // Unlock/resume Web Audio inside the tap so the first reel is audible. The
    // pacing hook decides whether this roll starts now or is queued, so a tap
    // during the cooldown is acknowledged instead of silently dropped.
    void unlockAudio();
    onRoll();
  }

  function handleAutoRollChange() {
    if (!autoRoll) {
      void unlockAudio();
    }

    onAutoRollChange(!autoRoll);
  }

  function handleToggleSound() {
    if (soundMuted) {
      void unlockAudio();
    }

    onToggleSound();
  }

  function handleReelSettled() {
    if (!spin) {
      return;
    }

    const landed: RevealedRoll = {
      item: spin.item,
      rollCount: spin.rollCount,
      isSurge: spin.isSurge,
    };

    setSpin(null);
    setRevealed(landed);
    // Unbox flourish closes the beat: `playReveal` scales the metallic chime with
    // the rolled tier. AUTO gets the identical shape — the shared gate always
    // leaves the reveal room to ring, so nothing ever has to be squeezed or
    // stacked, and the chime itself is never sped up or pitch-shifted.
    playReveal(tiers.findIndex((tier) => tier.id === spin.item.tierId));
    onSettled(spin.rollCount, spin.item.tierId);
  }

  return (
    <main className="roll-stage">
      <div className="stage-toolbar">
        <div className="stage-eyebrow">
          <span className="status-dot" />
          OFFLINE COLLECTION
        </div>
        <div className="stage-toggle-group">
          {rollSpeedMultiplier > 1 && (
            <span
              className="stage-speed-chip"
              title={`Starlight Overdrive: ${reelMs} ms reel, ${cooldownMs} ms cycle`}
            >
              <span className="toggle-pip" data-on="true" aria-hidden="true" />
              {rollSpeedMultiplier}× ROLL
            </span>
          )}
          <button
            className="stage-toggle"
            type="button"
            aria-pressed={!soundMuted}
            aria-label={soundMuted ? 'Enable reel sound' : 'Mute reel sound'}
            onClick={handleToggleSound}
          >
            <span
              className="toggle-pip"
              data-on={soundMuted ? 'false' : 'true'}
              aria-hidden="true"
            />
            {soundMuted ? 'SOUND OFF' : 'SOUND ON'}
          </button>
        </div>
      </div>

      <section
        ref={revealRef}
        className={`reveal-card${revealed?.isSurge ? ' reveal-card-surge' : ''}`}
        style={revealed ? getTierStyle(revealed.item.tierId) : undefined}
        aria-live={spin ? 'off' : 'polite'}
        aria-atomic="true"
      >
        {spin ? (
          <>
            <p className="result-tier">OBSERVING…</p>
            <RollReel
              winner={spin.item}
              rollCount={spin.rollCount}
              durationMs={spin.durationMs}
              onSettled={handleReelSettled}
            />
            <p className="result-scale">Resolving a new signal</p>
          </>
        ) : revealed && displayedTier ? (
          <>
            <p className="result-tier">
              {displayedTier.name}
              {showNewBadge && <span className="new-badge">NEW</span>}
            </p>
            <h1 className="result-name">{revealed.item.name}</h1>
            <p className="result-scale">{revealed.item.scale}</p>
            <p className="result-description">{revealed.item.description}</p>
            {revealed.isSurge && <span className="surge-label">2× SURGE</span>}
          </>
        ) : (
          <>
            <p className="result-tier">A universe awaits</p>
            <h1 className="result-name">Make your first roll</h1>
            <p className="result-scale">Earth to the observable horizon</p>
            <p className="result-description">
              Discover real objects and phenomena across five cosmic scales.
            </p>
          </>
        )}
      </section>

      <div className="roll-controls">
        <button
          className="roll-button"
          type="button"
          data-phase={phase}
          aria-disabled={coolingDown}
          aria-label={
            phase === 'ready'
              ? `Roll #${state.rollCount + 1}`
              : phase === 'queued'
                ? `Roll #${state.rollCount + 1} queued`
                : 'Recharging. Tap to queue the next roll.'
          }
          onClick={handleRoll}
        >
          <span className="roll-phase-dot" aria-hidden="true" />
          <span className="roll-button-label">{PHASE_LABELS[phase]}</span>
          <span className="roll-count-label">
            #
            {formatCompactNumber(
              state.rollCount + (showsUpcomingCount ? 1 : 0),
            )}
          </span>
          <span
            key={state.rollCount}
            className={`cooldown-bar${coolingDown ? ' cooldown-bar-active' : ''}`}
            style={{ animationDuration: `${cooldownMs}ms` }}
            aria-hidden="true"
          />
        </button>
        <button
          className={`auto-button${autoRoll ? ' auto-button-active' : ''}`}
          type="button"
          aria-pressed={autoRoll}
          onClick={handleAutoRollChange}
        >
          <span className="auto-indicator" />
          AUTO
        </button>
      </div>

      <div className="salvage-control">
        <label htmlFor="salvage-threshold">AUTO-SALVAGE DUPLICATES</label>
        <select
          id="salvage-threshold"
          value={state.autoSalvageThreshold}
          onChange={(event) =>
            onSalvageThresholdChange(
              event.target.value as SaveState['autoSalvageThreshold'],
            )
          }
        >
          {salvageOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <p className="salvage-note">
        Duplicate finds below the selected tier rarity become Energy.
      </p>
      <div className="pity-status" aria-label="Tier pity counters">
        <span>
          TIER 2+ <strong>{state.pityRollsSinceTier2Plus} / 25</strong>
        </span>
        <span>
          TIER 3+ <strong>{state.pityRollsSinceTier3Plus} / 150</strong>
        </span>
      </div>
    </main>
  );
}
