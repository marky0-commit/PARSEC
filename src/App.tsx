import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  allItems,
  getEquippedRigBonuses,
  getMilestoneStatuses,
  tiers,
} from './data';
import { RARE_REVEAL_TIER_INDEX } from './data/rarity';
import { AboutModal } from './components/AboutModal';
import { AnomalyBanner } from './components/AnomalyBanner';
import { CodexTab } from './components/CodexTab';
import { OfflineSummaryModal } from './components/OfflineSummaryModal';
import { RollStage } from './components/RollStage';
import { StatsSettingsModal } from './components/StatsSettingsModal';
import { SynthesisTab } from './components/SynthesisTab';
import { TopHud } from './components/TopHud';
import { VaultTab } from './components/VaultTab';
import { RarityAura } from './components/ui/RarityAura';
import { RevealOverlay } from './components/ui/RevealOverlay';
import { setAudioMuted, playTick, unlockAudio } from './engine/audio';
import {
  loadAudioSettings,
  saveAudioSettings,
} from './engine/audioSettings';
import {
  loadRollPreferences,
  saveRollPreferences,
} from './engine/rollPreferences';
import type { RollPreferences } from './engine/rollPreferences';
import { triggerRareHaptic } from './engine/haptics';
import { getLastItem, useGame } from './hooks/useGame';
import { useRollControls } from './hooks/useRollControls';
import { getRollCooldownMs } from './engine/rollSpeed';
import type { AnomalyDefinition, TierId } from './types';
import './styles/app.css';

const REVEAL_DURATION_MS = 760;
type AppView = 'roll' | 'vault' | 'synthesis' | 'codex';

