import { useEffect, useState } from 'react';
import {
  blueprints,
  boosterRecipes,
  getEquippedRigBonuses,
  getItem,
  getRecipe,
  recipes,
  starlightUpgrades,
  tiers,
} from '../data';
import {
  canCraftRecipe,
  canMeetRequirements,
  getTierInventoryCount,
  getTierPoolInventoryCount,
} from '../engine/synthesis';
import { isBoosterActive } from '../engine/boosters';
import { formatCompactNumber } from '../engine/format';
import {
  calculateBigCrunchPreview,
  getStarlightBonuses,
} from '../engine/starlight';
import type {
  BlueprintDefinition,
  BoosterId,
  BoosterRecipe,
  RigRecipe,
  SaveState,
  TierId,
} from '../types';

interface SynthesisTabProps {
  state: SaveState;
  actionError: string | null;
  rigBonuses: ReturnType<typeof getEquippedRigBonuses>;
  cooldownMs: number;
  onCraft: (recipeId: string) => void;
  onEquip: (slot: RigRecipe['slot'], recipeId: string | null) => void;
  onCraftBooster: (boosterId: BoosterId) => void;
  onBuyBooster: (boosterId: BoosterId) => void;
  onUseBooster: (boosterId: BoosterId) => void;
  onCraftBlueprint: (blueprintId: string) => void;
  onBigCrunch: () => void;
  onBuyStarlightUpgrade: (upgradeId: string) => void;
}

function formatLuck(bonus: number): string {
  return `+${Math.round(bonus * 100)}%`;
}

function getTierName(tierId: TierId): string {
  return tiers.find((tier) => tier.id === tierId)?.name ?? tierId;
}

function RecipeRequirements({
  requirements,
  inventory,
}: {
  requirements: RigRecipe['requirements'];
  inventory: SaveState['inventory'];
}) {
  if (requirements.kind === 'tier') {
    const count = getTierInventoryCount(inventory, requirements.tierId);
    return (
      <li>
        Any {requirements.count} {getTierName(requirements.tierId)} items
        <span>
          {Math.min(count, requirements.count)} / {requirements.count}
        </span>
      </li>
    );
  }

  return (
    <>
      {Object.entries(requirements.items).map(([itemId, required]) => {
        const itemName = getItem(itemId)?.name ?? 'Unknown item';
        const owned = inventory[itemId] ?? 0;
        return (
          <li key={itemId}>
            {itemName}
            <span>
              {Math.min(owned, required)} / {required}
            </span>
          </li>
        );
      })}
    </>
  );
}

