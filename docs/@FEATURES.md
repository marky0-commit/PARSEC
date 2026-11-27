# PARSEC — Features & Changes Spec

## Core Engineering & Mobile Constraints (Do Not Break)
- **Strict O(1) Engine Loop**: Never iterate over all 1,000+ scientific items inside per-frame or per-tick update loops. Pre-compute and maintain aggregate rates, counts, and rarity multipliers incrementally on state mutations (roll, convert, craft, boost activation/expiry).
- **Zero-Asset Web Audio & GPU-Composited VFX**: Synthesize ticking/clicking sounds via Web Audio API oscillators/noise bursts and build high-rarity effects from pure CSS (`transform`/`opacity` only, no images, no canvas) so the Android APK stays small and avoids audio-file decoding latency.
- **Android Portrait & Touch UX**: Keep all new UI elements (spinning reel, Vault conversion controls, Vault sort/filter bar, Blueprints, Boosters) responsive in portrait mode with minimum `44px` touch targets and respect user mute/reduced-motion toggles if present.
- **Save Migration Safety**: Backfill new fields (`duplicateCounts`, `activeBoosters`, `boosterInventory`, `unlockedBlueprints`, `discoveredItems`, `vaultSortPreferences`) with safe defaults when loading older local saves.

---

## 1. Roll Reel & Overstimulation Juice (UI / Audio / VFX)

### 1.1 Horizontal Spinning Name Reel + Mechanical Tick Audio
- **Behavior**: When rolling, display a horizontal (or vertical) spinning roulette/ticker strip populated with item names and rarity colors that decelerates smoothly onto the winning item, rather than instantly snapping to the result.
- **Performance Rule**: Sample only a fixed window of visible/dummy reel slots (e.g., 25–35 items) per spin rather than rendering all 1,000+ items in the DOM.
- **Tick Sound**: Trigger a crisp Web Audio API mechanical click/tick each time a reel divider crosses the center pointer, pitching up slightly or slowing down dynamically as the reel decelerates. Include an instant-skip / fast-spin option when multi-roll or auto-spin is active.
- **Base cadence numbers (regression guard)**: the full manual reel is **780 ms** (62% of the 1250 ms gate) and lands **23** rising ticks (≈820 Hz → ≈2.03 kHz, one per surviving divider crossing, `REEL_MAX_TICKS = 24` ceiling); auto-spin uses the 280 ms strip (≈15 ticks) and FAST the 200 ms strip (≈11 ticks). Ticks are pre-computed per spin and scheduled on the `AudioContext` clock — never one timer per tick, never per-frame. See `docs/02_MECHANICS.md`.

### 1.2 Rarity Color Accent Lines & High-Contrast Typography
- **Rarity Accent Line**: Render a prominent colored border/accent bar on the roll card, reel slot, and Vault item card keyed directly to the item's rarity tier color.
- **Bright Typography**: Use high-contrast, vibrant rarity-matched font colors (with subtle text-shadow/glow on higher rarities) for item names and rarity labels so color shifts read clearly on mobile screens.

### 1.3 "NEW" Red Circle Badge on First-Time Unlocks
- **Behavior**: Track discovered item IDs in a `Set` / lookup map (`O(1)` membership check).
- **UI**: When a roll lands on an item ID not yet discovered, render a bright red circular **`NEW`** badge directly beside the rarity label on the roll result display (and optionally keep a subtle indicator until viewed in the Vault).

