# PARSEC — Copilot Build Rules & Phases

## Tech Stack & Android SDK
- **Stack:** React + Vite + TypeScript + Tailwind CSS + Capacitor (`@capacitor/core`, `@capacitor/android`, `@capacitor/haptics`).
- **Android SDK Targets:** `minSdkVersion = 24` (Android 7.0), `compileSdkVersion = 36`, `targetSdkVersion = 36` (Android 16).
- **Persistence:** Debounced `localStorage` auto-save (batch writes every 1–2 seconds during Auto-Roll).

## Project Organization & Folder Rules
- **Auto-Scaffold Clean Architecture:** Before writing feature code in Phase 1, organize the project into a clean, modular folder structure:
  - `src/types/` — Shared TypeScript interfaces (`CosmicItem`, `TierId`, `SaveState`, `BlueprintDefinition`)
  - `src/data/tiers/` — Separate data files per scale tier (`earth.ts`, `solar.ts`, `galaxy.ts`, `extragalactic.ts`, `cosmic.ts`) so 1,000+ items stay cleanly isolated
  - `src/data/` — Pre-indexed O(1) lookup map, tier buckets, Passive Blueprint definitions, and anomaly definitions
  - `src/engine/` — Pure logic outside React (`rngEngine.ts`, debounced `storage.ts`, `haptics.ts`)
  - `src/hooks/` — Cooldown, Auto-Roll, and timed event loops
  - `src/components/ui/` — Reusable performance primitives (`VirtualList.tsx`, GPU-only `RevealOverlay.tsx`)
  - `src/components/` — Main screens & tabs (`RollStage`, `TopHud`, `VaultTab`, `SynthesisTab`, `CodexTab`)
  - `src/styles/` — Pure `transform`/`opacity` CSS animations
- **Strict Separation:** Keep RNG math, save/load I/O, and large datasets completely separated from UI components.

## Build Phases (One Phase at a Time)
Complete **only the requested phase** and wait for my approval before starting the next:
1. **Phase 1:** Auto-scaffold the folder structure, build shared types, pre-indexed `src/data/index.ts`, starter datasets across all 5 tiers (seeded with 25+ real items per tier first, structured for easy expansion to 1,000+), O(1) `rngEngine.ts`, debounced `storage.ts`, and minimalist Roll / Auto-Roll screen + CSS cooldown bar + auto-salvage filter.
2. **Phase 2:** GPU-friendly rare roll screen shake & color flash reveal (CSS keyframes only) + virtualized Codex tab with tier filter, search, and completion counters (`X / Total`).
3. **Phase 3:** Virtualized stacked Vault tab (with `Energy` slot expansion) + Synthesis tab (Energy-only Passive Blueprints, consumable Boosters and the Big Crunch / Starlight panels).
4. **Phase 4:** Timed Anomaly events + Capacitor haptics (with web fallback) + Android SDK `24` to `36` config, plus batch-populating the 5 tier files to reach 1,000+ real scientific entries.
5. **Phase 5 — Depth, Endgame & Big Crunch Prestige:** Add offline-first Big Crunch prestige, unlocked after the first Tier 5 discovery, with a confirmed reset of Vault items, Energy, and the per-run Passive Blueprints; preserve Codex history and Milestones. Award `floor((Energy + tier-rank-weighted item count) × highest discovered tier rank / 100 × Blueprint Starlight multiplier)` Starlight — with **no minimum floor**, so a run that sacrifices nothing pays `0` and a Crunch worth less than `1` Starlight is refused — granting a permanent `1 + 2% × lifetime Starlight` Luck and Energy-gain multiplier, with four leveled Starlight ladders (Lens, Reservoir, Convergence, Overdrive) and eight Energy-only Passive Blueprints (1,200 / 6,000 / 25,000 / 85,000 / 275,000 / 750,000 / 2,200,000 / 6,500,000 Energy for +6% Energy, +5% Luck, +7% Energy, +3% Luck & +3% Energy, +6% Luck, +4% Crunch Starlight, +4% Luck & +4% Energy, and +5% Crunch Starlight), so no common-item gate can bottleneck a late run. Add one-time milestones at roll, tier-discovery, Big Crunch, and 25%/50%/100% Codex thresholds, granting permanent additive Luck, Roll Speed, or Vault slots; add Synthesis recipes converting excess Tier 1–3 items into timed or roll-count boosters; add visible Tier 2+ (every 25 rolls) and Tier 3+ (every 150 rolls) pity counters and guarantees; calculate capped offline observation rewards (up to four hours at 25% speed) from `lastSavedTimestamp` and show a dismissible summary modal; and add a Stats & Settings modal with Rolls/sec, Rarest Find, Total Rolls, Big Crunch count, and one-click JSON save export/import. Persist all new state locally, initialize new fields when loading older saves, validate imported backups before replacing the current save, and preserve the O(1) bucketed RNG, 60 FPS `transform`/`opacity`-only animation rules, and Android API 24–36 limits.

## Performance & Copilot Guardrails
- **Scale for 1,000+ items safely:** Never render all 1,000+ items in the DOM at once—always paginate or virtualize lists in Vault and Codex. Never iterate all 1,000+ items inside `roll()`—use pre-computed tier buckets.
- **No expensive CSS on mobile:** Animate only `transform` and `opacity`. Never use `backdrop-filter: blur()` or heavy animated box-shadows.
- **Generate datasets cleanly:** When populating the 1,000+ real items in Phase 4, generate one tier file per prompt (`earth.ts`, then `solar.ts`, etc.) so output never truncates and every entry remains a real scientific object/phenomenon.
- Before coding any phase, list the files to create or update. Do not add ads, accounts, or backend code.