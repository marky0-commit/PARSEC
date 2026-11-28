import { useEffect, useState } from 'react';
import { blueprints, boosterRecipes, starlightUpgrades } from '../data';
import { getTierPoolInventoryCount } from '../engine/synthesis';
import { isBoosterActive } from '../engine/boosters';
import { formatCompactNumber } from '../engine/format';
import { getReelDurationMs } from '../engine/reel';
import {
  calculateBigCrunchPreview,
  getStarlightBonuses,
  getStarlightUpgradeLevel,
} from '../engine/starlight';
import type {
  BlueprintBonus,
  BlueprintDefinition,
  BoosterId,
  BoosterRecipe,
  SaveState,
  StarlightLeveledUpgrade,
  StarlightUpgradeLevel,
} from '../types';

interface SynthesisTabProps {
  state: SaveState;
  actionError: string | null;
  onCraftBooster: (boosterId: BoosterId) => void;
  onBuyBooster: (boosterId: BoosterId) => void;
  onUseBooster: (boosterId: BoosterId) => void;
  onUnlockBlueprint: (blueprintId: string) => void;
  onBigCrunch: () => void;
  onBuyStarlightUpgrade: (upgradeId: string) => void;
}

/** `0.06` → `+6%`. Used for both per-rung and net ladder bonuses. */
function formatPercentBonus(bonus: number): string {
  return `+${Math.round(bonus * 100)}%`;
}

/**
 * One rung rendered as its actual effect: absolute reel speed for Overdrive,
 * otherwise whichever multiplicative bonuses the rung carries.
 */
function formatLevelBonus(rung: StarlightUpgradeLevel): string {
  if (rung.rollSpeedMultiplier > 1) {
    return `${rung.rollSpeedMultiplier}× · ${getReelDurationMs(
      rung.rollSpeedMultiplier,
    )} MS`;
  }

  const parts = [
    rung.luckMultiplierBonus > 0
      ? `${formatPercentBonus(rung.luckMultiplierBonus)} LUCK`
      : null,
    rung.energyGainMultiplierBonus > 0
      ? `${formatPercentBonus(rung.energyGainMultiplierBonus)} ENERGY`
      : null,
  ].filter((part): part is string => part !== null);

  return parts.length > 0 ? parts.join(' · ') : 'NO BONUS';
}

interface OwnedLevelBonus {
  luckMultiplier: number;
  energyGainMultiplier: number;
  rollSpeedMultiplier: number;
}

/**
 * Net effect of the owned rungs only (no lifetime curve): rungs multiply, so six
 * Lens levels read ×1.2653 rather than +24%.
 */
function getOwnedLevelBonus(
  upgrade: StarlightLeveledUpgrade,
  ownedLevel: number,
): OwnedLevelBonus {
  const bonus: OwnedLevelBonus = {
    luckMultiplier: 1,
    energyGainMultiplier: 1,
    rollSpeedMultiplier: 1,
  };

  for (let index = 0; index < ownedLevel; index += 1) {
    const rung = upgrade.levels[index];
    bonus.luckMultiplier *= 1 + rung.luckMultiplierBonus;
    bonus.energyGainMultiplier *= 1 + rung.energyGainMultiplierBonus;
    bonus.rollSpeedMultiplier = Math.max(
      bonus.rollSpeedMultiplier,
      rung.rollSpeedMultiplier,
    );
  }

  return bonus;
}

function formatOwnedLevelBonus(bonus: OwnedLevelBonus): string {
  const parts: string[] = [];
  if (bonus.rollSpeedMultiplier > 1) {
    parts.push(`${bonus.rollSpeedMultiplier}× ROLL SPEED`);
  }
  if (bonus.luckMultiplier > 1) {
    parts.push(`${bonus.luckMultiplier.toFixed(2)}× LUCK`);
  }
  if (bonus.energyGainMultiplier > 1) {
    parts.push(`${bonus.energyGainMultiplier.toFixed(2)}× ENERGY`);
  }

  return parts.length > 0 ? parts.join(' · ') : 'NO BONUS';
}

function formatBoosterBonus(recipe: BoosterRecipe): string {
  switch (recipe.effect.kind) {
    case 'luck':
      return `+${Math.round(recipe.effect.bonusLuckPercent * 100)}% LUCK · ${
        recipe.effect.durationRolls
      } ROLLS`;
    case 'rollSpeed':
      return `+${Math.round(recipe.effect.bonusRollSpeedPercent * 100)}% SPEED · ${
        recipe.effect.durationMs / 1_000
      } SEC`;
    case 'energy':
      return `+${Math.round(recipe.effect.bonusEnergyPercent * 100)}% ENERGY · ${
        recipe.effect.durationMs / 1_000
      } SEC`;
  }
}