### 1.4 High-Rarity Animated Rarity Aura
- **Behavior**: When rolling an item at or above a configurable high-rarity threshold (e.g., Epic / Legendary / Mythic / Cosmic tiers), play a rich aura around the roll result — a breathing outer halo, a drifting nebula veil, a hollow-core bloom, a rotating light sweep with a counter-rotating field of light rays, an expanding shockwave with two offset pulse rings, and drifting motes — all tinted with the rolled rarity's palette tokens (`--tier-accent` / `--tier-text` / `--tier-glow`).
- **Layers**: 16 static elements driven purely by CSS and 9 keyframes — halo, veil, bloom, sweep, ray field, shockwave ring, 2 pulse rings, and 8 motes (portrait caps the motes at 6).
- **Rarity ramp**: one per-tier opacity budget (`0.64 / 0.82 / 1.0` for Galaxy / Extragalactic / Cosmic) multiplies the whole stack, and the mote count steps up with it (4 / 6 / 8). Intensity is data, not extra markup, so new tiers cost nothing.
- **Readability**: the bloom's hollow core, the sweep/ray radial masks and the outward-only travel of the ring/pulse waves keep every moving layer outside the reveal copy. Verified by frame capture: copy contrast stays at or above AAA (worst case 7.2:1 portrait, 9.2:1 desktop) and the card backdrop lifts by under 5/255.
- **Centring**: the layer stack is measured onto the reveal card, not onto the viewport — `RarityAura` writes `--aura-dx` / `--aura-dy` from the card's live centre (a layout effect plus one follow-up frame, so the first painted frame is already right) and re-measures on resize, scroll, page zoom (`visualViewport`) and `ResizeObserver` changes to the card. The card is auto-height and sits off-centre in its column (toolbar above, controls/salvage/pity below), so viewport centring left the halo low and drifting by card height. All layers are children of one zero-sized frame, so a single translate keeps halo, veil, bloom, sweep, rays, both rings and every mote concentric at any tier, name length, viewport width or zoom; the offsets are divided by the measured layout scale so a CSS `zoom` or scaled ancestor stays exact too. The root is `position: absolute` inside the shell (not `fixed`): the screen-shake `transform` would otherwise re-anchor a fixed child to the shell and then jump it back to the viewport mid-reveal.
- **Tab gating**: the aura, the colour flash and the screen shake are ROLL-only. Auto-roll keeps rolling in the background (the pacing loop in `useRollControls` never reads the active view) and its reel still settles behind a `hidden` panel, so a rare result that lands while Vault / Synthesis / Codex is in front fires the haptic only. `App` mounts `RarityAura` / `RevealOverlay` / `.screen-shake` only when `view === 'roll'`, gates the settle effect through a live `viewRef` (a `view` dependency would replay the aura on every return to ROLL), and clears any reveal still playing on the way out. The gate has to live in `App`: the aura is a shell-level sibling of the tab panels, so no `hidden` panel can clip it.
- **Performance Rule**: Compositor-only (`transform` / `opacity`), `pointer-events: none`, no `filter: blur()` on any full-screen layer during animation, no canvas and no per-frame JS or particle list, so cost is strictly O(1) per frame regardless of collection size. Unmounts on a single timer (~1.9s) and degrades to one still glow under `prefers-reduced-motion`.

---

## 1.5 Roll Cadence, Tap Queue & Device Comfort Toggles (Implemented)

- **Cadence**: 1250 ms base gate (48 rolls/min), 440 ms floor, derived reel length (780 ms at base) with a 120 ms settle beat so the strip always lands before the gate reopens. Auto-spin keeps a drift-free chain (absolute timestamps, 8 ms slop) and pauses while the tab is hidden. See `docs/02_MECHANICS.md` for the full gate/reel table.
- **Tap queue**: taps during the gate are acknowledged instead of dropped — one queued roll fires on the next tick after the gate opens (no double-fire), and the button reports `ROLL` / `ROLLING` / `CHARGING` / `QUEUED`.
- **FAST chip** (`parsec.rollPrefs.v1`): presentation-only fast-spin (200 ms strip) for players who do not want to watch the full deceleration. Deliberately stored outside `SaveState`, so export/import, backups and `normalizeSaveState` stay byte-for-byte compatible; corrupt or missing values fall back to "full reel" via `normalizeRollPreferences`.
- **SOUND chip** (`parsec.audio.v1`): the existing mute preference surfaced in the Roll stage so it is reachable without opening Stats. Unmuting resumes Web Audio inside the tap and plays a tick as confirmation.
- **Accessibility**: both chips are real `<button>`s with `aria-pressed`, live in the `stage-toolbar`, keep a `44px` minimum target at 320 px portrait and split the row evenly below 560 px; the roll button uses `aria-disabled` so keyboard/screen-reader users can still focus it and hear the phase. `prefers-reduced-motion` dampens shake/flash and freezes the rarity aura, but never skips the reel (the explicit FAST toggle and auto-spin do).
- **Audio feedback**: `playSettle()` (two-note G4→D5 chime) closes the beat on manual rolls only, so auto-spin does not turn into a metronome.

