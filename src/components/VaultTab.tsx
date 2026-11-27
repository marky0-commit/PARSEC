import { useMemo, useState } from 'react';
import { tiers } from '../data';
import { getMilestoneVaultSlots } from '../data/milestones';
import { formatCompactNumber, formatExactNumber } from '../engine/format';
import { getItemSalvageWarnings } from '../engine/recipeUsage';
import { getVaultExpansion, getVaultExpansionLevel } from '../engine/vault';
import {
  buildVaultView,
  getDefaultSortDirection,
} from '../engine/vaultSort';
import type { VaultEntry } from '../engine/vaultSort';
import { VirtualList } from './ui/VirtualList';
import { getTierStyle } from './ui/tierStyle';
import type {
  SaveState,
  TierId,
  VaultQuickFilter,
  VaultSortMode,
  VaultSortPreferences,
} from '../types';

interface VaultTabProps {
  state: SaveState;
  actionError: string | null;
  onExpand: () => void;
  onConvert: (itemId: string) => void;
  onSalvage: (itemId: string) => void;
  onConvertAll: () => void;
  onSortChange: (patch: Partial<VaultSortPreferences>) => void;
}

const VAULT_ROW_HEIGHT = 96;

const SORT_PILLS: readonly { mode: VaultSortMode; label: string }[] = [
  { mode: 'rarity', label: 'RARITY' },
  { mode: 'amount', label: 'AMOUNT' },
  { mode: 'recent', label: 'RECENT' },
  { mode: 'name', label: 'NAME' },
];

const QUICK_FILTER_PILLS: readonly {
  id: VaultQuickFilter;
  label: string;
}[] = [
  { id: 'all', label: 'ALL' },
  { id: 'duplicates', label: 'DUPLICATES' },
  { id: 'new', label: 'NEW' },
];

function isTierId(value: string): value is TierId {
  return tiers.some((tier) => tier.id === value);
}

