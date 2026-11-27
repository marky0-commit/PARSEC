import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getBoosterRecipe,
  getItem,
  getRecipe,
  getStarlightUpgrade,
} from '../data';
import { getMilestoneVaultSlots } from '../data/milestones';
import { craftBlueprint as applyBlueprintCraft } from '../engine/blueprints';
import {
  convertAllDuplicates as convertAllDuplicatesState,
  convertDuplicateItems,
  salvageItemStack,
} from '../engine/economy';
import { formatCompactNumber } from '../engine/format';
import { applyRollToSave } from '../engine/gameplay';
import { applyOfflineProgress } from '../engine/offlineProgress';
import {
  consumeRecipeItems,
  consumeTierPoolItems,
  getTierPoolInventoryCount,
} from '../engine/synthesis';
import { getNextBoosterExpiry, removeExpiredTimedBoosters } from '../engine/boosters';
import { performBigCrunch, purchaseStarlightUpgrade } from '../engine/starlight';
import type { AnomalyDefinition } from '../types';
import {
  createInitialSaveState,
  loadSaveState,
  parseSaveBackup,
  scheduleSave,
} from '../engine/storage';
import type { OfflineProgressSummary } from '../types';
import {
  buildDuplicateCounts,
  getVaultExpansion,
  MAX_VAULT_CAPACITY,
} from '../engine/vault';
import { normalizeVaultSortPreferences } from '../engine/vaultSort';
import type { BoosterId, SaveState, VaultSortPreferences } from '../types';