---

## 2. Vault Economy, Sorting, Blueprints & Consumable Boosters

### 2.1 Post-Roll Duplicate Conversion in the Vault
- **Problem**: Currently, duplicate items can only be converted into Energy during spinning via the auto-convert toggle; duplicates already sitting in the Vault cannot be salvaged later.
- **Behavior**:
  - Track duplicate stack counts per item ID in `O(1)` (`ownedCount - 1` available as convertible duplicates, keeping 1 base copy locked unless explicitly unlocked). The base copy itself can now be salvaged on purpose — see §2.5.
  - Add a **"Convert to Energy"** action on individual duplicate items in the Vault (converting 1 or `xN` duplicates) plus a **"Convert All Duplicates"** button with an Energy preview total and confirmation step.
  - Keep Energy payout formulas identical to the spin auto-convert values.

### 2.2 Vault Sorting & Filtering
- **Behavior**: Add a compact sort & filter bar at the top of the Vault so players can reorder and narrow down their items quickly on mobile.
- **Sort Options**:
  - **Rarity** (default highest-to-lowest or lowest-to-highest; break ties by item ID/order).
  - **Amount / Duplicates** (sort by total owned count or convertible duplicate count, descending by default so stacks ready to convert to Energy are easy to spot).
  - **Recent / Newly Discovered** (most recently unlocked items first).
  - **Alphabetical (A–Z / Z–A)**.
- **Sort Direction & Quick Filters**:
  - Single tap on the active sort pill flips **Ascending / Descending** (`↑` / `↓`).
  - Quick filter pills (e.g., **All**, **Duplicates Only**, **New**, or by **Rarity Tier**) plus an optional search input.
- **O(1) Loop & Render Rule**: Never sort or filter inside per-tick game loops. Compute the sorted/filtered view array only when the Vault opens, the sort/filter control changes, or an item is rolled/converted/unlocked. Virtualize or paginate visible Vault cards if rendering large lists so mobile scrolling stays smooth.

### 2.3 Expanded Blueprints Catalog
- **Behavior**: Add new craftable/unlockable Blueprints that consume specific combinations of discovered items/duplicates and Energy to grant permanent passive bonuses (e.g., Energy generation %, Luck / higher-rarity weight shift, Roll cooldown reduction, Duplicate Energy yield bonus, Big Crunch prestige shard multiplier).
- **Performance Rule**: Apply completed Blueprint bonuses via cached aggregate multiplier variables updated only when a Blueprint is crafted or reset on Big Crunch.

### 2.4 Consumable Boosters System
- **Behavior**: Add timed consumable boosters (obtainable via crafting, milestones, or Energy/shard exchange) stored in a Consumable inventory tab/drawer.
- **Booster Types**:
  - **Overdrive / Luck Surge**: Temporarily boosts higher-rarity roll weights for `N` minutes or `N` rolls.
  - **Energy Siphon**: Multiplies passive and duplicate-conversion Energy gains while active.
  - **Chrono Accelerator**: Speeds up roll cooldown / auto-roll cadence while active.
- **O(1) Timer Tracking**: Store `expiresAt` timestamps (or `remainingRolls` counters) per active booster type so active multipliers resolve in `O(1)` without per-second array filtering.

