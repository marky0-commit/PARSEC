import { tierBuckets } from '../data';
import type { CosmicItem } from '../types';

/**
 * Fixed reel window. Only this many slots are ever mounted, so the reel never
 * renders the full 1,000+ item catalog.
 */
export const REEL_SLOT_COUNT = 32;
export const REEL_SLOT_WIDTH_PX = 104;
/**
 * Every spin — hand-played or AUTO — runs this one strip. v1.0.0 baseline: a
 * slow, suspenseful ~2 s build-up before the item lands.
 *
 * There is still **no fast/spin variant and no mode factor**: the endgame
 * Starlight Overdrive upgrade shortens the reel itself through
 * `getReelDurationMs(multiplier)` (2000 → 1000 → 667 → 500 ms), and the gate in
 * `engine/rollSpeed.ts` re-derives its base and floor from the returned duration,
 * so manual and AUTO keep sharing one pacing value.
 *
 * Tuned, not arbitrary: at 2000 ms the easing below crosses the 32-slot strip's
 * 31 dividers such that exactly **27** ticks survive the 40 ms lead-in and 24 ms
 * tail guard, never closer together than ~14.9 ms. That spacing is what keeps
 * each metallic click distinct instead of smearing into a buzz.
 */
export const REEL_BASE_DURATION_MS = 2_000;
/** Highest reel speed the endgame ladder defines (Starlight Overdrive level 3). */
export const REEL_MAX_SPEED_MULTIPLIER = 4;
/** Fastest reel: 500 ms, i.e. 4x the v1.0.0 baseline. */
export const REEL_MIN_DURATION_MS = Math.round(
  REEL_BASE_DURATION_MS / REEL_MAX_SPEED_MULTIPLIER,
);
/**
 * The reel always finishes this long before the gate reopens, so the landed
 * result is readable and the button never unlocks mid-spin.
 */
export const REEL_SETTLE_BEAT_MS = 120;
/** One tick per divider crossing — the ceiling is the divider count. */
export const REEL_MAX_TICKS = REEL_SLOT_COUNT - 1;
/**
 * Tightest gap two scheduled ticks may share, whatever the reel speed.
 *
 * A tick voice is ~15 ms long, and the 2 s baseline already ships pairs 14.88 ms
 * apart, so at `1x` this filter is a no-op (all 27 ticks survive). At 2x-4x the
 * crossings would otherwise land 3.7-7.4 ms apart and pile into a low buzz, so
 * the extras are dropped instead — the spin keeps a clean, decelerating click
 * ladder (27 / 22 / 18 / 16 ticks at 1x / 2x / 3x / 4x) with the same pitch
 * sweep, never a fast-forwarded or pitch-shifted tick.
 */
export const REEL_TICK_MIN_SPACING_MS = 12;
export const REEL_EASING = 'cubic-bezier(0.16, 0.84, 0.44, 1)';

const EASING_X1 = 0.16;
const EASING_Y1 = 0.84;
const EASING_X2 = 0.44;
const EASING_Y2 = 1;

const DECOYS_PER_TIER = 8;
const DECOY_STRIDE = 7;
/** Lead-in / tail forbidden windows at the 2 s baseline; they scale with speed. */
const MIN_TICK_TIME_MS = 40;
const TICK_TAIL_GUARD_MS = 24;

function buildDecoyPool(): readonly CosmicItem[] {
  const pool: CosmicItem[] = [];

  for (const { items } of tierBuckets) {
    const step = Math.max(1, Math.floor(items.length / DECOYS_PER_TIER));
    let taken = 0;

    for (let index = 0; index < items.length && taken < DECOYS_PER_TIER; index += step) {
      pool.push(items[index]);
      taken += 1;
    }
  }

  return pool;
}

/**
 * Built once at module load (<= 40 entries), never per spin. Decoys are drawn
 * from this pool with a coprime stride so the reel looks varied without any
 * catalog scan inside the roll handler.
 */
export const REEL_DECOY_POOL = buildDecoyPool();

export interface ReelSlot {
  key: string;
  item: CosmicItem;
  isWinner: boolean;
}

export function buildReelSlots(
  winner: CosmicItem,
  slotCount = REEL_SLOT_COUNT,
  random: () => number = Math.random,
): ReelSlot[] {
  const decoyCount = Math.max(1, slotCount - 1);
  const poolSize = REEL_DECOY_POOL.length;
  const slots: ReelSlot[] = [];

  if (poolSize === 0) {
    slots.push({ key: `winner-${winner.id}`, item: winner, isWinner: true });
    return slots;
  }

  const start = Math.floor(random() * poolSize) % poolSize;

  for (let index = 0; index < decoyCount; index += 1) {
    const item = REEL_DECOY_POOL[(start + index * DECOY_STRIDE) % poolSize];
    slots.push({ key: `${index}-${item.id}`, item, isWinner: false });
  }

  slots.push({ key: `winner-${winner.id}`, item: winner, isWinner: true });

  return slots;
}