export type GameStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; state: SaveState }
  | { kind: 'error'; message: string };

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useGame(activeAnomaly: AnomalyDefinition | null = null) {
  const [status, setStatus] = useState<GameStatus>({ kind: 'loading' });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [offlineSummary, setOfflineSummary] =
    useState<OfflineProgressSummary | null>(null);
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) {
      return;
    }
    initialized.current = true;

    try {
      const now = Date.now();
      const savedState = loadSaveState();
      const offlineProgress = savedState
        ? applyOfflineProgress(savedState, now)
        : { state: createInitialSaveState(), summary: null };
      setOfflineSummary(offlineProgress.summary);
      setStatus({
        kind: 'ready',
        state: offlineProgress.state,
      });
      if (offlineProgress.summary) {
        scheduleSave(offlineProgress.state, (error) => {
          setSaveError(`Could not save your game: ${error.message}`);
        }, true);
      }
    } catch (error) {
      setStatus({ kind: 'error', message: getErrorMessage(error) });
    }
  }, []);

  useEffect(() => {
    if (status.kind !== 'ready') {
      return;
    }

    scheduleSave(status.state, (error) => {
      setSaveError(`Could not save your game: ${error.message}`);
    });
  }, [status]);

  useEffect(() => {
    if (status.kind !== 'ready') {
      return;
    }

    const nextExpiry = getNextBoosterExpiry(
      status.state.activeBoosters,
      Date.now(),
    );
    if (nextExpiry === null) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setStatus((current) => {
        if (current.kind !== 'ready') {
          return current;
        }

        const now = Date.now();
        const activeBoosters = removeExpiredTimedBoosters(
          current.state.activeBoosters,
          now,
        );
        if (
          Object.keys(activeBoosters).length ===
          Object.keys(current.state.activeBoosters).length
        ) {
          return current;
        }

        return {
          kind: 'ready',
          state: { ...current.state, activeBoosters },
        };
      });
    }, Math.max(0, nextExpiry - Date.now()));

    return () => window.clearTimeout(timeout);
  }, [status]);

  const performRoll = useCallback(() => {
    const now = Date.now();
    setStatus((current) => {
      if (current.kind !== 'ready') {
        return current;
      }

      const { state } = applyRollToSave(
        current.state,
        now,
        Math.random,
        activeAnomaly
          ? { [activeAnomaly.tierId]: activeAnomaly.multiplier }
          : {},
      );

      return {
        kind: 'ready',
        state,
      };
    });
    setSaveError(null);
    setActionError(null);
  }, [activeAnomaly]);

  const craftBooster = useCallback(
    (boosterId: BoosterId) => {
      if (status.kind !== 'ready') {
        return;
      }

      const recipe = getBoosterRecipe(boosterId);
      if (!recipe) {
        setActionError(`Unknown booster recipe "${boosterId}".`);
        return;
      }
      if (
        getTierPoolInventoryCount(status.state.inventory, recipe.tierIds) <
        recipe.itemCount
      ) {
        setActionError(`Not enough Tier 1–3 items to craft ${recipe.name}.`);
        return;
      }

      setStatus((current) => {
        if (current.kind !== 'ready') {
          return current;
        }

        const inventory = consumeTierPoolItems(
          current.state.inventory,
          recipe.tierIds,
          recipe.itemCount,
        );
        if (!inventory) {
          return current;
        }

        return {
          kind: 'ready',
          state: {
            ...current.state,
            inventory,
            duplicateCounts: buildDuplicateCounts(inventory),
            boosterInventory: {
              ...current.state.boosterInventory,
              [boosterId]: current.state.boosterInventory[boosterId] + 1,
            },
          },
        };
      });
      setActionError(null);
    },
    [status],
  );

  const useBooster = useCallback(
    (boosterId: BoosterId) => {
      if (status.kind !== 'ready') {
        return;
      }

      const recipe = getBoosterRecipe(boosterId);
      if (!recipe) {
        setActionError(`Unknown booster "${boosterId}".`);
        return;
      }
      if (status.state.boosterInventory[boosterId] < 1) {
        setActionError(`You do not have a ${recipe.name} booster.`);
        return;
      }
      if (status.state.activeBoosters[boosterId]) {
        setActionError(`${recipe.name} is already active.`);
        return;
      }

      const now = Date.now();
      const active =
        recipe.effect.kind === 'luck'
          ? {
              kind: 'rolls' as const,
              remainingRolls: recipe.effect.durationRolls,
            }
          : {
              kind: 'timed' as const,
              expiresAt: now + recipe.effect.durationMs,
            };

      setStatus((current) => {
        if (
          current.kind !== 'ready' ||
          current.state.boosterInventory[boosterId] < 1 ||
          current.state.activeBoosters[boosterId]
        ) {
          return current;
        }

        return {
          kind: 'ready',
          state: {
            ...current.state,
            boosterInventory: {
              ...current.state.boosterInventory,
              [boosterId]: current.state.boosterInventory[boosterId] - 1,
            },
            activeBoosters: {
              ...current.state.activeBoosters,
              [boosterId]: active,
            },
          },
        };
      });
      setActionError(null);
    },
    [status],
  );

  const setAutoSalvageThreshold = useCallback((threshold: SaveState['autoSalvageThreshold']) => {
    setStatus((current) =>
      current.kind === 'ready'
        ? {
            kind: 'ready',
            state: { ...current.state, autoSalvageThreshold: threshold },
          }
        : current,
    );
    setSaveError(null);
    setActionError(null);
  }, []);

  const expandVault = useCallback(() => {
    if (status.kind !== 'ready') {
      return;
    }

    const expansion = getVaultExpansion(
      status.state.vaultCapacity,
      getMilestoneVaultSlots(status.state),
    );
    if (!expansion) {
      setActionError(
        'The Vault cannot grow any further on this device.',
      );
      return;
    }
    if (status.state.energy < expansion.cost) {
      setActionError(
        `Vault expansion requires ${formatCompactNumber(expansion.cost)} Energy.`,
      );
      return;
    }

    setStatus((current) => {
      if (current.kind !== 'ready') {
        return current;
      }

      // Re-derive inside the reducer so two fast taps can never buy the same
      // level twice or overspend after the Energy changed.
      const currentExpansion = getVaultExpansion(
        current.state.vaultCapacity,
        getMilestoneVaultSlots(current.state),
      );
      if (!currentExpansion || current.state.energy < currentExpansion.cost) {
        return current;
      }

      return {
        kind: 'ready',
        state: {
          ...current.state,
          energy: current.state.energy - currentExpansion.cost,
          vaultCapacity: Math.min(
            current.state.vaultCapacity + currentExpansion.slots,
            MAX_VAULT_CAPACITY,
          ),
        },
      };
    });
    setActionError(null);
  }, [status]);

  const craftRecipe = useCallback(
    (recipeId: string) => {
      if (status.kind !== 'ready') {
        return;
      }

      const recipe = getRecipe(recipeId);
      if (!recipe) {
        setActionError(`Unknown synthesis recipe "${recipeId}".`);
        return;
      }
      if (status.state.craftedRecipeIds.includes(recipeId)) {
        setActionError(`${recipe.name} has already been crafted.`);
        return;
      }
      if (!consumeRecipeItems(status.state.inventory, recipe)) {
        setActionError(`Not enough items to craft ${recipe.name}.`);
        return;
      }

      setStatus((current) => {
        if (
          current.kind !== 'ready' ||
          current.state.craftedRecipeIds.includes(recipeId)
        ) {
          return current;
        }

        const inventory = consumeRecipeItems(current.state.inventory, recipe);
        if (!inventory) {
          return current;
        }

        return {
          kind: 'ready',
          state: {
            ...current.state,
            inventory,
            duplicateCounts: buildDuplicateCounts(inventory),
            craftedRecipeIds: [...current.state.craftedRecipeIds, recipeId],
          },
        };
      });
      setActionError(null);
    },
    [status],
  );

  const performCrunch = useCallback(() => {
    if (status.kind !== 'ready') {
      return;
    }

    try {
      const nextState = performBigCrunch(status.state);
      setStatus({ kind: 'ready', state: nextState });
      setActionError(null);
      setOfflineSummary(null);
      setSaveError(null);
      scheduleSave(nextState, (error) => {
        setSaveError(`Could not save your game: ${error.message}`);
      }, true);
    } catch (error) {
      setActionError(getErrorMessage(error));
    }
  }, [status]);

  const buyStarlightUpgrade = useCallback(
    (upgradeId: string) => {
      if (status.kind !== 'ready') {
        return;
      }

      const upgrade = getStarlightUpgrade(upgradeId);
      if (!upgrade) {
        setActionError(`Unknown Starlight upgrade "${upgradeId}".`);
        return;
      }

      try {
        const nextState = purchaseStarlightUpgrade(status.state, upgradeId);
        setStatus({ kind: 'ready', state: nextState });
        setActionError(null);
      } catch (error) {
        setActionError(getErrorMessage(error));
      }
    },
    [status],
  );

  const importSave = useCallback((serialized: string): SaveState | null => {
    try {
      const importedState = parseSaveBackup(serialized);
      setStatus({ kind: 'ready', state: importedState });
      setOfflineSummary(null);
      setActionError(null);
      setSaveError(null);
      setBackupError(null);
      scheduleSave(importedState, (error) => {
        setSaveError(`Could not save your game: ${error.message}`);
      }, true);
      return importedState;
    } catch (error) {
      setBackupError(getErrorMessage(error));
      return null;
    }
  }, []);

  const clearBackupError = useCallback(() => {
    setBackupError(null);
  }, []);

  const equipRecipe = useCallback(
    (slot: 'conduit' | 'lens', recipeId: string | null) => {
      if (status.kind !== 'ready') {
        return;
      }

      const recipe = recipeId ? getRecipe(recipeId) : undefined;
      if (
        recipeId !== null &&
        (!recipe ||
          recipe.slot !== slot ||
          !status.state.craftedRecipeIds.includes(recipeId))
      ) {
        setActionError('Only a crafted upgrade for this slot can be equipped.');
        return;
      }

      setStatus((current) => {
        if (current.kind !== 'ready') {
          return current;
        }

        if (
          recipeId !== null &&
          (recipe?.slot !== slot ||
            !current.state.craftedRecipeIds.includes(recipeId))
        ) {
          return current;
        }

        return {
          kind: 'ready',
          state: {
            ...current.state,
            [slot === 'conduit'
              ? 'equippedConduitId'
              : 'equippedLensId']: recipeId,
          },
        };
      });
      setActionError(null);
    },
    [status],
  );

  const convertDuplicate = useCallback(
    (itemId: string) => {
      if (status.kind !== 'ready') {
        return;
      }

      try {
        const conversion = convertDuplicateItems(
          status.state,
          itemId,
          Number.MAX_SAFE_INTEGER,
          Date.now(),
        );
        setStatus({ kind: 'ready', state: conversion.state });
        setActionError(null);
      } catch (error) {
        setActionError(getErrorMessage(error));
      }
    },
    [status],
  );

  const convertAllDuplicates = useCallback(() => {
    if (status.kind !== 'ready') {
      return;
    }

    try {
      const conversion = convertAllDuplicatesState(status.state, Date.now());
      setStatus({ kind: 'ready', state: conversion.state });
      setActionError(null);
    } catch (error) {
      setActionError(getErrorMessage(error));
    }
  }, [status]);

  /**
   * Single-copy salvage: converts the whole stack — base copy included — and
   * drops it from `inventory`, freeing the Vault slot. Codex discoveries are
   * preserved (see `salvageItemStack`).
   */
  const salvageStack = useCallback(
    (itemId: string) => {
      if (status.kind !== 'ready') {
        return;
      }

      try {
        const salvage = salvageItemStack(status.state, itemId, Date.now());
        setStatus({ kind: 'ready', state: salvage.state });
        setActionError(null);
      } catch (error) {
        setActionError(getErrorMessage(error));
      }
    },
    [status],
  );

  const craftBlueprint = useCallback(
    (blueprintId: string) => {
      if (status.kind !== 'ready') {
        return;
      }

      try {
        const nextState = applyBlueprintCraft(status.state, blueprintId);
        setStatus({ kind: 'ready', state: nextState });
        setActionError(null);
      } catch (error) {
        setActionError(getErrorMessage(error));
      }
    },
    [status],
  );

  const buyBooster = useCallback(
    (boosterId: BoosterId) => {
      if (status.kind !== 'ready') {
        return;
      }

      const recipe = getBoosterRecipe(boosterId);
      if (!recipe) {
        setActionError(`Unknown booster "${boosterId}".`);
        return;
      }
      if (status.state.energy < recipe.energyCost) {
        setActionError(
          `${recipe.name} costs ${formatCompactNumber(recipe.energyCost)} Energy.`,
        );
        return;
      }

      setStatus((current) => {
        if (
          current.kind !== 'ready' ||
          current.state.energy < recipe.energyCost
        ) {
          return current;
        }

        return {
          kind: 'ready',
          state: {
            ...current.state,
            energy: current.state.energy - recipe.energyCost,
            boosterInventory: {
              ...current.state.boosterInventory,
              [boosterId]: current.state.boosterInventory[boosterId] + 1,
            },
          },
        };
      });
      setActionError(null);
    },
    [status],
  );

  const setVaultSortPreferences = useCallback(
    (patch: Partial<VaultSortPreferences>) => {
      setStatus((current) =>
        current.kind === 'ready'
          ? {
              kind: 'ready',
              state: {
                ...current.state,
                vaultSortPreferences: normalizeVaultSortPreferences({
                  ...current.state.vaultSortPreferences,
                  ...patch,
                }),
              },
            }
          : current,
      );
      setSaveError(null);
      setActionError(null);
    },
    [],
  );

  /** Clears the Vault NEW markers once the player leaves the Vault view. */
  const markVaultViewed = useCallback(() => {
    setStatus((current) => {
      if (
        current.kind !== 'ready' ||
        current.state.unviewedItemIds.length === 0
      ) {
        return current;
      }

      return {
        kind: 'ready',
        state: { ...current.state, unviewedItemIds: [] },
      };
    });
  }, []);

  return {
    status,
    saveError,
    actionError,
    backupError,
    offlineSummary,
    dismissOfflineSummary: () => setOfflineSummary(null),
    importSave,
    clearBackupError,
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
  };
}

export function getLastItem(state: SaveState) {
  return state.lastRoll ? getItem(state.lastRoll.itemId) : undefined;
}