### 2.5 Single-Copy Salvage & Endless Vault Upgrades (Implemented)

- **Single-copy salvage**: every Vault row now has `SALVAGE` / `SALVAGE ALL` beside `CONVERT`, so the last copy of a stack can be converted too. `salvageItemStack` (`engine/economy.ts`) deletes the key from `inventory`, deletes its `duplicateCounts` mirror entry and drops it from `unviewedItemIds`; `discoveredItems` and `tierDiscoveryCounts` are untouched, so the Codex keeps the item forever and the catalog percentage never regresses. The freed slot shows up on the next `buildVaultView` (`totalStacks` is derived from stacks with `owned > 0`) and capacity is never decremented, so no negative, `NaN` or drifting slot arithmetic is possible.
- **Duplicate rules unchanged**: `CONVERT` still converts only `owned − 1` copies (`getConvertibleDuplicates`), `CONVERT ALL` still keeps one copy of every stack, and spin auto-salvage still requires `duplicateCount > 0` (`shouldSalvage`). All three paths pay through the same `getDuplicateEnergyValue` formula, and Energy additions saturate at `Number.MAX_SAFE_INTEGER`.
- **Recipe protection**: the confirmation step (`engine/recipeUsage.ts`) lists every *incomplete* Rig recipe / Blueprint that names the item, plus any tier-wildcard goal ("any 25 Earth items") whose pool would drop below its target after the salvage. It warns, never blocks; a crafted recipe stops warning.
- **Endless slot upgrades**: the old `MAX_VAULT_CAPACITY = 2_000` ceiling and `getMaxVaultCapacity` are gone. `vaultCapacity` is bounded only by `Number.MAX_SAFE_INTEGER` (`MAX_VAULT_CAPACITY`) and clamped by `clampVaultCapacity` on load, import and milestone grants.
- **Slots per upgrade**: 25 slots for the first 20 expansions, then 50, 75, 100 … (`getVaultExpansionSize`). The paid level is derived from `vaultCapacity` minus milestone slots by inverting the closed-form cumulative curve with an O(log n) binary search (`getVaultExpansionLevel`), so no new save field and no schema bump — a legacy 2,250-slot save simply resolves to level 46 and keeps every slot.
- **Cost curve**: `getVaultExpansionCost(level) = floor(25 × (level + 1) ^ 1.35)` — 25, 63, 110 … 636 at level 10, 12.7K at level 100, 281K at level 1,000. `getVaultExpansion` returns `null` when the price, the next capacity or the Energy arithmetic would leave the safe-integer range, so the button disables instead of writing `Infinity`.
- **Number formatting**: `engine/format.ts` (`formatCompactNumber` / `formatExactNumber`) renders `12,345` below 100K and `100K / 1.23M / 4.5B / 6.5T / 9.01Qa` above it across the HUD, Roll counter, Vault header/rows/prices, Synthesis cards, Big Crunch preview, Stats and the offline summary. `aria-label`s keep the exact grouped value.

---

## 3. Catalog Integrity: Earth & Atmosphere Sweep (Implemented)

