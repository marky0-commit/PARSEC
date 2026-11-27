import { useMemo, useState } from 'react';
import { allItems, tiers } from '../data';
import { VirtualList } from './ui/VirtualList';
import type { CosmicItem, TierId } from '../types';

type TierFilter = TierId | 'all';

interface CodexTabProps {
  discoveredIds: Readonly<Record<string, true>>;
  discoveredItems: readonly CosmicItem[];
}

const CODEX_ROW_HEIGHT = 96;

function isTierId(value: string): value is TierId {
  return tiers.some((tier) => tier.id === value);
}

export function CodexTab({ discoveredIds, discoveredItems }: CodexTabProps) {
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [search, setSearch] = useState('');
  const normalizedSearch = search.trim().toLocaleLowerCase();

  const itemsInScope = useMemo(
    () =>
      tierFilter === 'all'
        ? allItems
        : allItems.filter((item) => item.tierId === tierFilter),
    [tierFilter],
  );
  const discoveredInScope = useMemo(
    () =>
      itemsInScope.reduce(
        (count, item) => count + (discoveredIds[item.id] ? 1 : 0),
        0,
      ),
    [discoveredIds, itemsInScope],
  );
  const filteredItems = useMemo(() => {
    if (!normalizedSearch) {
      return itemsInScope;
    }

    return itemsInScope.filter((item) => {
      if (!discoveredIds[item.id]) {
        return false;
      }

      const tierName = tiers.find((tier) => tier.id === item.tierId)?.name ?? '';
      return `${item.name} ${item.scale} ${item.description} ${tierName}`
        .toLocaleLowerCase()
        .includes(normalizedSearch);
    });
  }, [discoveredIds, itemsInScope, normalizedSearch]);
  const discoveredTotal = discoveredItems.length;
  const selectedTierName =
    tierFilter === 'all'
      ? 'All scales'
      : tiers.find((tier) => tier.id === tierFilter)?.name ?? 'All scales';

  return (
    <main className="codex-stage">
      <header className="codex-header">
        <div>
          <p className="codex-eyebrow">CATALOG OF REAL COSMIC OBJECTS</p>
          <h1>Codex</h1>
        </div>
        <div className="codex-total" aria-label="Total discoveries">
          <span>DISCOVERED</span>
          <strong>
            {discoveredTotal} <span>/ {allItems.length}</span>
          </strong>
        </div>
      </header>

      <div className="codex-controls">
        <label className="codex-filter">
          <span>TIER</span>
          <select
            aria-label="Filter Codex by tier"
            value={tierFilter}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setTierFilter(value === 'all' || isTierId(value) ? value : 'all');
            }}
          >
            <option value="all">All scales</option>
            {tiers.map((tier) => (
              <option key={tier.id} value={tier.id}>
                {tier.name}
              </option>
            ))}
          </select>
        </label>
        <label className="codex-search">
          <span>SEARCH DISCOVERED</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Search unlocked entries"
          />
        </label>
      </div>

      <div className="codex-list-header">
        <div>
          <h2>{selectedTierName}</h2>
          <span>{filteredItems.length} entries shown</span>
        </div>
        <strong>
          {discoveredInScope} <span>/ {itemsInScope.length}</span>
        </strong>
      </div>

      {filteredItems.length > 0 ? (
        <VirtualList
          key={`${tierFilter}:${normalizedSearch}`}
          items={filteredItems}
          itemHeight={CODEX_ROW_HEIGHT}
          viewportHeight={520}
          getKey={(item) => item.id}
          ariaLabel="Codex entries"
          renderItem={(item) => {
            const isDiscovered = discoveredIds[item.id] === true;
            const tierName =
              tiers.find((tier) => tier.id === item.tierId)?.name ?? '';

            return (
              <article
                className={`codex-entry${isDiscovered ? '' : ' codex-entry-locked'}`}
              >
                <div className="codex-entry-copy">
                  <span className="codex-entry-tier">
                    {isDiscovered ? tierName : 'UNDISCOVERED'}
                  </span>
                  <h3>{isDiscovered ? item.name : '???'}</h3>
                  <p>
                    {isDiscovered
                      ? `${item.scale} · ${item.description}`
                      : 'Find this real object to reveal its entry.'}
                  </p>
                </div>
                <span className="codex-entry-mark" aria-hidden="true">
                  {isDiscovered ? 'KNOWN' : '???'}
                </span>
              </article>
            );
          }}
        />
      ) : (
        <p className="codex-empty">
          No discovered entries match “{search.trim()}”.
        </p>
      )}
    </main>
  );
}