export function VaultTab({
  state,
  actionError,
  onExpand,
  onConvert,
  onSalvage,
  onConvertAll,
  onSortChange,
}: VaultTabProps) {
  const [search, setSearch] = useState('');
  const [confirmingConvertAll, setConfirmingConvertAll] = useState(false);
  const [confirmingSalvageId, setConfirmingSalvageId] = useState<string | null>(
    null,
  );
  const preferences = state.vaultSortPreferences;
  // Rebuilt only when the inventory or a sort/filter input changes — never on a
  // frame or tick, so the O(1) roll loop stays untouched.
  const view = useMemo(
    () => buildVaultView(state, preferences, search, Date.now()),
    [state, preferences, search],
  );
  const milestoneSlots = getMilestoneVaultSlots(state);
  // One call gives the level, the slots the next expansion adds and its price,
  // so the header, the button and `expandVault` can never disagree. `null` only
  // appears at the safe-integer ceiling.
  const expansion = getVaultExpansion(state.vaultCapacity, milestoneSlots);
  const expansionLevel =
    expansion?.level ??
    getVaultExpansionLevel(state.vaultCapacity, milestoneSlots);
  const usedSlots = view.totalStacks;
  const salvageEntry = confirmingSalvageId
    ? (view.entries.find((entry) => entry.item.id === confirmingSalvageId) ??
      null)
    : null;
  const salvageWarnings = useMemo(
    () =>
      salvageEntry ? getItemSalvageWarnings(salvageEntry.item.id, state) : [],
    [salvageEntry, state],
  );

  function handleSortPill(mode: VaultSortMode) {
    if (mode === preferences.mode) {
      onSortChange({
        mode,
        direction: preferences.direction === 'asc' ? 'desc' : 'asc',
      });
      return;
    }

    onSortChange({ mode, direction: getDefaultSortDirection(mode) });
  }

  function renderEntry(entry: VaultEntry) {
    const tierName =
      tiers.find((tier) => tier.id === entry.item.tierId)?.name ?? '';

    return (
      <article className="vault-entry" style={getTierStyle(entry.item.tierId)}>
        <div className="vault-entry-copy">
          <span>
            {tierName}
            {entry.isNew && <em className="vault-new-mark">NEW</em>}
          </span>
          <h2>{entry.item.name}</h2>
          <p>{entry.item.scale}</p>
        </div>
        <div className="vault-entry-side">
          <strong className="vault-stack-count">
            ×{formatCompactNumber(entry.owned)}
          </strong>
          {entry.duplicates > 0 ? (
            <span className="vault-entry-dupes">
              {formatCompactNumber(entry.duplicates)} DUP · +
              {formatCompactNumber(entry.duplicateEnergy)} E
            </span>
          ) : (
            <span className="vault-locked-chip">LAST COPY</span>
          )}
          <div className="vault-entry-actions">
            {entry.duplicates > 0 && (
              <button
                className="vault-convert-button"
                type="button"
                onClick={() => onConvert(entry.item.id)}
                aria-label={`Convert ${formatExactNumber(entry.duplicates)} duplicate ${entry.item.name} into ${formatExactNumber(entry.duplicateEnergy)} Energy`}
              >
                CONVERT
              </button>
            )}
            <button
              className="vault-salvage-button"
              type="button"
              onClick={() => setConfirmingSalvageId(entry.item.id)}
              aria-label={`Salvage all ${formatExactNumber(entry.owned)} ${entry.item.name} for ${formatExactNumber(entry.stackEnergy)} Energy and free this Vault slot`}
            >
              {entry.owned > 1 ? 'SALVAGE ALL' : 'SALVAGE'}
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <main className="vault-stage">
      <header className="vault-header">
        <div>
          <p className="vault-eyebrow">STACKED COLLECTION STORAGE</p>
          <h1>Vault</h1>
        </div>
        <div className="vault-capacity" aria-label="Vault capacity">
          <span>SLOTS · LV {formatCompactNumber(expansionLevel + 1)}</span>
          <strong>
            {formatCompactNumber(usedSlots)}{' '}
            <span>/ {formatCompactNumber(state.vaultCapacity)}</span>
          </strong>
        </div>
      </header>

      <section className="vault-storage-bar" aria-label="Vault storage summary">
        <div className="vault-storage-track">
          <span
            style={{
              transform: `scaleX(${Math.min(usedSlots / state.vaultCapacity, 1)})`,
            }}
          />
        </div>
        <div className="vault-storage-meta">
          <span>
            {formatCompactNumber(view.totalOwned)} total items in stacks
          </span>
          <span>{formatCompactNumber(state.energy)} Energy available</span>
        </div>
      </section>

      <section className="vault-sort-bar" aria-label="Vault sorting">
        <div className="vault-pill-row" role="group" aria-label="Sort Vault by">
          {SORT_PILLS.map(({ mode, label }) => {
            const isActive = preferences.mode === mode;
            return (
              <button
                key={mode}
                className={`vault-pill${isActive ? ' vault-pill-active' : ''}`}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleSortPill(mode)}
              >
                {label}
                {isActive && (
                  <span className="vault-pill-arrow" aria-hidden="true">
                    {preferences.direction === 'asc' ? '↑' : '↓'}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div
          className="vault-pill-row"
          role="group"
          aria-label="Vault quick filters"
        >
          {QUICK_FILTER_PILLS.map(({ id, label }) => (
            <button
              key={id}
              className={`vault-pill vault-pill-quiet${
                preferences.quickFilter === id ? ' vault-pill-active' : ''
              }`}
              type="button"
              aria-pressed={preferences.quickFilter === id}
              onClick={() => onSortChange({ quickFilter: id })}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <div className="vault-controls">
        <label className="vault-filter">
          <span>TIER</span>
          <select
            aria-label="Filter Vault by tier"
            value={preferences.tierFilter}
            onChange={(event) => {
              const value = event.currentTarget.value;
              onSortChange({
                tierFilter: value === 'all' || isTierId(value) ? value : 'all',
              });
            }}
          >
            <option value="all">All tiers</option>
            {tiers.map((tier) => (
              <option key={tier.id} value={tier.id}>
                {tier.name}
              </option>
            ))}
          </select>
        </label>
        <label className="vault-search">
          <span>SEARCH VAULT</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Search stored items"
          />
        </label>
      </div>

      {view.totalDuplicates > 0 && (
        <section
          className="vault-convert-all"
          aria-label="Convert all duplicates"
        >
          {confirmingConvertAll ? (
            <>
              <p className="vault-convert-all-copy">
                Convert {formatCompactNumber(view.totalDuplicates)} duplicates for +
                {formatCompactNumber(view.totalDuplicateEnergy)} Energy? One copy of
                every item stays in the Vault.
              </p>
              <div className="vault-convert-all-actions">
                <button
                  className="vault-pill"
                  type="button"
                  onClick={() => setConfirmingConvertAll(false)}
                >
                  CANCEL
                </button>
                <button
                  className="vault-convert-all-button"
                  type="button"
                  onClick={() => {
                    onConvertAll();
                    setConfirmingConvertAll(false);
                  }}
                >
                  CONFIRM CONVERT ALL
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="vault-convert-all-copy">
                <strong>{formatCompactNumber(view.totalDuplicates)}</strong>{' '}
                convertible duplicates ·{' '}
                <span className="vault-convert-all-energy">
                  +{formatCompactNumber(view.totalDuplicateEnergy)} ENERGY
                </span>
              </p>
              <button
                className="vault-convert-all-button"
                type="button"
                onClick={() => setConfirmingConvertAll(true)}
              >
                CONVERT ALL
              </button>
            </>
          )}
        </section>
      )}

      {salvageEntry && (
        <section
          className="vault-convert-all vault-salvage-confirm"
          role="alertdialog"
          aria-labelledby="vault-salvage-title"
        >
          <div>
            <p className="vault-convert-all-copy" id="vault-salvage-title">
              Salvage{' '}
              <strong>
                {formatExactNumber(salvageEntry.owned)} ×{' '}
                {salvageEntry.item.name}
              </strong>{' '}
              for{' '}
              <span className="vault-convert-all-energy">
                +{formatCompactNumber(salvageEntry.stackEnergy)} ENERGY
              </span>
              ? The stack leaves the Vault and frees its slot, but the Codex
              keeps the discovery.
            </p>
            {salvageWarnings.map((warning) => (
              <p className="vault-salvage-warning" key={warning}>
                {warning}
              </p>
            ))}
          </div>
          <div className="vault-convert-all-actions">
            <button
              className="vault-pill"
              type="button"
              onClick={() => setConfirmingSalvageId(null)}
            >
              CANCEL
            </button>
            <button
              className="vault-convert-all-button vault-salvage-confirm-button"
              type="button"
              onClick={() => {
                onSalvage(salvageEntry.item.id);
                setConfirmingSalvageId(null);
              }}
            >
              CONFIRM SALVAGE
            </button>
          </div>
        </section>
      )}

      <div className="vault-list-header">
        <span>
          {view.entries.length}{' '}
          {view.entries.length === 1 ? 'stack' : 'stacks'}
        </span>
        {expansion === null ? (
          <button className="vault-expand-button" type="button" disabled>
            MAX CAPACITY
          </button>
        ) : (
          <button
            className="vault-expand-button"
            type="button"
            onClick={onExpand}
            disabled={state.energy < expansion.cost}
          >
            EXPAND +{formatCompactNumber(expansion.slots)}{' '}
            <span>
              · {formatCompactNumber(expansion.cost)} ENERGY
            </span>
          </button>
        )}
      </div>

      {actionError && (
        <p className="action-error" role="alert">
          {actionError}
        </p>
      )}

      {view.entries.length > 0 ? (
        <VirtualList
          key={`${preferences.mode}:${preferences.direction}:${preferences.quickFilter}:${preferences.tierFilter}:${search}`}
          items={view.entries}
          itemHeight={VAULT_ROW_HEIGHT}
          viewportHeight={520}
          getKey={(entry) => entry.item.id}
          ariaLabel="Vault item stacks"
          renderItem={renderEntry}
        />
      ) : (
        <p className="vault-empty">
          {search.trim()
            ? `No stored items match “${search.trim()}”.`
            : preferences.quickFilter === 'duplicates'
              ? 'No duplicate stacks yet. Roll the same item twice to bank one.'
              : preferences.quickFilter === 'new'
                ? 'No new discoveries waiting. Roll to find something new.'
                : 'No items in this tier yet. Roll to find something new.'}
        </p>
      )}

      <p className="vault-expansion-note">
        Each distinct item stack uses one slot.{' '}
        {expansion
          ? `The next expansion adds ${formatCompactNumber(expansion.slots)} slots and upgrades never run out.`
          : 'This Vault has reached the largest size the game can store exactly.'}
      </p>
    </main>
  );
}