- **Removed**: 156 historical event seeds — the 153 dated USGS earthquake records (`earth-usgs-earthquake-*`) plus `El Reno Tornado`, `Typhoon Tip`, and `2017 Megaflash`. Dated disasters and named storm records no longer appear in the Codex, the reel, or the Vault.
- **Replaced in place** with tangible matter and atmospheric phenomena: native elements (copper, gold, silver, sulfur, platinum, graphite, diamond, mercury), silicates and ore minerals (feldspar, olivine, muscovite, galena, sphalerite, chalcopyrite, fluorapatite, gypsum, calcite), igneous rocks (gabbro, diorite, andesite, rhyolite, peridotite, pegmatite, pillow basalt), metamorphic rocks (marble, slate, schist, gneiss, quartzite, eclogite, serpentinite), sedimentary rocks (sandstone, shale, limestone, chalk, chert, flint, coal, banded iron formation), ores (bauxite, cassiterite, chromite, ilmenite, wolframite, uraninite), crystals and gems (emerald, aquamarine, tourmaline, topaz, zircon, labradorite, moonstone), and the atmospheric stack (troposphere, stratosphere, mesosphere, thermosphere, exosphere, ozone layer, ionosphere) with clouds, halos, and sun dogs.
- **Distribution untouched**: the tier still holds 250 items, every seed keeps `weight: 1`, and the tier's `baseOdds` / `baseWeight` / `luckExponent` are unchanged — so per-item odds (1 in 250 inside a 94.86% tier share), rarity balance, and the 1050-item Codex total stay identical for Milestone percent targets.
- **Descriptions de-dated**: `Vivian Hailstone` and `Mount St. Helens Crater` stay as tangible specimen/landform entries but no longer read as event records.
- **Save migration**: `src/data/legacyItemIds.ts` maps all 156 retired ids 1:1 onto the item that took over the slot. `normalizeSaveState` folds `inventory` (counts are summed when a legacy id collides with a live stack), `discoveredItems`, `unviewedItemIds`, and `lastRoll.itemId` through that map on every load/import, then rebuilds `duplicateCounts` and `tierDiscoveryCounts`. Map lookups are O(1) hash reads; nothing runs inside a roll, tick, or frame loop, and no schema version bump is required.
- **Unchanged**: reel/tick audio, NEW badge, rarity aura, Vault conversion-sorting-filtering, Blueprints, Boosters, pity, anomalies, and offline progress — only catalog content and the one-time load-time remap moved.

---

## 4. App Icon, Favicon & PWA Manifest (Implemented)

- **Single source of truth**: `icon.jpg` (1024×1024, black plate, white mark) is never edited by hand for each target. `tools/generate-icons.ps1` measures it once (glyph bounding box, plus the furthest glyph pixel radius from that centre) and derives all 25 outputs, so every platform gets the same optical centring and scale. It uses only Windows PowerShell 5.1 + `System.Drawing`, so the repo gains no imaging dependency; re-run it after replacing the artwork, then `npm run build` and `npx cap sync android`.
- **Measurement, not eyeballing**: the master's glyph sits 5 px right of the artboard centre, so outputs are centred on the *glyph* bbox instead of the canvas. Unmasked icons (web `any`, Apple touch, Android legacy) fit the glyph to 84% of the canvas, favicons to 90% for 16–32 px legibility, `maskable` keeps the furthest glyph pixel inside a 36% radius so the 40% safe circle can never clip it, and the adaptive foreground fits it to the 33 dp safe radius of its 108 dp canvas.
- **Payload**: opaque outputs are written as 8-bit grayscale PNGs when the master is neutral (black plate + white mark), which halves what GDI+'s 32-bit encoder produces — the whole web icon set is 354 KB instead of 740 KB, and the launcher icons 76 KB. Transparent outputs (round icon, adaptive foreground) stay RGBA, and a future coloured master automatically keeps the RGBA path because the neutrality check is measured from the artwork.
- **Web**: `public/` holds `icon.png` (1024), `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (180), `maskable-512.png`, `favicon-16x16.png` / `favicon-32x32.png` / `favicon-48x48.png` and a three-entry `favicon.ico` (16/32/48 PNG payloads). Vite copies `public/` verbatim into `dist/`, so the same files ship to the browser and into the Capacitor WebView. `index.html` links the icons plus `/manifest.webmanifest`, which declares `standalone` / `portrait`, `background_color` and `theme_color` `#0a0a0c`, and the `any` + `maskable` icon set. Installability prompting additionally needs a service worker, which the project does not have yet — pre-existing gap, unrelated to the artwork.
- **Android**: `mipmap-{m,h,x,xx,xxx}dpi/ic_launcher.png` (48–192 px) and `ic_launcher_round.png` (circular clip, transparent outside, glyph inside a 40% radius) are regenerated, `ic_launcher_foreground.png` is re-keyed to white-on-transparent at 108/162/216/324/432 px, and `values/ic_launcher_background.xml` now matches the artwork (`#010101`, was `#FFFFFF` — a white plate behind the black art would have shown as a white ring on adaptive launchers). Both `mipmap-anydpi-v26` adaptive icons also declare `<monochrome>` so Android 13+ themed icons tint the same silhouette. `AndroidManifest.xml` already referenced `@mipmap/ic_launcher` / `@mipmap/ic_launcher_round`, so no manifest edit was needed.
- **In-app header mark**: `src/components/TopHud.tsx` used to render a serif “P” (`<span className="brand-mark">P</span>`) inside a 28 px accent ring. It now shows `public/brand-mark.png` — the same glyph, white on transparent, generated by the same script and fitted to r ≤ 0.44 w so the circular badge can never clip the arrow tip — inside the existing ring, with the artwork's `#010101` plate as the badge fill so it reads as the launcher icon rather than a floating glyph. `App.tsx`'s loading state uses the same asset at 56 px with a slow opacity breathe (already covered by the global `prefers-reduced-motion` rule). No other in-app surface referenced the old “P”: `codex-entry-mark` is a KNOWN/??? status label, not a logo.
- **Out of scope**: `drawable-*dpi/splash.png` (launch screen) is untouched — it is a separate asset set; regenerate it from the same artwork if the plate colour should match the icon.