function EquippedSlot({
  slot,
  recipeId,
  onEquip,
}: {
  slot: RigRecipe['slot'];
  recipeId: string | null;
  onEquip: SynthesisTabProps['onEquip'];
}) {
  const recipe = recipeId ? getRecipe(recipeId) : undefined;

  return (
    <section className={`rig-slot rig-slot-${slot}`}>
      <div className="rig-slot-heading">
        <span>{slot === 'conduit' ? 'SLOT 01' : 'SLOT 02'}</span>
        <h2>{slot === 'conduit' ? 'Conduit' : 'Lens'}</h2>
      </div>
      {recipe ? (
        <>
          <p className="rig-equipped-name">{recipe.name}</p>
          <p className="rig-equipped-stats">
            {formatLuck(recipe.bonusLuckPercent)} luck · −
            {recipe.rollCooldownReductionMs} ms roll cooldown
          </p>
          <button
            className="rig-unequip-button"
            type="button"
            onClick={() => onEquip(slot, null)}
          >
            UNEQUIP
          </button>
        </>
      ) : (
        <p className="rig-empty">No upgrade equipped</p>
      )}
    </section>
  );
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
  const unlocked = preview.highestTierRank >= 5;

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
            <span>
              Sacrifice {formatCompactNumber(preview.itemCountSacrificed)} items ·{' '}
              {formatCompactNumber(preview.energySacrificed)} Energy
            </span>
          </div>
          {confirming ? (
            <div className="crunch-confirm" role="alertdialog" aria-labelledby="crunch-confirm-title">
              <h3 id="crunch-confirm-title">Confirm Big Crunch?</h3>
              <p>
                Vault items, Energy, unlocked Passive Blueprints, and
                crafted/equipped Conduit and Lens gear will reset. Codex
                discoveries and Milestones stay.
              </p>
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
                  onClick={() => {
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
              onClick={() => setConfirming(true)}
            >
              TRIGGER BIG CRUNCH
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

function StarlightUpgradeCard({
  upgrade,
  state,
  onPurchase,
}: {
  upgrade: (typeof starlightUpgrades)[number];
  state: SaveState;
  onPurchase: (upgradeId: string) => void;
}) {
  const purchased = state.starlightUpgradeIds.includes(upgrade.id);
  const unlocked =
    state.totalStarlightEarned >= upgrade.unlockAtTotalStarlight;
  const canPurchase = unlocked && !purchased && state.starlight >= upgrade.cost;

  return (
    <article className="starlight-upgrade-card">
      <div>
        <span className="recipe-slot-tag">
          {purchased
            ? 'PURCHASED'
            : unlocked
              ? `COST · ${upgrade.cost} STARLIGHT`
              : `UNLOCKS AT ${upgrade.unlockAtTotalStarlight} TOTAL STARLIGHT`}
        </span>
        <h3>{upgrade.name}</h3>
      </div>
      <p className="recipe-description">{upgrade.description}</p>
      <button
        className="recipe-action"
        type="button"
        disabled={!canPurchase}
        onClick={() => onPurchase(upgrade.id)}
      >
        {purchased ? 'OWNED' : unlocked ? 'PURCHASE' : 'LOCKED'}
      </button>
    </article>
  );
}

function formatBlueprintBonus(blueprint: BlueprintDefinition): string {
  const percent = Math.round(blueprint.bonus.percent * 100);

  switch (blueprint.bonus.kind) {
    case 'luck':
      return `PASSIVE · +${percent}% LUCK`;
    case 'rollSpeed':
      return `PASSIVE · +${percent}% ROLL SPEED`;
    case 'energyGain':
      return `PASSIVE · +${percent}% ENERGY`;
    case 'duplicateEnergy':
      return `PASSIVE · +${percent}% DUPLICATE ENERGY`;
    case 'starlight':
      return `PASSIVE · +${percent}% CRUNCH STARLIGHT`;
  }
}

function BlueprintCard({
  blueprint,
  state,
  onCraft,
}: {
  blueprint: BlueprintDefinition;
  state: SaveState;
  onCraft: (blueprintId: string) => void;
}) {
  const unlocked = state.unlockedBlueprints.includes(blueprint.id);
  const hasIngredients = canMeetRequirements(
    state.inventory,
    blueprint.requirements,
  );
  const canAfford = state.energy >= blueprint.energyCost;

  return (
    <article
      className={`recipe-card blueprint-card${
        unlocked ? ' blueprint-card-unlocked' : ''
      }`}
    >
      <div className="recipe-card-header">
        <div>
          <span className="recipe-slot-tag">{formatBlueprintBonus(blueprint)}</span>
          <h3>{blueprint.name}</h3>
        </div>
        <div className="recipe-bonuses">
          <span>{formatCompactNumber(blueprint.energyCost)} ENERGY</span>
        </div>
      </div>
      <p className="recipe-description">{blueprint.description}</p>
      <ul className="recipe-requirements">
        <RecipeRequirements
          requirements={blueprint.requirements}
          inventory={state.inventory}
        />
      </ul>
      {unlocked ? (
        <button className="recipe-action recipe-action-equipped" disabled>
          UNLOCKED
        </button>
      ) : (
        <button
          className="recipe-action"
          type="button"
          disabled={!hasIngredients || !canAfford}
          onClick={() => onCraft(blueprint.id)}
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
  rigBonuses,
  cooldownMs,
  onCraft,
  onEquip,
  onCraftBooster,
  onBuyBooster,
  onUseBooster,
  onCraftBlueprint,
  onBigCrunch,
  onBuyStarlightUpgrade,
}: SynthesisTabProps) {
  const equippedIds = {
    conduit: state.equippedConduitId,
    lens: state.equippedLensId,
  };
  const starlightBonuses = getStarlightBonuses(state);
  const now = Date.now();
  const readyBoosters = Object.values(state.boosterInventory).reduce(
    (sum, count) => sum + count,
    0,
  );

  return (
    <main className="synthesis-stage">
      <header className="synthesis-header">
        <div>
          <p className="synthesis-eyebrow">CRAFT PERMANENT RIG UPGRADES</p>
          <h1>Synthesis</h1>
        </div>
        <div className="rig-bonus-summary">
          <span>ACTIVE RIG</span>
          <strong>{formatLuck(rigBonuses.bonusLuckPercent)} LUCK</strong>
          <span>{(cooldownMs / 1_000).toFixed(2)} SEC / ROLL</span>
        </div>
      </header>

      {actionError && (
        <p className="action-error" role="alert">
          {actionError}
        </p>
      )}

      <div className="rig-slots">
        <EquippedSlot
          slot="conduit"
          recipeId={equippedIds.conduit}
          onEquip={onEquip}
        />
        <EquippedSlot
          slot="lens"
          recipeId={equippedIds.lens}
          onEquip={onEquip}
        />
      </div>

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
            Lifetime Starlight permanently amplifies Luck and Energy; spend
            Starlight to deepen the effect.
          </p>
        </div>
        <span>✦ {formatCompactNumber(state.starlight)} STARLIGHT</span>
      </div>
      <p className="starlight-multiplier-summary">
        CURRENT MULTIPLIERS · {starlightBonuses.luckMultiplier.toFixed(2)}× LUCK
        {' · '}
        {starlightBonuses.energyGainMultiplier.toFixed(2)}× ENERGY
      </p>
      <div className="recipe-list">
        {starlightUpgrades.map((upgrade) => (
          <StarlightUpgradeCard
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
            Permanent multipliers funded by duplicates and Energy. Reset only by
            a Big Crunch.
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
            onCraft={onCraftBlueprint}
          />
        ))}
      </div>

      <div className="recipe-list-heading">
        <div>
          <h2>Rig Blueprints</h2>
          <p>Specific finds and tier-wildcard recipes consume their ingredients.</p>
        </div>
        <span>{formatCompactNumber(state.energy)} ENERGY</span>
      </div>

      <div className="recipe-list">
        {recipes.map((recipe) => {
          const isCrafted = state.craftedRecipeIds.includes(recipe.id);
          const isEquipped = equippedIds[recipe.slot] === recipe.id;
          const canCraft = canCraftRecipe(state.inventory, recipe);

          return (
            <article className="recipe-card" key={recipe.id}>
              <div className="recipe-card-header">
                <div>
                  <span className="recipe-slot-tag">
                    {recipe.slot === 'conduit' ? 'CONDUIT' : 'LENS'}
                  </span>
                  <h3>{recipe.name}</h3>
                </div>
                <div className="recipe-bonuses">
                  <span>{formatLuck(recipe.bonusLuckPercent)} LUCK</span>
                  <span>−{recipe.rollCooldownReductionMs} MS</span>
                </div>
              </div>
              <p className="recipe-description">{recipe.description}</p>
              <ul className="recipe-requirements">
                <RecipeRequirements
                  requirements={recipe.requirements}
                  inventory={state.inventory}
                />
              </ul>
              {isEquipped ? (
                <button className="recipe-action recipe-action-equipped" disabled>
                  EQUIPPED
                </button>
              ) : isCrafted ? (
                <button
                  className="recipe-action"
                  type="button"
                  onClick={() => onEquip(recipe.slot, recipe.id)}
                >
                  EQUIP {recipe.slot.toUpperCase()}
                </button>
              ) : (
                <button
                  className="recipe-action"
                  type="button"
                  disabled={!canCraft}
                  onClick={() => onCraft(recipe.id)}
                >
                  CRAFT
                </button>
              )}
            </article>
          );
        })}
      </div>
    </main>
  );
}