function getBoosterActiveLabel(
  active: SaveState['activeBoosters'][BoosterId],
  now: number,
): string {
  if (!active) {
    return '';
  }

  if (active.kind === 'rolls') {
    return `ACTIVE · ${active.remainingRolls} ROLLS`;
  }

  return `ACTIVE · ${Math.max(1, Math.ceil((active.expiresAt - now) / 1_000))} SEC`;
}

function BoosterCard({
  recipe,
  state,
  now,
  onCraft,
  onBuy,
  onUse,
}: {
  recipe: BoosterRecipe;
  state: SaveState;
  now: number;
  onCraft: (boosterId: BoosterId) => void;
  onBuy: (boosterId: BoosterId) => void;
  onUse: (boosterId: BoosterId) => void;
}) {
  const owned = state.boosterInventory[recipe.id];
  const active = state.activeBoosters[recipe.id];
  const isActive = isBoosterActive(recipe.effect, active, now);
  const availableItems = getTierPoolInventoryCount(
    state.inventory,
    recipe.tierIds,
  );
  const canCraft = availableItems >= recipe.itemCount;
  const canBuy = state.energy >= recipe.energyCost;

  return (
    <article className="booster-card">
      <div className="recipe-card-header">
        <div>
          <span className="recipe-slot-tag">
            CONSUMABLE · {formatBoosterBonus(recipe)}
          </span>
          <h3>{recipe.name}</h3>
        </div>
        <span className="booster-owned">×{owned}</span>
      </div>
      <p className="recipe-description">{recipe.description}</p>
      <ul className="recipe-requirements">
        <li>
          Any {recipe.itemCount} Tier 1–3 items
          <span>
            {Math.min(availableItems, recipe.itemCount)} / {recipe.itemCount}
          </span>
        </li>
      </ul>
      {isActive ? (
        <button className="recipe-action recipe-action-equipped" disabled>
          {getBoosterActiveLabel(active, now)}
        </button>
      ) : owned > 0 ? (
        <button
          className="recipe-action"
          type="button"
          onClick={() => onUse(recipe.id)}
        >
          ACTIVATE
        </button>
      ) : (
        <div className="recipe-action-row">
          <button
            className="recipe-action"
            type="button"
            disabled={!canCraft}
            onClick={() => onCraft(recipe.id)}
          >
            CRAFT
          </button>
          <button
            className="recipe-action recipe-action-secondary"
            type="button"
            disabled={!canBuy}
            onClick={() => onBuy(recipe.id)}
          >
            BUY <span>{formatCompactNumber(recipe.energyCost)} E</span>
          </button>
        </div>
      )}
    </article>
  );
}

/**
 * Owned-consumable drawer. It owns its own 1s clock so active timers tick
 * without re-rendering the whole Synthesis view.
 */
function ConsumableDrawer({ state }: { state: SaveState }) {
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }

    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [open]);

  const ownedEntries = boosterRecipes.filter(
    (recipe) => state.boosterInventory[recipe.id] > 0,
  );
  const ownedTotal = ownedEntries.reduce(
    (total, recipe) => total + state.boosterInventory[recipe.id],
    0,
  );
  const activeCount = boosterRecipes.filter((recipe) =>
    isBoosterActive(recipe.effect, state.activeBoosters[recipe.id], now),
  ).length;

  return (
    <section className="consumable-drawer" aria-label="Consumable inventory">
      <button
        className="consumable-drawer-toggle"
        type="button"
        aria-expanded={open}
        onClick={() => {
          // Refresh the clock so timers/labels are accurate the moment it opens.
          setNow(Date.now());
          setOpen((current) => !current);
        }}
      >
        <span>
          CONSUMABLE INVENTORY · {ownedTotal} READY
          {activeCount > 0 ? ` · ${activeCount} ACTIVE` : ''}
        </span>
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <ul className="consumable-list">
          {ownedEntries.length === 0 && activeCount === 0 ? (
            <li className="consumable-empty">
              No consumables stored. Craft or buy one below.
            </li>
          ) : (
            boosterRecipes.map((recipe) => {
              const active = state.activeBoosters[recipe.id];
              const ready = state.boosterInventory[recipe.id];
              const isActive = isBoosterActive(recipe.effect, active, now);
              if (ready === 0 && !isActive) {
                return null;
              }

              return (
                <li key={recipe.id} className="consumable-row">
                  <div>
                    <strong>{recipe.name}</strong>
                    <span>
                      {isActive
                        ? getBoosterActiveLabel(active, now)
                        : `${ready} ready`}
                    </span>
                  </div>
                  <span className="consumable-count">
                    ×{ready}
                  </span>
                </li>
              );
            })
          )}
        </ul>
      )}
    </section>
  );
}