---

## 5. Final Pre-Release Verification (Implemented)

- **Typecheck & bundle**: `npx tsc -b --force` exits 0 under the strict config (`strict`, `noUnusedLocals`, `noUnusedParameters`, `isolatedModules`), and `npm run build` finishes with no unresolved imports across ROLL / VAULT / SYNTHESIS / CODEX.
- **Engine regression harness**: the pure modules (`vault`, `economy`, `format`, `recipeUsage`, `vaultSort`, `storage`) were compiled to CommonJS and exercised headlessly — 400 consecutive expansions keep `level` / `slots` / `capacity` in lockstep, ~200 sampled prices stay safe integers and strictly increasing, the ceiling returns `null`, single-copy salvage removes the stack while preserving `discoveredItems` / `tierDiscoveryCounts`, duplicate conversion still keeps one copy, recipe warnings name the outstanding goals, save parsing accepts a 10^13 capacity, rejects a non-safe one and clamps a 5-slot save back to 200.
- **No console noise**: the only `console.*` calls in `src/` are defensive `console.warn`s in the audio, haptics and preference loaders (they degrade to silence instead of breaking the run); no component, engine or save path logs. All six changed UI surfaces — Vault, Synthesis, Codex, HUD, Stats and the offline summary — were server-rendered headlessly against a fixture save and asserted to contain no `NaN`, `Infinity` or `[object Object]`, which also proves the salvage rows, the `LAST COPY` chip, the endless-expansion button and the compact numbers render.
- **Icon consistency**: `index.html` links `/favicon.ico`, the 16/32/48 px PNGs, `apple-touch-icon.png` and `/manifest.webmanifest`; the manifest declares `icon-192`, `icon-512`, `icon.png` (1024) and `maskable-512`; `public/` ships every one of them and Vite copies `public/` verbatim into `dist/`. Android uses `mipmap-*/ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png` and the `mipmap-anydpi-v26` adaptive XML, all generated from the same black-plate / white-mark `icon.jpg` master (see §4).
- **Backward compatibility**: no new `SaveState` fields, `schemaVersion` stays 1, and old saves with any capacity from 200 upward load unchanged.

---

## 6. About & Credits (Implemented)