/** Distance the strip travels so the final (winner) slot lands on the pointer. */
export function getReelLandingOffsetPx(slotCount = REEL_SLOT_COUNT): number {
  return (slotCount - 0.5) * REEL_SLOT_WIDTH_PX;
}

/**
 * How long this spin's strip moves, for a given reel speed multiplier.
 *
 * `1` is the v1.0.0 baseline (2000 ms). The endgame Starlight Overdrive ladder
 * turns this one knob: 2000 → 1000 → 667 → 500 ms. Everything downstream derives
 * from the returned value — `getRollTiming` re-derives the gate base and floor,
 * the countdown bar, the SEC/ROLL readout, offline progress and the tick list —
 * so a faster reel can never disagree with the pacing that surrounds it.
 *
 * The reel always plays — it is the core feedback of a roll, not decoration, so
 * `prefers-reduced-motion` must not skip it (that preference only dampens the
 * shake/flash in CSS and freezes the rarity aura into a still glow), and AUTO
 * uses the exact same duration as a hand-played roll so the loop can never rush
 * or overlap its own reveal.
 *
 * Safety: non-finite / non-positive multipliers read as the baseline, and the
 * result is clamped to `REEL_MIN_DURATION_MS..REEL_BASE_DURATION_MS`, so no save
 * (even a hand-edited `starlightUpgradeLevels`) can ask for a 0 ms spin.
 */
export function getReelDurationMs(speedMultiplier = 1): number {
  if (!Number.isFinite(speedMultiplier) || speedMultiplier <= 0) {
    return REEL_BASE_DURATION_MS;
  }

  const multiplier = Math.min(
    REEL_MAX_SPEED_MULTIPLIER,
    Math.max(1, speedMultiplier),
  );

  return Math.min(
    REEL_BASE_DURATION_MS,
    Math.max(
      REEL_MIN_DURATION_MS,
      Math.round(REEL_BASE_DURATION_MS / multiplier),
    ),
  );
}

function cubicBezierAt(t: number, point1: number, point2: number): number {
  const inverse = 1 - t;
  return (
    3 * inverse * inverse * t * point1 +
    3 * inverse * t * t * point2 +
    t * t * t
  );
}

/**
 * Mirrors the CSS cubic-bezier used by the strip: returns the time fraction at
 * which the reel reaches `progress` (0-1) of its travel. Used only to schedule
 * <= REEL_MAX_TICKS pre-computed ticks, never inside a per-frame loop.
 */
function getTimeAtProgress(progress: number): number {
  let low = 0;
  let high = 1;
  let t = progress;

  // Solve y(t) = progress, then convert the bezier parameter to a CSS time
  // fraction through x(t). y(t) and x(t) are both monotonic for REEL_EASING,
  // and this only runs once per scheduled tick (<= 24 per spin).
  for (let iteration = 0; iteration < 14; iteration += 1) {
    if (cubicBezierAt(t, EASING_Y1, EASING_Y2) < progress) {
      low = t;
    } else {
      high = t;
    }

    t = (low + high) / 2;
  }

  return cubicBezierAt(t, EASING_X1, EASING_X2);
}

export interface ReelTick {
  atMs: number;
  progress: number;
}

export function getReelTicks(
  durationMs: number,
  slotCount = REEL_SLOT_COUNT,
): ReelTick[] {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return [];
  }

  const crossings = Math.max(1, slotCount - 1);
  // The guards are fractions of the spin, pinned to the 2 s baseline (40 ms /
  // 24 ms). Scaling them keeps the *same* crossings eligible at every speed, so
  // the speed upgrade only ever thins ticks — it never changes which part of the
  // strip is allowed to click.
  const guardScale = Math.min(1, durationMs / REEL_BASE_DURATION_MS);
  const leadInMs = MIN_TICK_TIME_MS * guardScale;
  const tailGuardMs = TICK_TAIL_GUARD_MS * guardScale;
  const ticks: ReelTick[] = [];
  let previousAtMs = Number.NEGATIVE_INFINITY;

  for (let index = 1; index <= crossings; index += 1) {
    const progress = index / crossings;
    const atMs = getTimeAtProgress(progress) * durationMs;

    if (atMs < leadInMs || atMs > durationMs - tailGuardMs) {
      continue;
    }

    // Drop, never push: a compressed reel would otherwise schedule crossings
    // 3.7-7.4 ms apart, which reads as a buzz (the voices are ~15 ms long) and
    // bunches the pitch sweep. Keeping the decelerating ladder instead gives the
    // fast spin fewer, cleanly spaced metallic strikes.
    if (atMs - previousAtMs < REEL_TICK_MIN_SPACING_MS) {
      continue;
    }

    previousAtMs = atMs;
    ticks.push({ atMs, progress });
  }

  return ticks;
}