export default function App() {
  const [activeAnomaly, setActiveAnomaly] =
    useState<AnomalyDefinition | null>(null);
  const handleAnomalyChange = useCallback(
    (anomaly: AnomalyDefinition | null) => {
      setActiveAnomaly((current) =>
        current?.id === anomaly?.id ? current : anomaly,
      );
    },
    [],
  );
  const {
    status,
    saveError,
    actionError,
    performRoll,
    setAutoSalvageThreshold,
    expandVault,
    craftRecipe,
    equipRecipe,
    craftBooster,
    useBooster,
    convertDuplicate,
    convertAllDuplicates,
    salvageStack,
    craftBlueprint,
    buyBooster,
    setVaultSortPreferences,
    markVaultViewed,
    performCrunch,
    buyStarlightUpgrade,
    offlineSummary,
    dismissOfflineSummary,
    backupError,
    importSave,
    clearBackupError,
  } = useGame(activeAnomaly);
  const rigBonuses =
    status.kind === 'ready'
      ? getEquippedRigBonuses(status.state)
      : { bonusLuckPercent: 0, rollCooldownReductionMs: 0 };
  const cooldownMs = getRollCooldownMs(
    status.kind === 'ready' ? status.state : null,
  );
  // Auto-roll is a session action (it never auto-resumes on boot); the fast-spin
  // preference is persisted, because it is a device/comfort setting.
  const [autoRoll, setAutoRoll] = useState(false);
  const [rollPreferences, setRollPreferences] = useState<RollPreferences>(
    loadRollPreferences,
  );
  const controls = useRollControls({
    onRoll: performRoll,
    cooldownMs,
    autoRoll,
    fastRoll: rollPreferences.fastRoll,
  });
  const [view, setView] = useState<AppView>('roll');
  const [statsOpen, setStatsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [activeRareRoll, setActiveRareRoll] = useState<number | null>(null);
  const [rareAura, setRareAura] = useState<{
    tierId: TierId;
    rollCount: number;
  } | null>(null);
  const [settledRoll, setSettledRoll] = useState<{
    tierId: TierId;
    rollCount: number;
  } | null>(null);
  const [lastRollIsNew, setLastRollIsNew] = useState(false);
  const [rollStageEpoch, setRollStageEpoch] = useState(0);
  const [soundMuted, setSoundMuted] = useState(
    () => loadAudioSettings().muted,
  );
  const discoveredIdSet = useRef<Set<string> | null>(null);
  const handledRollCount = useRef<number | null>(null);
  // The reveal card the rarity aura centres itself on (see `RarityAura`).
  const revealCardRef = useRef<HTMLElement>(null);
  // Live view, read by the rare-reveal effect below. Deliberately a ref instead
  // of a dependency: re-running that effect on a tab change would fire the aura
  // and the haptic a second time for a roll that already settled.
  const viewRef = useRef<AppView>(view);
  viewRef.current = view;
  const sessionStats = useRef<{
    startedAt: number;
    startingRollCount: number;
  } | null>(null);
  if (status.kind === 'ready' && sessionStats.current === null) {
    sessionStats.current = {
      startedAt: Date.now(),
      startingRollCount: status.state.rollCount,
    };
  }

  const discoveredCount = useMemo(
    () =>
      status.kind === 'ready'
        ? Object.keys(status.state.discoveredItems).length
        : 0,
    [status],
  );

  // The Codex only renders the discovered subset. Keyed on the discovery map
  // itself (not the whole save) so unrelated re-renders — opening Stats, toggling
  // sound — never re-filter the 1,050-item catalog.
  const discoveredMap =
    status.kind === 'ready' ? status.state.discoveredItems : null;
  const discoveredItems = useMemo(
    () =>
      discoveredMap
        ? allItems.filter((item) => discoveredMap[item.id] === true)
        : [],
    [discoveredMap],
  );

  useEffect(() => {
    setAudioMuted(soundMuted);
    saveAudioSettings({ muted: soundMuted });
  }, [soundMuted]);

  // Device preference, validated on read by `normalizeRollPreferences`. It lives
  // outside SaveState on purpose, so export/import and `normalizeSaveState` are
  // untouched by it.
  useEffect(() => {
    saveRollPreferences(rollPreferences);
  }, [rollPreferences]);

  // Vault "NEW" markers clear once the player leaves the Vault, matching the
  // "subtle indicator until viewed in the Vault" behaviour from the spec.
  const previousView = useRef<AppView>('roll');
  useEffect(() => {
    if (previousView.current === 'vault' && view !== 'vault') {
      markVaultViewed();
    }
    previousView.current = view;
  }, [view, markVaultViewed]);

  // Web Audio contexts can only be created or resumed from a user gesture.
  // Unlock on the very first tap/keypress (capture phase, so it runs before the
  // roll handler) and keep listening until the context is actually running.
  useEffect(() => {
    const unlock = () => {
      void unlockAudio().then((ready) => {
        if (!ready) {
          return;
        }

        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
      });
    };

    window.addEventListener('pointerdown', unlock, {
      capture: true,
      passive: true,
    });
    window.addEventListener('keydown', unlock, { capture: true });

    return () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
  }, []);

  const handleToggleSound = useCallback(() => {
    const nextMuted = !soundMuted;
    setSoundMuted(nextMuted);
    // Apply immediately so the unlock below already sees the new mute state.
    setAudioMuted(nextMuted);

    if (nextMuted) {
      return;
    }

    void unlockAudio().then((ready) => {
      if (ready) {
        // Audible confirmation that ticks will play again.
        playTick(0.5);
      }
    });
  }, [soundMuted]);

  const handleToggleFastRoll = useCallback(() => {
    setRollPreferences((previous) => ({
      ...previous,
      fastRoll: !previous.fastRoll,
    }));
  }, []);

  // NEW badge is derived from an O(1) mirror of discoveredItems so the save
  // shape stays untouched. The mirror is seeded from the loaded save, so
  // offline rolls never produce false positives.
  useEffect(() => {
    if (status.kind !== 'ready') {
      return;
    }

    const { state } = status;
    if (discoveredIdSet.current === null) {
      discoveredIdSet.current = new Set(Object.keys(state.discoveredItems));
    }

    // The first observation after a load/import only establishes the baseline,
    // even when the save has no lastRoll yet. Without this the very first roll
    // after opening the app would be treated as the baseline and its NEW badge
    // would never render.
    if (handledRollCount.current === null) {
      handledRollCount.current = state.rollCount;
      return;
    }

    if (!state.lastRoll) {
      return;
    }

    if (state.rollCount <= handledRollCount.current) {
      handledRollCount.current = state.rollCount;
      return;
    }

    handledRollCount.current = state.rollCount;

    const isNew = !discoveredIdSet.current.has(state.lastRoll.itemId);
    discoveredIdSet.current.add(state.lastRoll.itemId);
    setLastRollIsNew(isNew);
  }, [status]);

  // Juice fires when the reel lands, not when the result is committed.
  //
  // Auto-roll keeps settling while another tab is in front: the roll panel is
  // only `hidden`, so `RollStage` still mounts the reel and its settle timer
  // still fires. Every rare-reveal layer is painted by the shell rather than by
  // that panel — the aura is an absolutely positioned sibling of the tab panels,
  // the flash is `position: fixed` and the shake transforms the whole shell — so
  // arming them here would splash the effect across whatever tab is in front.
  // The haptic still fires: it is the one cue that makes sense when the rare
  // result itself is off-screen.
  useEffect(() => {
    if (!settledRoll) {
      return;
    }

    const tierIndex = tiers.findIndex(
      (tier) => tier.id === settledRoll.tierId,
    );
    if (tierIndex < RARE_REVEAL_TIER_INDEX) {
      return;
    }

    void triggerRareHaptic();

    if (viewRef.current !== 'roll') {
      return;
    }

    setActiveRareRoll(settledRoll.rollCount);
    setRareAura(settledRoll);
    const timeout = window.setTimeout(
      () => setActiveRareRoll(null),
      REVEAL_DURATION_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [settledRoll]);

  // Leaving ROLL drops a reveal that is still animating and any aura still
  // waiting on its unmount timer, so nothing follows the player to Vault,
  // Synthesis or Codex. `settledRoll` is deliberately left alone: the effect
  // above only runs when it changes, so returning to ROLL never replays it.
  useEffect(() => {
    if (view === 'roll') {
      return;
    }

    setActiveRareRoll(null);
    setRareAura(null);
  }, [view]);

  if (status.kind === 'loading') {
    return (
      <div className="app-shell loading-state">
        <img className="loading-mark" src="/brand-mark.png" alt="" />
        <span>Loading PARSEC…</span>
      </div>
    );
  }

  if (status.kind === 'error') {
    return (
      <div className="app-shell error-state" role="alert">
        <p className="error-kicker">SAVE LOAD FAILED</p>
        <h1>Unable to open PARSEC</h1>
        <p>{status.message}</p>
      </div>
    );
  }

  const { state } = status;
  const latestItem = getLastItem(state);
  // Both the flash/shake and the aura are shell-level layers, so the active view
  // is part of the gate: a rare roll that settles on another tab stays silent.
  const isRareReveal =
    view === 'roll' &&
    activeRareRoll !== null &&
    activeRareRoll === state.lastRoll?.rollCount;

  return (
    <div className={`app-shell${isRareReveal ? ' screen-shake' : ''}`}>
      {isRareReveal && latestItem && (
        <RevealOverlay key={`reveal-${activeRareRoll}`} tierId={latestItem.tierId} />
      )}
      {view === 'roll' && rareAura && (
        <RarityAura
          key={`aura-${rareAura.rollCount}`}
          tierId={rareAura.tierId}
          anchorRef={revealCardRef}
          onComplete={() => setRareAura(null)}
        />
      )}
      <TopHud
        state={state}
        discoveredCount={discoveredCount}
        onOpenStats={() => setStatsOpen(true)}
      />
      {saveError && (
        <p className="save-error" role="alert">
          {saveError}
        </p>
      )}
      <nav className="view-tabs" role="tablist" aria-label="Main views">
        {([
          ['roll', 'ROLL'],
          ['vault', 'VAULT'],
          ['synthesis', 'SYNTHESIS'],
          ['codex', 'CODEX'],
        ] as const).map(([id, label]) => (
          <button
            id={`${id}-tab`}
            key={id}
            className={`view-tab${view === id ? ' view-tab-active' : ''}`}
            type="button"
            role="tab"
            aria-selected={view === id}
            aria-controls={`${id}-panel`}
            onClick={() => setView(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <AnomalyBanner onActiveAnomalyChange={handleAnomalyChange} />
      <div
        id="roll-panel"
        role="tabpanel"
        aria-labelledby="roll-tab"
        hidden={view !== 'roll'}
      >
        <RollStage
          key={rollStageEpoch}
          state={state}
          latestItem={latestItem}
          isNewDiscovery={lastRollIsNew}
          cooldownMs={cooldownMs}
          coolingDown={controls.coolingDown}
          rolling={controls.rolling}
          queued={controls.queued}
          autoRoll={autoRoll}
          fastRoll={rollPreferences.fastRoll}
          soundMuted={soundMuted}
          revealRef={revealCardRef}
          onRoll={controls.triggerRoll}
          onAutoRollChange={setAutoRoll}
          onToggleFastRoll={handleToggleFastRoll}
          onToggleSound={handleToggleSound}
          onSalvageThresholdChange={setAutoSalvageThreshold}
          onSettled={(rollCount, tierId) =>
            setSettledRoll({ rollCount, tierId })
          }
        />
      </div>
      <div
        id="vault-panel"
        role="tabpanel"
        aria-labelledby="vault-tab"
        hidden={view !== 'vault'}
      >
        <VaultTab
          state={state}
          actionError={actionError}
          onExpand={expandVault}
          onConvert={convertDuplicate}
          onSalvage={salvageStack}
          onConvertAll={convertAllDuplicates}
          onSortChange={setVaultSortPreferences}
        />
      </div>
      <div
        id="synthesis-panel"
        role="tabpanel"
        aria-labelledby="synthesis-tab"
        hidden={view !== 'synthesis'}
      >
        <SynthesisTab
          state={state}
          actionError={actionError}
          rigBonuses={rigBonuses}
          cooldownMs={cooldownMs}
          onCraft={craftRecipe}
          onEquip={equipRecipe}
          onCraftBooster={craftBooster}
          onBuyBooster={buyBooster}
          onUseBooster={useBooster}
          onCraftBlueprint={craftBlueprint}
          onBigCrunch={performCrunch}
          onBuyStarlightUpgrade={buyStarlightUpgrade}
        />
      </div>
      <div
        id="codex-panel"
        role="tabpanel"
        aria-labelledby="codex-tab"
        hidden={view !== 'codex'}
      >
        <CodexTab
          discoveredIds={state.discoveredItems}
          discoveredItems={discoveredItems}
        />
      </div>
      <footer className="app-footer">
        <span>REAL OBJECTS. COSMIC SCALE.</span>
        <span>YOUR COLLECTION IS SAVED ON THIS DEVICE</span>
      </footer>
      {offlineSummary && (
        <OfflineSummaryModal
          summary={offlineSummary}
          onDismiss={dismissOfflineSummary}
        />
      )}
      {statsOpen && (
        <StatsSettingsModal
          state={state}
          milestones={getMilestoneStatuses(state)}
          sessionStartedAt={sessionStats.current?.startedAt ?? Date.now()}
          sessionStartRollCount={
            sessionStats.current?.startingRollCount ?? state.rollCount
          }
          importError={backupError}
          onImport={(serialized) => {
            const importedState = importSave(serialized);
            if (importedState) {
              sessionStats.current = {
                startedAt: Date.now(),
                startingRollCount: importedState.rollCount,
              };
              discoveredIdSet.current = new Set(
                Object.keys(importedState.discoveredItems),
              );
              handledRollCount.current = importedState.rollCount;
              setLastRollIsNew(false);
              setSettledRoll(null);
              setRareAura(null);
              setActiveRareRoll(null);
              setRollStageEpoch((epoch) => epoch + 1);
            }
          }}
          onClearImportError={clearBackupError}
          // Credits live one level deeper than Stats: close the Stats dialog
          // first so two `aria-modal` overlays are never mounted at once.
          onOpenAbout={() => {
            setStatsOpen(false);
            setAboutOpen(true);
          }}
          onClose={() => setStatsOpen(false)}
        />
      )}
      {aboutOpen && <AboutModal onClose={() => setAboutOpen(false)} />}
    </div>
  );
}