- **Entry point**: no new control was added to the top HUD — it is already `brand · 3 stats · STATS`. The credit surface is reached through the existing dialog: HUD `STATS` → the **About** section at the bottom of Stats → `ABOUT & CREDITS`. That button closes Stats and opens the About dialog, so two `aria-modal` overlays are never mounted at the same time; closing the dialog returns to the game.
- **Component**: `src/components/AboutModal.tsx` reuses the Stats modal shell (`stats-modal-backdrop` + `stats-modal`), so the overlay, `min(100%, 470px)` panel clamp, `max-height: calc(100vh - 48px)` scroll area, the phone `padding: 18px 14px` rule and the 44 px close button all come from one definition. It adds only `.about-*` styles (lockup, credit rows, metadata rows, close action) and uses no accent colour — grey only — so credits read as metadata rather than another game surface.
- **Content**: `PARSEC`, version, tagline, the store description, **Created & Developed by Mark Harvey Dolera** and a `github.com/marky0-commit ↗` link (`target="_blank"` + `rel="noopener noreferrer"`), then three hairline rows — `BUILT WITH React · TypeScript · Vite · Capacitor`, `SAVES ON THIS DEVICE ONLY`, `OFFLINE PLAY NO ACCOUNTS · NO TRACKERS`. All strings come from `src/data/appInfo.ts`, the single source of truth for name / version / creator / URL.
- **Version source**: `APP_VERSION` is a constant that mirrors `package.json` by hand; importing the manifest into the client bundle would ship `devDependencies` just to read one string. The release number lives in four places — `package.json` / `package-lock.json` (root `version`), `src/data/appInfo.ts` (`APP_VERSION`, which renders `VERSION 1.0.0` in the dialog and `PARSEC · v1.0.0` in the Stats chip), `public/manifest.webmanifest` (`version`) and `android/app/build.gradle` (`versionName`). Bump all of them together; `versionCode` only moves when an APK/AAB is uploaded.
- **Accessibility**: `role="dialog"` + `aria-modal="true"` + `aria-labelledby`, focus is moved to the close button on mount (so focus never lands behind the overlay), `Escape` closes it, the backdrop close button carries an `aria-label`, the `↗` glyph is `aria-hidden` and the brand plate is decorative (`alt=""`), leaving the link text itself as the accessible name.
- **Responsive**: the panel is `470px` wide and centred on desktop; on `max-width: 560px` it inherits the Stats insets and the link / close / entry buttons join the existing 44 px touch-target rule, with a tighter lockup gap and padding so the 320 px layout never crowds the plate.


---

## 7. Release Versioning — v1.0.0

- **One number, four files**: a release bump touches `package.json` (`version`), the two root `version` fields of `package-lock.json` (the only ones that belong to this project — everything below `packages` is a dependency's own version and must not be edited), `APP_VERSION` in `src/data/appInfo.ts`, `version` in `public/manifest.webmanifest` and `versionName` in `android/app/build.gradle`. `versionCode` stays `1` for the first store upload and increments per upload, independent of `versionName`.
- **Rendered surface**: `VERSION 1.0.0` in the About lockup and `PARSEC · v1.0.0` in the Stats About section both read `APP_VERSION`, so the two UI copies cannot drift from each other — only from `package.json`, which the pre-release smoke render asserts against (`APP_VERSION === pkg.version`).
- **Stale-string sweep** (generated trees excluded; `node_modules`, `dist`, `android/app/build`):

  `Get-ChildItem -Recurse -File -Include *.json,*.webmanifest,*.gradle,*.html,*.ts,*.tsx,*.md . | Where-Object { $_.FullName -notmatch '\\(node_modules|dist|build|\.git)\\' } | Select-String -Pattern '0\.1\.0'`

  A clean tree returns only third-party lockfile entries (`bplist-creator`, a Capacitor CLI transitive dependency) — never our own `version` field, `APP_VERSION`, the manifest or `versionName`.
- **Build verification**: `npx tsc -b --force && npm run build` must exit 0 and leave `1.0.0` in `dist/assets/index-*.js`; `npx cap sync android` copies the same bundle; the assembled APK reports `versionName 1.0.0` / `versionCode 1` in `android/app/build/outputs/apk/*/output-metadata.json`.