function BigCrunchPanel({
  state,
  onBigCrunch,
}: {
  state: SaveState;
  onBigCrunch: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const preview = calculateBigCrunchPreview(state);
  const { unlocked, eligible: canCrunch } = preview;
  // Shown wherever the Crunch could fire but would pay nothing: an empty run is
  // worth 0 Starlight, so a disabled button must explain what is missing.
  const requirement = (
    <p className="crunch-requirement" role="note">
      REQUIREMENT · Sacrifice at least{' '}
      {formatCompactNumber(preview.requiredSacrificeValue)} Energy + item value in
      one run to earn Starlight. This run holds{' '}
      {formatCompactNumber(preview.sacrificeValue)}.
    </p>
  );

  return (
    <section className="big-crunch-panel">
      <div>
        <p className="synthesis-eyebrow">REBIRTH PRESTIGE</p>
        <h2>Big Crunch</h2>
        <p className="starlight-description">
          Collapse your current collection into permanent Starlight. Codex
          discoveries and Milestones are preserved.
        </p>
      </div>
      {unlocked ? (
        <>
          <div className="crunch-preview">
            <span>ESTIMATED REWARD</span>
            <strong>✦ {preview.starlightGained} Starlight</strong>
            <span className="crunch-sacrifice">
              Sacrifice {formatCompactNumber(preview.itemCountSacrificed)} items ·{' '}
              {formatCompactNumber(preview.energySacrificed)} Energy
            </span>
            {!canCrunch && requirement}
          </div>
          {confirming ? (
            <div className="crunch-confirm" role="alertdialog" aria-labelledby="crunch-confirm-title">
              <h3 id="crunch-confirm-title">Confirm Big Crunch?</h3>
              <p>
                Vault items, Energy, and every unlocked Passive Blueprint will
                reset. Codex discoveries and Milestones stay.
              </p>
              {!canCrunch && requirement}
              <div>
                <button
                  className="recipe-action"
                  type="button"
                  onClick={() => setConfirming(false)}
                >
                  CANCEL
                </button>
                <button
                  className="crunch-confirm-action"
                  type="button"
                  disabled={!canCrunch}
                  onClick={() => {
                    // Second gate behind the disabled attribute: the payout is
                    // 0 below the threshold, so the confirm path closes instead
                    // of firing. `performBigCrunch` throws as the final guard.
                    if (!canCrunch) {
                      setConfirming(false);
                      return;
                    }

                    onBigCrunch();
                    setConfirming(false);
                  }}
                >
                  CONFIRM BIG CRUNCH
                </button>
              </div>
            </div>
          ) : (
            <button
              className="crunch-trigger"
              type="button"
              disabled={!canCrunch}
              onClick={() => setConfirming(true)}
            >
              {canCrunch ? 'TRIGGER BIG CRUNCH' : 'BELOW STARLIGHT THRESHOLD'}
            </button>
          )}
        </>
      ) : (
        <p className="crunch-locked">
          LOCKED · Discover a Tier 5 Cosmic Horizon item to unlock rebirth.
        </p>
      )}
    </section>
  );
}

/**
 * One leveled Starlight ladder — Lens, Reservoir, Convergence or Overdrive. Rungs
 * are bought in order: the tag names the next rung (or `MAX LEVEL`), the strip
 * lists every rung with its actual effect, and the button re-reads the same
 * Big Crunch / lifetime / bank gates the engine enforces.
 */
function StarlightLeveledUpgradeCard({
  upgrade,
  state,
  onPurchase,
}: {
  upgrade: StarlightLeveledUpgrade;
  state: SaveState;
  onPurchase: (upgradeId: string) => void;
}) {
  const ownedLevel = getStarlightUpgradeLevel(state, upgrade.id);
  const nextLevel = upgrade.levels[ownedLevel];
  const maxed = nextLevel === undefined;
  const requiredCrunches = nextLevel?.requiredBigCrunches ?? 0;
  const requiredLifetime = nextLevel?.unlockAtTotalStarlight ?? 0;
  const nextCost = nextLevel?.cost ?? 0;
  const unlocked =
    !maxed &&
    state.bigCrunchCount >= requiredCrunches &&
    state.totalStarlightEarned >= requiredLifetime;
  const canPurchase = unlocked && state.starlight >= nextCost;
  const currentBonus = getOwnedLevelBonus(upgrade, ownedLevel);
  const tag = maxed
    ? `MAX LEVEL · ${formatOwnedLevelBonus(currentBonus)}`
    : unlocked
      ? `LEVEL ${ownedLevel + 1} / ${upgrade.levels.length} · ${formatCompactNumber(
          nextCost,
        )} STARLIGHT`
      : requiredCrunches > 0
        ? `LOCKED · ${requiredCrunches} BIG CRUNCHES · ${formatCompactNumber(
            requiredLifetime,
          )} LIFETIME STARLIGHT`
        : `LOCKED · ${formatCompactNumber(
            requiredLifetime,
          )} LIFETIME STARLIGHT`;

  return (
    <article className="starlight-upgrade-card">
      <div>
        <span className="recipe-slot-tag">{tag}</span>
        <h3>{upgrade.name}</h3>
      </div>
      <p className="recipe-description">{upgrade.description}</p>
      {ownedLevel > 0 && (
        <p className="starlight-upgrade-owned">
          OWNED · LEVEL {ownedLevel} / {upgrade.levels.length} ·{' '}
          {formatOwnedLevelBonus(currentBonus)}
        </p>
      )}
      <ul className="starlight-levels" aria-label={`${upgrade.name} levels`}>
        {upgrade.levels.map((level, index) => (
          <li
            key={index}
            data-state={
              index < ownedLevel
                ? 'owned'
                : index === ownedLevel
                  ? 'next'
                  : 'locked'
            }
          >
            {formatLevelBonus(level)}
          </li>
        ))}
      </ul>
      <button
        className="recipe-action"
        type="button"
        disabled={!canPurchase}
        onClick={() => onPurchase(upgrade.id)}
      >
        {maxed
          ? `LV ${upgrade.levels.length} OWNED`
          : unlocked
            ? `PURCHASE · LV ${ownedLevel + 1}`
            : 'LOCKED'}
      </button>
    </article>
  );
}

function formatBlueprintBonus(bonus: BlueprintBonus): string {
  const percent = Math.round(bonus.percent * 100);

  switch (bonus.kind) {
    case 'luck':
      return `+${percent}% LUCK`;
    case 'energyGain':
      return `+${percent}% ENERGY`;
    case 'starlight':
      return `+${percent}% CRUNCH STARLIGHT`;
  }
}

/** `PASSIVE · MID · +10% LUCK` — the whole card payoff in one compact tag. */
function formatBlueprintTag(blueprint: BlueprintDefinition): string {
  const payoffs = blueprint.bonuses.map(formatBlueprintBonus).join(' · ');
  return `PASSIVE · ${blueprint.stage.toUpperCase()} · ${payoffs}`;
}

function BlueprintCard({
  blueprint,
  state,
  onUnlock,
}: {
  blueprint: BlueprintDefinition;
  state: SaveState;
  onUnlock: (blueprintId: string) => void;
}) {
  const unlocked = state.unlockedBlueprints.includes(blueprint.id);
  const canAfford = state.energy >= blueprint.energyCost;

  return (
    <article
      className={`recipe-card blueprint-card${
        unlocked ? ' blueprint-card-unlocked' : ''
      }`}
    >
      <div className="recipe-card-header">
        <div>
          <span className="recipe-slot-tag">{formatBlueprintTag(blueprint)}</span>
          <h3>{blueprint.name}</h3>
        </div>
        <div className="recipe-bonuses">
          <span>{formatCompactNumber(blueprint.energyCost)} ENERGY</span>
        </div>
      </div>
      <p className="recipe-description">{blueprint.description}</p>
      {unlocked ? (
        <button className="recipe-action recipe-action-equipped" disabled>
          UNLOCKED · RESETS ON BIG CRUNCH
        </button>
      ) : (
        <button
          className="recipe-action"
          type="button"
          disabled={!canAfford}
          aria-label={`Unlock ${blueprint.name} for ${formatCompactNumber(
            blueprint.energyCost,
          )} Energy`}
          onClick={() => onUnlock(blueprint.id)}
        >
          UNLOCK
        </button>
      )}
    </article>
  );
}

export function SynthesisTab({
  state,
  actionError,
  onCraftBooster,
  onBuyBooster,
  onUseBooster,
  onUnlockBlueprint,
  onBigCrunch,
  onBuyStarlightUpgrade,
}: SynthesisTabProps) {
  const starlightBonuses = getStarlightBonuses(state);
  const lifetimeStarlightMultiplier = 1 + state.totalStarlightEarned * 0.02;
  const ownedStarlightUpgrades = starlightUpgrades
    .map((upgrade) => ({
      upgrade,
      level: getStarlightUpgradeLevel(state, upgrade.id),
    }))
    .filter((entry) => entry.level > 0);
  const now = Date.now();
  const readyBoosters = Object.values(state.boosterInventory).reduce(
    (sum, count) => sum + count,
    0,
  );
  const unlockedBlueprintCount = blueprints.filter((blueprint) =>
    state.unlockedBlueprints.includes(blueprint.id),
  ).length;

  return (
    <main className="synthesis-stage">
      <header className="synthesis-header">
        <div>
          <p className="synthesis-eyebrow">CRAFT PERMANENT UPGRADES</p>
          <h1>Synthesis</h1>
        </div>
        <div className="blueprint-summary">
          <span>PASSIVE BLUEPRINTS</span>
          <strong>
            {unlockedBlueprintCount} / {blueprints.length} UNLOCKED
          </strong>
          <span>{formatCompactNumber(state.energy)} ENERGY</span>
        </div>
      </header>

      {actionError && (
        <p className="action-error" role="alert">
          {actionError}
        </p>
      )}

      <div className="recipe-list-heading">
        <div>
          <h2>Consumables</h2>
          <p>Turn surplus Tier 1–3 discoveries or Energy into temporary boosts.</p>
        </div>
        <span>{readyBoosters} READY</span>
      </div>
      <ConsumableDrawer state={state} />
      <div className="recipe-list">
        {boosterRecipes.map((recipe) => (
          <BoosterCard
            key={recipe.id}
            recipe={recipe}
            state={state}
            now={now}
            onCraft={onCraftBooster}
            onBuy={onBuyBooster}
            onUse={onUseBooster}
          />
        ))}
      </div>

      <BigCrunchPanel state={state} onBigCrunch={onBigCrunch} />

      <div className="recipe-list-heading">
        <div>
          <h2>Starlight Upgrades</h2>
          <p>
            Lifetime Starlight permanently amplifies Luck and Energy. Every
            ladder below is bought one rung at a time; Overdrive shortens the
            reel itself, up to 4×.
          </p>
        </div>
        <span>✦ {formatCompactNumber(state.starlight)} STARLIGHT</span>
      </div>
      <p className="starlight-multiplier-summary">
        CURRENT MULTIPLIERS · {starlightBonuses.luckMultiplier.toFixed(2)}× LUCK
        {' · '}
        {starlightBonuses.energyGainMultiplier.toFixed(2)}× ENERGY
        {' · '}
        {starlightBonuses.rollSpeedMultiplier}× ROLL SPEED
        {' ('}
        {getReelDurationMs(starlightBonuses.rollSpeedMultiplier)} MS REEL)
      </p>
      <p className="starlight-multiplier-breakdown">
        <span>
          LIFETIME ✦ {formatCompactNumber(state.totalStarlightEarned)} → ×
          {lifetimeStarlightMultiplier.toFixed(2)}
        </span>
        {ownedStarlightUpgrades.length === 0 ? (
          <span>NO LADDER LEVELS OWNED</span>
        ) : (
          ownedStarlightUpgrades.map(({ upgrade, level }) => (
            <span key={upgrade.id}>
              {upgrade.name.toUpperCase()} LV {level} ·{' '}
              {formatOwnedLevelBonus(getOwnedLevelBonus(upgrade, level))}
            </span>
          ))
        )}
      </p>
      <div className="recipe-list">
        {starlightUpgrades.map((upgrade) => (
          <StarlightLeveledUpgradeCard
            key={upgrade.id}
            upgrade={upgrade}
            state={state}
            onPurchase={onBuyStarlightUpgrade}
          />
        ))}
      </div>

      <div className="recipe-list-heading">
        <div>
          <h2>Passive Blueprints</h2>
          <p>
            Eight permanent multipliers funded by Energy alone — no Vault items.
            Reset only by a Big Crunch.
          </p>
        </div>
        <span>
          {state.unlockedBlueprints.length} / {blueprints.length} UNLOCKED
        </span>
      </div>
      <div className="recipe-list">
        {blueprints.map((blueprint) => (
          <BlueprintCard
            key={blueprint.id}
            blueprint={blueprint}
            state={state}
            onUnlock={onUnlockBlueprint}
          />
        ))}
      </div>

    </main>
  );
}
